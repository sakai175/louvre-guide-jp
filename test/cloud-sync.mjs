import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {isSupabaseConfigured} from '../src/supabase-config.js';
import {
  createCloudSyncClient,
  mergeLocalAndCloudState,
  parseAuthHash
} from '../src/app/cloud-sync.js';
import {
  ANALYTICS_QUEUE_KEY,
  buildAudioAnalyticsEvent,
  createAudioAnalyticsClient
} from '../src/app/audio-analytics.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, val) => map.set(key, String(val)),
    removeItem: key => map.delete(key)
  };
}

// 1. Empty config stays safely disabled; configured URL + publishable key enables Supabase
assert.equal(isSupabaseConfigured({url: '', anonKey: ''}), false, 'empty Supabase config must stay disabled');
assert.equal(isSupabaseConfigured(), true, 'configured Supabase URL and publishable key must be detected');
assert.equal(isSupabaseConfigured({url: 'https://demo.supabase.co', anonKey: 'sb_publishable_demo'}), true);
assert.equal(isSupabaseConfigured({url: 'invalid-url', anonKey: 'key'}), false);

// 2. Guest + Cloud union merge preserves both sides without losing guest progress
const local = {
  lang: 'ja',
  preferElevator: false,
  autoPlayNext: false,
  largeText: false,
  duration: 60,
  playbackRate: 1,
  myPlanIds: ['mona', 'venus'],
  viewed: new Set(['mona']),
  updatedAt: 1000
};
const cloud = {
  profile: {
    lang: 'en',
    prefer_elevator: true,
    auto_play_next: true,
    large_text: true,
    duration: 120,
    playback_rate: 1.25,
    updated_at: '2026-11-24T10:00:00Z'
  },
  plan: {work_ids: ['venus', 'victory']},
  progress: {viewed_ids: ['victory']}
};
const {merged, changed} = mergeLocalAndCloudState(local, cloud);
assert.equal(changed, true);
assert.deepEqual(merged.myPlanIds, ['mona', 'venus', 'victory'], 'myPlanIds must union-merge preserving local order');
assert.deepEqual([...merged.viewed].sort(), ['mona', 'victory'], 'viewed must union-merge without dropping guest items');
assert.equal(merged.lang, 'en', 'newer cloud settings should win');
assert.equal(merged.preferElevator, true);
assert.equal(merged.playbackRate, 1.25);

// Newer local timestamp preserves local settings while still union-merging plan & viewed on first login (no lastSyncedAt)
const localNewer = {...local, updatedAt: Date.parse('2026-12-01T00:00:00Z')};
const mergedLocalWins = mergeLocalAndCloudState(localNewer, cloud).merged;
assert.equal(mergedLocalWins.lang, 'ja', 'newer local settings must be preserved');
assert.equal(mergedLocalWins.preferElevator, false);
assert.deepEqual(mergedLocalWins.myPlanIds, ['mona', 'venus', 'victory']);

// 2b. Subsequent sync (lastSyncedAt present): local deletions, unchecks, and progress resets must NOT resurrect
const localAfterDelete = {
  ...local,
  myPlanIds: ['mona'],
  viewed: new Set(),
  routeEdits: {'preset-90': ['mona', 'venus']},
  optionalWorkIds: {'preset-90': ['scribe']},
  planMode: 'myplan',
  routeId: 'preset-120',
  minutes: 120,
  lastSyncedAt: '2026-11-24T10:00:00Z',
  updatedAt: Date.parse('2026-11-25T12:00:00Z')
};
const cloudOlder = {
  profile: {...cloud.profile, updated_at: '2026-11-24T10:00:00Z'},
  plan: {
    work_ids: ['mona', 'venus', 'victory'],
    route_edits: {'preset-90': ['mona', 'venus', 'victory']},
    optional_work_ids: {'preset-90': ['scribe', 'marly']},
    plan_mode: 'preset',
    route_id: 'preset-90',
    minutes: 90,
    updated_at: '2026-11-24T10:00:00Z'
  },
  progress: {viewed_ids: ['mona', 'victory'], updated_at: '2026-11-24T10:00:00Z'}
};
const afterDeleteMerged = mergeLocalAndCloudState(localAfterDelete, cloudOlder).merged;
assert.deepEqual(afterDeleteMerged.myPlanIds, ['mona'], 'deleted myPlan items must not resurrect on subsequent sync');
assert.deepEqual(afterDeleteMerged.viewed, [], 'reset/unchecked viewed items must not resurrect on subsequent sync');
assert.deepEqual(afterDeleteMerged.routeEdits, {'preset-90': ['mona', 'venus']}, 'newer local routeEdits must win');
assert.deepEqual(afterDeleteMerged.optionalWorkIds, {'preset-90': ['scribe']}, 'newer local optionalWorkIds must win');

