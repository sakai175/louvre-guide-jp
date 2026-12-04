import {SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured} from '../supabase-config.js';
import {navigationStateFromRoute} from '../navigation.js';
import {clampRate} from './state.js';

export const AUTH_STORAGE_KEY = 'louvre-auth-session-v1';
export const SYNC_META_KEY = 'louvre-sync-meta-v1';
export const DEVICE_ID_STORAGE_KEY = 'louvre-guide-device-id-v1';

/**
 * 端末固有ID（1アカウント1端末の同時ログイン制限に使用）を永続生成・取得する。
 */
export function getOrCreateDeviceId(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  try {
    const existing = storage?.getItem?.(DEVICE_ID_STORAGE_KEY);
    if (existing && typeof existing === 'string' && existing.trim()) return existing.trim();
  } catch { /* ignore */ }
  const randomPart = (typeof globalThis.crypto?.randomUUID === 'function')
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  const deviceId = `dev_${randomPart}`;
  try {
    storage?.setItem?.(DEVICE_ID_STORAGE_KEY, deviceId);
  } catch { /* ignore */ }
  return deviceId;
}

function normalizeIdMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out = {};
  for (const [key, list] of Object.entries(value)) {
    if (Array.isArray(list)) {
      const clean = [...new Set(list.filter(item => typeof item === 'string' && item))];
      if (clean.length) out[key] = clean;
    }
  }
  return out;
}

function unionIdMaps(localMap, cloudMap) {
  const a = normalizeIdMap(localMap);
  const b = normalizeIdMap(cloudMap);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out = {};
  for (const key of keys) {
    const combined = [...new Set([...(a[key] || []), ...(b[key] || [])])];
    if (combined.length) out[key] = combined;
  }
  return out;
}

function stableIdMapKey(map) {
  const clean = normalizeIdMap(map);
  return Object.keys(clean).sort().map(k => `${k}:${clean[k].join(',')}`).join(';');
}

/**
 * ローカルデータとクラウドデータを安全にマージする純粋関数。
 * - 初回ログイン（lastSyncedAt なし）: ゲスト中の記録を失わないよう和集合マージ
 * - 2回目以降の同期（lastSyncedAt あり）: 更新時刻（updatedAt / updated_at）が新しい方を採用し、
 *   作品削除・鑑賞済み解除・進捗リセットが次回同期で復活しないようにする
 */
