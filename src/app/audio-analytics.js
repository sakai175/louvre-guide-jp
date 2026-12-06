import {SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured} from '../supabase-config.js';
import {normalizeLang} from '../i18n.js';
import {detectBillingPlatform} from './billing-provider.js';

export const ANALYTICS_QUEUE_KEY = 'louvre-audio-analytics-queue-v1';
const MAX_QUEUE_SIZE = 300;
const FLUSH_BATCH_SIZE = 30;
const VALID_EVENT_TYPES = new Set(['play', 'complete', 'stop', 'save']);
const VALID_PLATFORMS = new Set(['web', 'ios', 'android']);

function generateEventId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function clampNumber(value, min, max, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function resolveSupabaseRuntimeConfig(overrides = {}) {
  const runtime = (globalThis.__LOUVRE_SUPABASE_CONFIG__ && typeof globalThis.__LOUVRE_SUPABASE_CONFIG__ === 'object')
    ? globalThis.__LOUVRE_SUPABASE_CONFIG__
    : {};
  const url = String(overrides.url ?? runtime.url ?? SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const anonKey = String(overrides.anonKey ?? runtime.anonKey ?? SUPABASE_ANON_KEY ?? '').trim();
  return {url, anonKey};
}

export function buildAudioAnalyticsEvent({
  workId,
  lang = 'ja',
  eventType,
  playedSec = 0,
  durationSec = 0,
  playbackRate = 1.0,
  platform = null,
  occurredAt = null,
  eventId = null
} = {}) {
  const cleanWorkId = String(workId || '').trim().slice(0, 80);
  const cleanType = String(eventType || '').trim().toLowerCase();
  if (!cleanWorkId || !VALID_EVENT_TYPES.has(cleanType)) return null;

  const cleanLang = normalizeLang(lang);
  const cleanDuration = round1(clampNumber(durationSec, 0, 7200, 0));
  const rawPlayed = cleanType === 'complete' && cleanDuration > 0
    ? Math.max(clampNumber(playedSec, 0, 7200, 0), cleanDuration)
    : clampNumber(playedSec, 0, 7200, 0);
  const cleanPlayed = round1(cleanDuration > 0 ? Math.min(rawPlayed, cleanDuration) : rawPlayed);
  const ratio = cleanType === 'complete'
    ? 1
    : (cleanDuration > 0 ? round3(clampNumber(cleanPlayed / cleanDuration, 0, 1, 0)) : 0);
  const detectedPlatform = String(platform || detectBillingPlatform() || 'web').toLowerCase();
  const cleanPlatform = VALID_PLATFORMS.has(detectedPlatform) ? detectedPlatform : 'web';
  const cleanRate = Math.round(clampNumber(playbackRate, 0.5, 3.0, 1.0) * 100) / 100;
  const isoTime = occurredAt && Number.isFinite(Date.parse(occurredAt))
    ? new Date(occurredAt).toISOString()
    : new Date().toISOString();

  return {
    event_id: eventId || generateEventId(),
    work_id: cleanWorkId,
    lang: cleanLang,
    event_type: cleanType,
    played_sec: cleanPlayed,
    duration_sec: cleanDuration,
    completion_ratio: ratio,
    platform: cleanPlatform,
    playback_rate: cleanRate,
    occurred_at: isoTime
  };
}

/**
 * 匿名音声再生・完聴・保存ログを Supabase (`public.audio_play_events`) へ安全に送信するクライアント。
 * - 個人特定情報は一切含めない（匿名統計のみ）
 * - オフライン時は localStorage キューに保持し、オンライン復帰時にバッチ再送する
 * - event_id 一意制約 + on_conflict=event_id により再送時の重複カウントを防止する
 */
export function createAudioAnalyticsClient({
  url,
  anonKey,
  fetchImpl = typeof fetch === 'function' ? fetch.bind(globalThis) : null,
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  platform = null,
  flushDelayMs = 1500,
  isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false)
} = {}) {
  const resolved = resolveSupabaseRuntimeConfig({url, anonKey});
  const baseUrl = resolved.url;
  const key = resolved.anonKey;
  const configured = isSupabaseConfigured({url: baseUrl, anonKey: key});

  let flushTimer = null;
  let flushing = false;

  function readQueue() {
    try {
      const raw = storage?.getItem?.(ANALYTICS_QUEUE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(item => item && typeof item.event_id === 'string') : [];
    } catch {
      return [];
    }
  }

  function writeQueue(items) {
    try {
      const trimmed = items.length > MAX_QUEUE_SIZE ? items.slice(items.length - MAX_QUEUE_SIZE) : items;
      if (trimmed.length === 0) {
        storage?.removeItem?.(ANALYTICS_QUEUE_KEY);
      } else {
        storage?.setItem?.(ANALYTICS_QUEUE_KEY, JSON.stringify(trimmed));
      }
    } catch { /* storage optional */ }
  }

  function clearTimer() {
    if (flushTimer != null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  }

  function scheduleFlush() {
    if (!configured || !fetchImpl || !isOnline()) return;
    if (flushTimer != null) return;
    if (flushDelayMs <= 0) {
      void flush();
      return;
    }
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flush();
    }, flushDelayMs);
  }

  function enqueue(params) {
    if (!configured) return null;
    const event = buildAudioAnalyticsEvent({...params, platform: params?.platform ?? platform});
    if (!event) return null;
    const queue = readQueue();
    queue.push(event);
    writeQueue(queue);
    scheduleFlush();
    return event;
  }

  async function flush({keepalive = false} = {}) {
    clearTimer();
    if (!configured || !fetchImpl || !isOnline()) {
      return {sent: 0, remaining: readQueue().length};
    }
    if (flushing && !keepalive) {
      return {sent: 0, remaining: readQueue().length};
    }
    const queue = readQueue();
    if (!queue.length) return {sent: 0, remaining: 0};

    flushing = true;
    let totalSent = 0;
    try {
      let currentQueue = queue;
      while (currentQueue.length > 0) {
        const batch = currentQueue.slice(0, FLUSH_BATCH_SIZE);
        const batchIds = new Set(batch.map(item => item.event_id));
        const res = await fetchImpl(`${baseUrl}/rest/v1/audio_play_events?on_conflict=event_id`, {
          method: 'POST',
          headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=ignore-duplicates,return=minimal'
          },
          body: JSON.stringify(batch),
          keepalive
        });
        if (res && res.ok) {
          totalSent += batch.length;
          currentQueue = readQueue().filter(item => !batchIds.has(item.event_id));
          writeQueue(currentQueue);
          if (keepalive) break;
          continue;
        }
        const status = Number(res?.status || 0);
        // 400/422 は不正イベントによる永続失敗のため無限リトライを避けて破棄する
        if (status === 400 || status === 422) {
          currentQueue = readQueue().filter(item => !batchIds.has(item.event_id));
          writeQueue(currentQueue);
          if (keepalive) break;
          continue;
        }
        // 429 / 5xx / ネットワークエラー時はキューに残して次回リトライ
        break;
      }
      return {sent: totalSent, remaining: readQueue().length};
    } catch {
      return {sent: totalSent, remaining: readQueue().length};
    } finally {
      flushing = false;
    }
  }

  return {
    isConfigured: () => configured,
    getQueue: readQueue,
    enqueue,
    flush,
    trackPlay: ({workId, lang, durationSec = 0, playbackRate = 1.0} = {}) => enqueue({
      workId,
      lang,
      eventType: 'play',
      playedSec: 0,
      durationSec,
      playbackRate
    }),
    trackComplete: ({workId, lang, playedSec = 0, durationSec = 0, playbackRate = 1.0} = {}) => enqueue({
      workId,
      lang,
      eventType: 'complete',
      playedSec,
      durationSec,
      playbackRate
    }),
    trackStop: ({workId, lang, playedSec = 0, durationSec = 0, playbackRate = 1.0} = {}) => {
      if (Number(playedSec) < 1) return null;
      return enqueue({
        workId,
        lang,
        eventType: 'stop',
        playedSec,
        durationSec,
        playbackRate
      });
    },
    trackSave: ({workId, lang, durationSec = 0} = {}) => enqueue({
      workId,
      lang,
      eventType: 'save',
      playedSec: 0,
      durationSec,
      playbackRate: 1.0
    })
  };
}