// Newer cloud state wins on subsequent sync (including planMode, routeId, minutes, routeEdits, optionalWorkIds)
const cloudNewer = {
  profile: {...cloud.profile, updated_at: '2026-11-26T10:00:00Z'},
  plan: {
    work_ids: ['victory'],
    route_edits: {'preset-120': ['victory']},
    optional_work_ids: {myplan: ['marly']},
    plan_mode: 'preset',
    route_id: 'preset-120',
    minutes: 120,
    updated_at: '2026-11-26T10:00:00Z'
  },
  progress: {viewed_ids: ['victory'], updated_at: '2026-11-26T10:00:00Z'}
};
const cloudWinsMerged = mergeLocalAndCloudState(localAfterDelete, cloudNewer).merged;
assert.deepEqual(cloudWinsMerged.myPlanIds, ['victory'], 'newer cloud plan must replace older local plan');
assert.deepEqual(cloudWinsMerged.viewed, ['victory'], 'newer cloud viewed must replace older local viewed');
assert.deepEqual(cloudWinsMerged.routeEdits, {'preset-120': ['victory']});
assert.deepEqual(cloudWinsMerged.optionalWorkIds, {myplan: ['marly']});
assert.equal(cloudWinsMerged.planMode, 'preset');
assert.equal(cloudWinsMerged.routeId, 'preset-120');
assert.equal(cloudWinsMerged.minutes, 120);

// 3. OAuth / Magic Link hash parsing
const parsed = parseAuthHash('#access_token=tok123&refresh_token=ref456&expires_in=3600&token_type=bearer');
assert.equal(parsed.access_token, 'tok123');
assert.equal(parsed.refresh_token, 'ref456');
assert.equal(parseAuthHash('#no-token'), null);

// 4. Mocked Supabase REST client: Google URL, Magic Link, pull, push (on_conflict=owner_id,slot)
const calls = [];
const mockFetch = async (url, init = {}) => {
  calls.push({url: String(url), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null});
  if (String(url).includes('/auth/v1/user')) {
    return {ok: true, json: async () => ({id: 'user-1', email: 'visitor@example.com'})};
  }
  if (String(url).includes('/auth/v1/otp')) {
    return {ok: true, json: async () => ({})};
  }
  if (String(url).includes('/rest/v1/user_profiles') && (init.method || 'GET') === 'GET') {
    return {ok: true, json: async () => ([cloud.profile])};
  }
  if (String(url).includes('/rest/v1/user_plans') && (init.method || 'GET') === 'GET') {
    return {ok: true, json: async () => ([cloud.plan])};
  }
  if (String(url).includes('/rest/v1/user_progress') && (init.method || 'GET') === 'GET') {
    return {ok: true, json: async () => ([cloud.progress])};
  }
  return {ok: true, json: async () => ({})};
};

const storage = createMemoryStorage();
const client = createCloudSyncClient({
  url: 'https://demo.supabase.co',
  anonKey: 'sb_publishable_demo',
  fetchImpl: mockFetch,
  storage
});
assert.equal(client.configured, true);
assert.match(client.buildGoogleAuthUrl('https://sakai175.github.io/louvre-guide-jp/'), /provider=google/);

const invalidRes = await client.sendMagicLink('not-an-email', 'https://example.com');
assert.equal(invalidRes.ok, false);
assert.equal(invalidRes.error, 'invalid-email');