export function mergeLocalAndCloudState(localState, cloudData) {
  if (!cloudData) return {merged: localState, changed: false};
  const isFirstSync = !localState.lastSyncedAt;

  const localPlan = Array.isArray(localState.myPlanIds) ? localState.myPlanIds : [];
  const cloudPlan = Array.isArray(cloudData.plan?.work_ids) ? cloudData.plan.work_ids : [];

  const localViewed = localState.viewed instanceof Set
    ? [...localState.viewed]
    : (Array.isArray(localState.viewed) ? localState.viewed : []);
  const cloudViewed = Array.isArray(cloudData.progress?.viewed_ids) ? cloudData.progress.viewed_ids : [];

  const localRouteEdits = normalizeIdMap(localState.routeEdits);
  const cloudRouteEdits = normalizeIdMap(cloudData.plan?.route_edits);
  const localOptional = normalizeIdMap(localState.optionalWorkIds);
  const cloudOptional = normalizeIdMap(cloudData.plan?.optional_work_ids);

  const localUpdatedAt = Number(localState.updatedAt || 0);
  const cloudProfileTs = cloudData.profile?.updated_at ? Date.parse(cloudData.profile.updated_at) : 0;
  const cloudPlanTs = cloudData.plan?.updated_at ? Date.parse(cloudData.plan.updated_at) : cloudProfileTs;
  const cloudProgressTs = cloudData.progress?.updated_at ? Date.parse(cloudData.progress.updated_at) : cloudProfileTs;

  const preferCloudSettings = cloudProfileTs > localUpdatedAt;
  const preferCloudPlan = Boolean(cloudData.plan) && cloudPlanTs > localUpdatedAt;
  const preferCloudProgress = Boolean(cloudData.progress) && cloudProgressTs > localUpdatedAt;

  const mergedPlan = isFirstSync
    ? [...new Set([...localPlan, ...cloudPlan])]
    : (preferCloudPlan ? [...new Set(cloudPlan)] : [...new Set(localPlan)]);

  const mergedViewed = isFirstSync
    ? [...new Set([...localViewed, ...cloudViewed])]
    : (preferCloudProgress ? [...new Set(cloudViewed)] : [...new Set(localViewed)]);

  const mergedRouteEdits = isFirstSync
    ? unionIdMaps(localRouteEdits, cloudRouteEdits)
    : (preferCloudPlan ? cloudRouteEdits : localRouteEdits);

  const mergedOptional = isFirstSync
    ? unionIdMaps(localOptional, cloudOptional)
    : (preferCloudPlan ? cloudOptional : localOptional);

  const merged = {
    lang: preferCloudSettings && cloudData.profile?.lang ? cloudData.profile.lang : localState.lang,
    preferElevator: preferCloudSettings && typeof cloudData.profile?.prefer_elevator === 'boolean'
      ? cloudData.profile.prefer_elevator
      : localState.preferElevator,
    autoPlayNext: preferCloudSettings && typeof cloudData.profile?.auto_play_next === 'boolean'
      ? cloudData.profile.auto_play_next
      : localState.autoPlayNext,
    largeText: preferCloudSettings && typeof cloudData.profile?.large_text === 'boolean'
      ? cloudData.profile.large_text
      : localState.largeText,
    duration: preferCloudSettings && Number.isFinite(cloudData.profile?.duration)
      ? cloudData.profile.duration
      : localState.duration,
    playbackRate: clampRate(preferCloudSettings && Number.isFinite(cloudData.profile?.playback_rate)
      ? cloudData.profile.playback_rate
      : localState.playbackRate),
    planMode: preferCloudPlan && cloudData.plan?.plan_mode ? cloudData.plan.plan_mode : localState.planMode,
    routeId: preferCloudPlan && cloudData.plan?.route_id ? cloudData.plan.route_id : localState.routeId,
    minutes: preferCloudPlan && Number.isFinite(cloudData.plan?.minutes) ? cloudData.plan.minutes : localState.minutes,
    customTimedIds: preferCloudPlan && cloudData.plan && 'custom_timed_ids' in cloudData.plan
      ? (Array.isArray(cloudData.plan.custom_timed_ids) ? [...cloudData.plan.custom_timed_ids] : null)
      : (localState.customTimedIds ?? null),
    customTimedMinutes: preferCloudPlan && cloudData.plan && 'custom_timed_minutes' in cloudData.plan
      ? (cloudData.plan.custom_timed_minutes ?? null)
      : (localState.customTimedMinutes ?? null),
    myPlanIds: mergedPlan,
    viewed: mergedViewed,
    routeEdits: mergedRouteEdits,
    optionalWorkIds: mergedOptional
  };

  const changed = mergedPlan.join('|') !== localPlan.join('|')
    || [...mergedViewed].sort().join('|') !== [...localViewed].sort().join('|')
    || stableIdMapKey(mergedRouteEdits) !== stableIdMapKey(localRouteEdits)
    || stableIdMapKey(mergedOptional) !== stableIdMapKey(localOptional)
    || merged.lang !== localState.lang
    || merged.preferElevator !== localState.preferElevator
    || merged.autoPlayNext !== localState.autoPlayNext
    || merged.largeText !== localState.largeText
    || merged.duration !== localState.duration
    || merged.playbackRate !== localState.playbackRate
    || merged.planMode !== localState.planMode
    || merged.routeId !== localState.routeId
    || merged.minutes !== localState.minutes
    || (merged.customTimedIds || []).join('|') !== (localState.customTimedIds || []).join('|')
    || merged.customTimedMinutes !== (localState.customTimedMinutes ?? null);

  return {merged, changed};
}

/**
 * URLハッシュ（Magic Link / OAuth リダイレクト戻り）からセッション情報を抽出する。
 */
export function parseAuthHash(hash) {
  if (!hash || !hash.includes('access_token=')) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const accessToken = params.get('access_token');
  if (!accessToken) return null;
  const expiresIn = Number(params.get('expires_in') || 3600);
  return {
    access_token: accessToken,
    refresh_token: params.get('refresh_token') || '',
    token_type: params.get('token_type') || 'bearer',
    expires_at: Math.floor(Date.now() / 1000) + expiresIn
  };
}

export function createCloudSyncClient({
  url = SUPABASE_URL,
  anonKey = SUPABASE_ANON_KEY,
  fetchImpl = typeof fetch === 'function' ? fetch.bind(globalThis) : null,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
} = {}) {
  const configured = isSupabaseConfigured({url, anonKey});
  const baseUrl = String(url || '').replace(/\/+$/, '');

  function readSession() {
    try {
      const raw = storage?.getItem(AUTH_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function writeSession(session) {
    try {
      if (session) storage?.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
      else storage?.removeItem(AUTH_STORAGE_KEY);
    } catch { /* ignore */ }
  }

  function readSyncMeta() {
    try {
      const raw = storage?.getItem(SYNC_META_KEY);
      return raw ? JSON.parse(raw) : {pending: false, lastSyncedAt: null, updatedAt: 0};
    } catch {
      return {pending: false, lastSyncedAt: null, updatedAt: 0};
    }
  }

  function writeSyncMeta(meta) {
    try {
      storage?.setItem(SYNC_META_KEY, JSON.stringify(meta));
    } catch { /* ignore */ }
  }

  function headers(accessToken = null, extra = {}) {
    return {
      apikey: anonKey,
      Authorization: `Bearer ${accessToken || anonKey}`,
      'Content-Type': 'application/json',
      ...extra
    };
  }

  async function refreshSessionIfNeeded(session) {
    if (!configured || !session || !fetchImpl) return session;
    const nowSec = Math.floor(Date.now() / 1000);
    if (session.expires_at && session.expires_at - nowSec > 90) return session;
    if (!session.refresh_token) return null;
    const res = await fetchImpl(`${baseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({refresh_token: session.refresh_token})
    });
    if (!res.ok) {
      writeSession(null);
      return null;
    }
    const next = await res.json();
    const stored = {
      access_token: next.access_token,
      refresh_token: next.refresh_token || session.refresh_token,
      expires_at: next.expires_at || (nowSec + Number(next.expires_in || 3600)),
      user: next.user || session.user || null
    };
    writeSession(stored);
    return stored;
  }

  async function fetchCurrentUser(accessToken) {
    if (!configured || !accessToken || !fetchImpl) return null;
    const res = await fetchImpl(`${baseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: headers(accessToken)
    });
    if (!res.ok) return null;
    return res.json();
  }

  async function restoreSessionFromHash(hash = typeof location !== 'undefined' ? location.hash : '') {
    if (!configured) return null;
    const parsed = parseAuthHash(hash);
    if (!parsed) return refreshSessionIfNeeded(readSession());
    const user = await fetchCurrentUser(parsed.access_token);
    if (!user) return null;
    const session = {...parsed, user};
    writeSession(session);
    return session;
  }

  function buildGoogleAuthUrl(redirectTo) {
    if (!configured) return '';
    const params = new URLSearchParams({
      provider: 'google',
      redirect_to: redirectTo
    });
    return `${baseUrl}/auth/v1/authorize?${params.toString()}`;
  }

  async function sendMagicLink(email, redirectTo) {
    if (!configured || !fetchImpl) return {ok: false, error: 'not-configured'};
    const cleanEmail = String(email || '').trim();
    if (!cleanEmail || !cleanEmail.includes('@')) return {ok: false, error: 'invalid-email'};
    const res = await fetchImpl(`${baseUrl}/auth/v1/otp`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        email: cleanEmail,
        create_user: true,
        options: {emailRedirectTo: redirectTo}
      })
    });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.json())?.msg || ''; } catch { /* ignore */ }
      return {ok: false, error: detail || `http-${res.status}`};
    }
    return {ok: true};
  }

  async function signOut() {
    const session = readSession();
    writeSession(null);
    if (!configured || !session?.access_token || !fetchImpl) return;
    try {
      await fetchImpl(`${baseUrl}/auth/v1/logout`, {
        method: 'POST',
        headers: headers(session.access_token)
      });
    } catch { /* ignore offline logout */ }
  }

  async function pullCloudData(session) {
    if (!configured || !session?.user?.id || !fetchImpl) return null;
    const valid = await refreshSessionIfNeeded(session);
    if (!valid?.access_token) return null;
    const uid = encodeURIComponent(valid.user.id);
    const reqHeaders = headers(valid.access_token);
    const [profRes, planRes, progRes] = await Promise.all([
      fetchImpl(`${baseUrl}/rest/v1/user_profiles?user_id=eq.${uid}&select=*`, {headers: reqHeaders}),
      fetchImpl(`${baseUrl}/rest/v1/user_plans?owner_id=eq.${uid}&slot=eq.default&select=*`, {headers: reqHeaders}),
      fetchImpl(`${baseUrl}/rest/v1/user_progress?user_id=eq.${uid}&select=*`, {headers: reqHeaders})
    ]);
    if (!profRes.ok || !planRes.ok || !progRes.ok) throw new Error('cloud-pull-failed');
    const [profiles, plans, progresses] = await Promise.all([profRes.json(), planRes.json(), progRes.json()]);
    return {
      profile: profiles[0] || null,
      plan: plans[0] || null,
      progress: progresses[0] || null
    };
  }

  async function pushCloudData(session, snapshot) {
    if (!configured || !session?.user?.id || !fetchImpl) return false;
    const valid = await refreshSessionIfNeeded(session);
    if (!valid?.access_token) return false;
    const nowIso = new Date().toISOString();
    const uid = valid.user.id;
    const upsertHeaders = headers(valid.access_token, {Prefer: 'resolution=merge-duplicates,return=minimal'});

    const profileBody = {
      user_id: uid,
      lang: snapshot.lang || 'ja',
      prefer_elevator: Boolean(snapshot.preferElevator),
      auto_play_next: Boolean(snapshot.autoPlayNext),
      large_text: Boolean(snapshot.largeText),
      duration: Number(snapshot.duration) || 60,
      playback_rate: Number(snapshot.playbackRate) || 1,
      updated_at: nowIso
    };
    const progressBody = {
      user_id: uid,
      viewed_ids: Array.isArray(snapshot.viewed) ? snapshot.viewed : [...(snapshot.viewed || [])],
      selected_work_id: snapshot.selected || null,
      floor: Number.isFinite(snapshot.floor) ? snapshot.floor : -2,
      updated_at: nowIso
    };
    const planBody = {
      owner_id: uid,
      slot: 'default',
      title: 'My Plan',
      work_ids: Array.isArray(snapshot.myPlanIds) ? snapshot.myPlanIds : [],
      plan_mode: snapshot.planMode || 'preset',
      route_id: snapshot.routeId || 'preset-90',
      minutes: Number(snapshot.minutes) || 90,
      custom_timed_ids: Array.isArray(snapshot.customTimedIds) ? snapshot.customTimedIds : null,
      custom_timed_minutes: snapshot.customTimedMinutes ?? null,
      route_edits: normalizeIdMap(snapshot.routeEdits),
      optional_work_ids: normalizeIdMap(snapshot.optionalWorkIds),
      updated_at: nowIso
    };

    let [p1, p2, p3] = await Promise.all([
      fetchImpl(`${baseUrl}/rest/v1/user_profiles?on_conflict=user_id`, {
        method: 'POST',
        headers: upsertHeaders,
        body: JSON.stringify(profileBody)
      }),
      fetchImpl(`${baseUrl}/rest/v1/user_progress?on_conflict=user_id`, {
        method: 'POST',
        headers: upsertHeaders,
        body: JSON.stringify(progressBody)
      }),
      fetchImpl(`${baseUrl}/rest/v1/user_plans?on_conflict=owner_id,slot`, {
        method: 'POST',
        headers: upsertHeaders,
        body: JSON.stringify(planBody)
      })
    ]);
    // Tolerate unmigrated Supabase schemas (PostgREST PGRST204: unknown column) without blocking sync.
    if (!p3.ok && p3.status === 400) {
      let errCode = '';
      try { errCode = (await p3.clone().json())?.code || ''; } catch { /* ignore */ }
      if (errCode === 'PGRST204') {
        const {route_edits: _re, optional_work_ids: _ow, ...legacyPlanBody} = planBody;
        p3 = await fetchImpl(`${baseUrl}/rest/v1/user_plans?on_conflict=owner_id,slot`, {
          method: 'POST',
          headers: upsertHeaders,
          body: JSON.stringify(legacyPlanBody)
        });
      }
    }
    if (!p1.ok || !p2.ok || !p3.ok) throw new Error('cloud-push-failed');
    writeSyncMeta({pending: false, lastSyncedAt: nowIso, updatedAt: Date.now()});
    return true;
  }

  function clearLocalSession() {
    writeSession(null);
  }

  /**
   * ログイン時にサーバー側の `user_profiles.active_device_id` を現在の端末IDで上書き登録する。
   * これにより、同一アカウントでログイン中だった旧端末は次回照合時に自動ログアウトされる。
   */
  async function claimActiveDevice(session, deviceId) {
    if (!configured || !session?.user?.id || !deviceId || !fetchImpl) return {ok: false, skipped: true};
    const valid = await refreshSessionIfNeeded(session);
    if (!valid?.access_token) return {ok: false, skipped: true};
    const nowIso = new Date().toISOString();
    const upsertHeaders = headers(valid.access_token, {Prefer: 'resolution=merge-duplicates,return=minimal'});
    const res = await fetchImpl(`${baseUrl}/rest/v1/user_profiles?on_conflict=user_id`, {
      method: 'POST',
      headers: upsertHeaders,
      body: JSON.stringify({
        user_id: valid.user.id,
        active_device_id: String(deviceId),
        active_device_updated_at: nowIso,
        updated_at: nowIso
      })
    });
    if (!res.ok) return {ok: false, status: res.status};
    return {ok: true, deviceId: String(deviceId)};
  }

  /**
   * サーバー側の `user_profiles.active_device_id` を照合用に取得する。
   * ネットワーク障害や未マイグレーション時は `ok: false` を返し、誤ログアウトを防ぐ。
   */
  async function fetchActiveDeviceId(session) {
    if (!configured || !session?.user?.id || !fetchImpl) return {ok: false, skipped: true, activeDeviceId: null};
    const valid = await refreshSessionIfNeeded(session);
    if (!valid?.access_token) return {ok: false, skipped: true, activeDeviceId: null};
    const uid = encodeURIComponent(valid.user.id);
    const res = await fetchImpl(`${baseUrl}/rest/v1/user_profiles?user_id=eq.${uid}&select=active_device_id`, {
      method: 'GET',
      headers: headers(valid.access_token)
    });
    if (!res.ok) return {ok: false, status: res.status, activeDeviceId: null};
    const rows = await res.json();
    const activeDeviceId = rows?.[0]?.active_device_id ?? null;
    return {ok: true, activeDeviceId: activeDeviceId ? String(activeDeviceId) : null};
  }

  return {
    configured,
    readSession,
    writeSession,
    clearLocalSession,
    readSyncMeta,
    writeSyncMeta,
    restoreSessionFromHash,
    buildGoogleAuthUrl,
    sendMagicLink,
    signOut,
    claimActiveDevice,
    fetchActiveDeviceId,
    pullCloudData,
    pushCloudData
  };
}