const okRes = await client.sendMagicLink('visitor@example.com', 'https://example.com');
assert.equal(okRes.ok, true);

const session = await client.restoreSessionFromHash('#access_token=tok123&refresh_token=ref456&expires_in=3600');
assert.equal(session.user.email, 'visitor@example.com');

const pulled = await client.pullCloudData(session);
assert.deepEqual(pulled.plan.work_ids, ['venus', 'victory']);

const pushed = await client.pushCloudData(session, {
  ...local,
  viewed: ['mona', 'victory'],
  myPlanIds: ['mona', 'venus', 'victory'],
  routeEdits: {'preset-90': ['mona', 'venus']},
  optionalWorkIds: {'preset-90': ['scribe']},
  selected: 'venus',
  floor: 0
});
assert.equal(pushed, true);
assert.ok(calls.some(c => c.url.includes('/rest/v1/user_plans?on_conflict=owner_id,slot')), 'plans upsert must target unique (owner_id, slot)');
const planPush = calls.find(c => c.url.includes('/rest/v1/user_plans?on_conflict=owner_id,slot'));
assert.deepEqual(planPush.body.route_edits, {'preset-90': ['mona', 'venus']});
assert.deepEqual(planPush.body.optional_work_ids, {'preset-90': ['scribe']});

// 4b. Unmigrated schema (PGRST204) fallback retries without new columns so sync does not break
let pgrstFallbackRetried = false;
const pgrstClient = createCloudSyncClient({
  url: 'https://demo.supabase.co',
  anonKey: 'sb_publishable_demo',
  fetchImpl: async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : {};
    if (String(url).includes('/rest/v1/user_plans') && 'route_edits' in body) {
      return {ok: false, status: 400, clone: () => ({json: async () => ({code: 'PGRST204'})})};
    }
    if (String(url).includes('/rest/v1/user_plans') && !('route_edits' in body)) {
      pgrstFallbackRetried = true;
    }
    return {ok: true, json: async () => ({})};
  },
  storage: createMemoryStorage()
});
assert.equal(await pgrstClient.pushCloudData(session, {...local, routeEdits: {'preset-90': ['mona']}}), true);
assert.equal(pgrstFallbackRetried, true, 'pushCloudData must retry without new columns on PGRST204');

// 5. SQL schema contract check (RLS + idempotent migrations + server timestamp trigger + future share_token)
const schema = await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
assert.match(schema, /enable row level security/i, 'RLS must be enabled on all user tables');
assert.match(schema, /share_token text unique/, 'user_plans must prepare share_token for future companion sharing');
assert.match(schema, /unique \(owner_id, slot\)/, 'user_plans must define unique (owner_id, slot) for upsert');
assert.match(schema, /add column if not exists route_edits jsonb/i, 'schema must include idempotent route_edits migration');
assert.match(schema, /add column if not exists optional_work_ids jsonb/i, 'schema must include idempotent optional_work_ids migration');
assert.match(schema, /set_server_updated_at/, 'schema must enforce server-side updated_at trigger');

// 6. Initial auth gate contract (Google + Email Magic Link + Guest option)
const mainSrc = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const authGateSrc = await readFile(new URL('../src/views/auth-gate.js', import.meta.url), 'utf8');
assert.match(mainSrc, /auth_gate/, 'initial auth gate phase must be wired in main.js');
assert.match(authGateSrc, /data-continue-guest/, 'guest login option must be offered on initial auth gate');
assert.match(authGateSrc, /data-signin-google/, 'Google sign-in must be offered on initial auth gate');
assert.match(authGateSrc, /data-signin-email/, 'Email magic-link sign-in must be offered on initial auth gate');

// 7. Anonymous audio analytics contract (offline queue, idempotent batch flush, retry, schema views)
const disabledAnalytics = createAudioAnalyticsClient({url: '', anonKey: '', storage: createMemoryStorage()});
assert.equal(disabledAnalytics.isConfigured(), false);
assert.equal(disabledAnalytics.trackPlay({workId: 'mona', lang: 'ja', durationSec: 127.6}), null);

const sampleEvent = buildAudioAnalyticsEvent({
  workId: 'mona',
  lang: 'fr',
  eventType: 'stop',
  playedSec: 35.7,
  durationSec: 71.4,
  playbackRate: 1.25,
  platform: 'ios'
});
assert.match(sampleEvent.event_id, /^[0-9a-f-]{36}$/i);
assert.equal(sampleEvent.work_id, 'mona');
assert.equal(sampleEvent.lang, 'fr');
assert.equal(sampleEvent.event_type, 'stop');
assert.equal(sampleEvent.completion_ratio, 0.5);
assert.equal(sampleEvent.platform, 'ios');
assert.equal('user_id' in sampleEvent, false, 'analytics events must stay anonymous without user_id');
assert.equal('device_id' in sampleEvent, false, 'analytics events must stay anonymous without device_id');
assert.equal(buildAudioAnalyticsEvent({workId: 'mona', eventType: 'invalid'}), null);

let onlineFlag = false;
let shouldFailOnce = true;
const analyticsRequests = [];
const analyticsStorage = createMemoryStorage();
const analyticsClient = createAudioAnalyticsClient({
  url: 'https://demo.supabase.co',
  anonKey: 'sb_publishable_demo',
  storage: analyticsStorage,
  platform: 'web',
  flushDelayMs: 0,
  isOnline: () => onlineFlag,
  fetchImpl: async (url, init = {}) => {
    analyticsRequests.push({
      url: String(url),
      method: init.method,
      headers: init.headers,
      body: JSON.parse(init.body)
    });
    if (shouldFailOnce) {
      shouldFailOnce = false;
      return {ok: false, status: 503};
    }
    return {ok: true, status: 201};
  }
});

analyticsClient.trackPlay({workId: 'mona', lang: 'ja', durationSec: 127.6, playbackRate: 1.0});
analyticsClient.trackStop({workId: 'mona', lang: 'ja', playedSec: 0.4, durationSec: 127.6}); // <1s ignored
analyticsClient.trackComplete({workId: 'mona', lang: 'ja', playedSec: 127.6, durationSec: 127.6, playbackRate: 1.0});
analyticsClient.trackSave({workId: 'venus', lang: 'en', durationSec: 87.8});
assert.equal(analyticsClient.getQueue().length, 3, 'offline events must queue in storage without sub-1s stops');
assert.ok(analyticsStorage.getItem(ANALYTICS_QUEUE_KEY), 'queue must persist in storage');
assert.equal(analyticsRequests.length, 0, 'no network request while offline');

onlineFlag = true;
const firstFlush = await analyticsClient.flush();
assert.equal(firstFlush.sent, 0);
assert.equal(firstFlush.remaining, 3, '503 failure must keep events queued for retry');

const retryFlush = await analyticsClient.flush();
assert.equal(retryFlush.sent, 3);
assert.equal(retryFlush.remaining, 0, 'successful flush must drain queued events');
assert.equal(analyticsStorage.getItem(ANALYTICS_QUEUE_KEY), null);
const sentReq = analyticsRequests.at(-1);
assert.equal(sentReq.url, 'https://demo.supabase.co/rest/v1/audio_play_events?on_conflict=event_id');
assert.match(sentReq.headers.Prefer, /resolution=ignore-duplicates/);
assert.deepEqual(sentReq.body.map(e => e.event_type), ['play', 'complete', 'save']);

assert.match(schema, /create table if not exists public\.audio_play_events/i, 'schema must define audio_play_events table');
assert.match(schema, /alter table public\.audio_play_events enable row level security/i, 'audio_play_events must enable RLS');
assert.match(schema, /grant select, insert on table public\.audio_play_events to anon, authenticated/i, 'audio_play_events must grant anon/authenticated insert permission');
assert.match(schema, /create or replace view public\.audio_stats_by_work_lang[\s\S]*security_invoker = true/i);
assert.match(schema, /create or replace view public\.audio_stats_by_work[\s\S]*security_invoker = true/i);
assert.match(schema, /create or replace view public\.audio_stats_daily[\s\S]*security_invoker = true/i);

console.log('supabase auth, cloud sync & anonymous audio analytics contract: passed');