export function createAuthSyncController(ctx, client = createCloudSyncClient(), {deviceId: customDeviceId = null, storage = undefined} = {}) {
  const {state} = ctx;
  state.auth.configured = client.configured;
  const meta = client.readSyncMeta();
  state.auth.pending = Boolean(meta.pending);
  state.auth.lastSyncedAt = meta.lastSyncedAt || null;

  const deviceId = customDeviceId || getOrCreateDeviceId(storage);
  let pushTimer = null;
  let lastDeviceCheckAt = 0;
  let activeDeviceCheckPromise = null;
  let evictionHandled = false;

  function buildSnapshot() {
    const syncMeta = client.readSyncMeta();
    return {
      lang: state.lang,
      preferElevator: state.preferElevator,
      autoPlayNext: state.autoPlayNext,
      largeText: state.largeText,
      duration: state.duration,
      playbackRate: state.playbackRate,
      myPlanIds: [...state.myPlanIds],
      viewed: [...state.viewed],
      routeEdits: normalizeIdMap(state.routeEdits),
      optionalWorkIds: normalizeIdMap(state.optionalWorkIds),
      selected: state.selected,
      floor: state.floor,
      planMode: state.planMode,
      routeId: state.routeId,
      minutes: state.minutes,
      customTimedIds: state.customTimedIds,
      customTimedMinutes: state.customTimedMinutes,
      lastSyncedAt: syncMeta.lastSyncedAt || null,
      updatedAt: syncMeta.updatedAt || 0
    };
  }

  function applyMerged(merged) {
    if (merged.lang && merged.lang !== state.lang) {
      ctx.setAppLang(merged.lang);
      ctx.audio?.handleLanguageChange?.();
      void ctx.audio?.loadDownloads?.().then(() => ctx.render());
    }
    state.preferElevator = Boolean(merged.preferElevator);
    state.autoPlayNext = Boolean(merged.autoPlayNext);
    state.largeText = Boolean(merged.largeText);
    state.duration = merged.duration;
    state.playbackRate = clampRate(merged.playbackRate);
    if (merged.planMode === 'preset' || merged.planMode === 'myplan') {
      if (state.planMode !== 'shared') state.planMode = merged.planMode;
    }
    if (merged.routeId && ctx.routes?.some(r => r.id === merged.routeId)) {
      state.routeId = merged.routeId;
    }
    if (Number.isFinite(merged.minutes)) {
      state.minutes = merged.minutes;
    }
    if ('customTimedIds' in merged) {
      const validCustom = Array.isArray(merged.customTimedIds)
        ? merged.customTimedIds.filter(id => ctx.byId[id] && ctx.navigationIndex?.nodes?.has(`work:${id}`))
        : null;
      state.customTimedIds = validCustom?.length ? validCustom : null;
      state.customTimedMinutes = validCustom?.length ? (Number(merged.customTimedMinutes) || state.minutes) : null;
    }
    state.myPlanIds = merged.myPlanIds.filter(id => ctx.byId[id]);
    state.viewed = new Set(merged.viewed.filter(id => ctx.byId[id]));
    if (merged.routeEdits) {
      state.routeEdits = Object.fromEntries(
        Object.entries(normalizeIdMap(merged.routeEdits))
          .filter(([routeId]) => !ctx.routes || ctx.routes.some(r => r.id === routeId))
          .map(([routeId, ids]) => [routeId, ids.filter(id => ctx.byId[id] && (!ctx.navigationIndex || ctx.navigationIndex.nodes.has(`work:${id}`)))])
          .filter(([, ids]) => ids.length)
      );
    }
    if (merged.optionalWorkIds) {
      state.optionalWorkIds = Object.fromEntries(
        Object.entries(normalizeIdMap(merged.optionalWorkIds))
          .filter(([planId]) => planId === 'myplan' || !ctx.routes || ctx.routes.some(r => r.id === planId))
          .map(([planId, ids]) => [planId, ids.filter(id => ctx.byId[id])])
          .filter(([, ids]) => ids.length)
      );
    }
    // Keep navigation consistent if the active route works changed on another device
    if (ctx.navigationIndex && typeof ctx.routableIds === 'function') {
      const rIds = ctx.routableIds();
      const nav = state.navigation;
      const stale = !nav
        || !Array.isArray(nav.routeWorkIds)
        || nav.routeWorkIds.join('|') !== rIds.join('|')
        || (!nav.routeComplete && !ctx.navigationIndex.nodes.has(nav.destinationNodeId));
      if (stale) {
        state.navigation = navigationStateFromRoute(ctx.navigationIndex, rIds);
        const firstId = ctx.currentPlan?.()?.ids?.[0] ?? null;
        if (!state.selected || !ctx.byId[state.selected]) state.selected = firstId;
      }
    }
    ctx.persistState({skipSync: true});
  }

  function forceSignOutByOtherDevice() {
    if (evictionHandled) return;
    evictionHandled = true;
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
    // 他端末の新しいセッションをサーバー側で失効させないよう、この古い端末のローカルセッションのみ破棄する
    client.clearLocalSession();
    state.auth.user = null;
    state.auth.status = 'idle';
    state.auth.pending = false;
    state.auth.message = '';
    state.auth.error = '';
    ctx.billing?.identifyUser?.(null).catch(() => {});
    ctx.handleDeviceSessionEvicted?.();
    ctx.setNotice(ctx.t('auth.kickedByOtherDeviceNotice'), true, 6500);
    ctx.render();
  }

  /**
   * 1アカウント1端末ルール照合（アプリ起動時・フォアグラウンド復帰時・音声再生開始時）。
   * - サーバー側の active_device_id と自端末IDが不一致なら強制ログアウト＆ロック状態に戻し false を返す。
   * - オフライン時・未ログイン時は true を返して利用を妨げない。
   */
  async function verifyActiveDevice({trigger = 'check', force = false} = {}) {
    if (!client.configured || state.offline) return true;
    const session = client.readSession();
    if (!session?.user?.id) return true;

    const nowMs = Date.now();
    if (!force && trigger === 'foreground' && nowMs - lastDeviceCheckAt < 2000) {
      return true;
    }
    if (activeDeviceCheckPromise) return activeDeviceCheckPromise;

    activeDeviceCheckPromise = (async () => {
      try {
        const res = await client.fetchActiveDeviceId(session);
        lastDeviceCheckAt = Date.now();
        if (!res.ok) return true;
        if (!res.activeDeviceId) {
          // 既存ユーザー初回マイグレーション時：まだ端末ID未登録なら自端末を登録する
          await client.claimActiveDevice(session, deviceId);
          return true;
        }
        if (res.activeDeviceId !== deviceId) {
          forceSignOutByOtherDevice();
          return false;
        }
        return true;
      } catch {
        // 圏外・一時通信エラー時は誤ログアウトしない
        return true;
      } finally {
        activeDeviceCheckPromise = null;
      }
    })();

    return activeDeviceCheckPromise;
  }

  async function syncNow({silent = false} = {}) {
    if (!client.configured) return false;
    const session = client.readSession();
    if (!session?.user?.id) return false;
    if (state.offline) {
      state.auth.pending = true;
      client.writeSyncMeta({...client.readSyncMeta(), pending: true});
      return false;
    }
    state.auth.status = 'syncing';
    state.auth.error = '';
    if (!silent) ctx.render();
    try {
      const cloud = await client.pullCloudData(session);
      const serverDeviceId = cloud?.profile?.active_device_id ? String(cloud.profile.active_device_id) : null;
      if (serverDeviceId && serverDeviceId !== deviceId) {
        forceSignOutByOtherDevice();
        return false;
      }
      const {merged, changed} = mergeLocalAndCloudState(buildSnapshot(), cloud);
      if (changed) applyMerged(merged);
      await client.pushCloudData(session, buildSnapshot());
      if (!serverDeviceId) {
        await client.claimActiveDevice(session, deviceId);
      }
      const nextMeta = client.readSyncMeta();
      state.auth.status = 'idle';
      state.auth.pending = false;
      state.auth.lastSyncedAt = nextMeta.lastSyncedAt;
      if (!silent) {
        ctx.setNotice(ctx.t('auth.syncedNotice'), false, 3200);
        ctx.render();
      } else if (changed) {
        ctx.render();
      }
      return true;
    } catch {
      state.auth.status = 'error';
      state.auth.pending = true;
      client.writeSyncMeta({...client.readSyncMeta(), pending: true});
      if (!silent) ctx.render();
      return false;
    }
  }

  function schedulePush() {
    if (!client.configured) return;
    const session = client.readSession();
    if (!session?.user?.id) return;
    const now = Date.now();
    client.writeSyncMeta({...client.readSyncMeta(), pending: true, updatedAt: now});
    state.auth.pending = true;
    if (state.offline) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushTimer = null;
      syncNow({silent: true});
    }, 1500);
  }

  async function init() {
    if (!client.configured) return;
    try {
      const hadAuthHash = typeof location !== 'undefined' && location.hash.includes('access_token=');
      const session = await client.restoreSessionFromHash();
      if (hadAuthHash && typeof history !== 'undefined' && history.replaceState) {
        history.replaceState(null, '', location.pathname + location.search);
      }
      if (session?.user) {
        evictionHandled = false;
        state.auth.user = session.user;
        if (hadAuthHash) {
          // 新規ログイン（Google OAuth / Magic Link 復帰）時はこの端末を唯一のアクティブ端末として上書き登録する
          await client.claimActiveDevice(session, deviceId);
        } else {
          // 既存セッションでのアプリ起動時はサーバー側のアクティブ端末IDと照合する
          const allowed = await verifyActiveDevice({trigger: 'startup', force: true});
          if (!allowed) return;
        }
        ctx.billing?.identifyUser?.(session.user.id).catch(() => {});
        await syncNow({silent: !hadAuthHash});
      }
    } catch { /* keep guest mode working smoothly */ }
  }

  function signInWithGoogle() {
    if (!client.configured || typeof location === 'undefined') return;
    const redirectTo = `${location.origin}${location.pathname}`;
    const target = client.buildGoogleAuthUrl(redirectTo);
    if (target) location.href = target;
  }

  async function signInWithEmail(email) {
    state.auth.emailDraft = String(email || '').trim();
    state.auth.message = '';
    state.auth.error = '';
    if (!state.auth.emailDraft || !state.auth.emailDraft.includes('@')) {
      state.auth.error = ctx.t('auth.invalidEmail');
      ctx.render();
      return false;
    }
    state.auth.status = 'sending';
    ctx.render();
    const redirectTo = typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : '';
    const res = await client.sendMagicLink(state.auth.emailDraft, redirectTo);
    state.auth.status = 'idle';
    if (res.ok) {
      state.auth.message = ctx.t('auth.linkSent');
    } else {
      state.auth.error = ctx.t('auth.sendFailed');
    }
    ctx.render();
    return res.ok;
  }

  async function signOut() {
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
    await client.signOut();
    state.auth.user = null;
    ctx.billing?.identifyUser?.(null).catch(() => {});
    state.auth.status = 'idle';
    state.auth.pending = false;
    state.auth.message = '';
    state.auth.error = '';
    ctx.setNotice(ctx.t('auth.signedOutNotice'), false, 3400);
    ctx.render();
  }

  function flushPending() {
    if (state.auth.pending && state.auth.user && !state.offline) {
      syncNow({silent: true});
    }
  }

  ctx.setPersistListener(schedulePush);

  return {
    init,
    syncNow,
    schedulePush,
    flushPending,
    getDeviceId: () => deviceId,
    verifyActiveDevice,
    signInWithGoogle,
    signInWithEmail,
    signOut
  };
}
