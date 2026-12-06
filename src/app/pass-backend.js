import {SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured} from '../supabase-config.js';
import {BILLING_PLAN_IDS} from '../billing-config.js';

function resolveConfig(overrides = {}) {
  const runtime = (globalThis.__LOUVRE_SUPABASE_CONFIG__ && typeof globalThis.__LOUVRE_SUPABASE_CONFIG__ === 'object')
    ? globalThis.__LOUVRE_SUPABASE_CONFIG__
    : {};
  const url = String(overrides.url ?? runtime.url ?? SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const anonKey = String(overrides.anonKey ?? runtime.anonKey ?? SUPABASE_ANON_KEY ?? '').trim();
  return {url, anonKey};
}

export function normalizeBackendPass(row) {
  if (!row || typeof row !== 'object') return null;
  const planId = String(row.plan_id ?? row.planId ?? '').trim();
  if (!BILLING_PLAN_IDS.includes(planId)) return null;
  const rawStatus = String(row.status || 'unused').trim().toLowerCase();
  const status = rawStatus === 'active' || rawStatus === 'expired' ? rawStatus : 'unused';
  const purchasedAt = typeof (row.purchased_at ?? row.purchasedAt) === 'string'
    ? (row.purchased_at ?? row.purchasedAt)
    : null;
  const activationDeadline = typeof (row.activation_deadline ?? row.activationDeadline) === 'string'
    ? (row.activation_deadline ?? row.activationDeadline)
    : null;
  const activatedAt = typeof (row.activated_at ?? row.activatedAt) === 'string'
    ? (row.activated_at ?? row.activatedAt)
    : null;
  const expiresAt = typeof (row.expires_at ?? row.expiresAt) === 'string'
    ? (row.expires_at ?? row.expiresAt)
    : null;
  return {
    id: String(row.id || ''),
    planId,
    status,
    platform: String(row.platform || 'web'),
    provider: String(row.provider || 'web'),
    productId: row.product_id ?? row.productId ?? null,
    storeTransactionId: row.store_transaction_id ?? row.storeTransactionId ?? null,
    purchasedAt,
    activationDeadline,
    activatedAt,
    expiresAt
  };
}

/**
 * Supabase (`public.user_passes` + RPC) で Web / iOS / Android 共通のパス状態
 * （unused / active / expired）と90日有効化期限・残り時間を統一管理するクライアント。
 */
export function createPassBackendClient({
  url,
  anonKey,
  getAccessToken = null,
  fetchImpl = typeof fetch === 'function' ? fetch.bind(globalThis) : null
} = {}) {
  const {url: baseUrl, anonKey: key} = resolveConfig({url, anonKey});
  const configured = isSupabaseConfigured({url: baseUrl, anonKey: key});

  function resolveHeaders(accessToken) {
    return {
      apikey: key,
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    };
  }

  function currentToken(explicitToken = null) {
    const token = explicitToken || (typeof getAccessToken === 'function' ? getAccessToken() : null);
    return typeof token === 'string' && token.trim() ? token.trim() : null;
  }

  async function callRpc(fnName, body = {}, accessToken = null) {
    const token = currentToken(accessToken);
    if (!configured || !fetchImpl || !token) {
      return {ok: false, skipped: true};
    }
    try {
      const res = await fetchImpl(`${baseUrl}/rest/v1/rpc/${fnName}`, {
        method: 'POST',
        headers: resolveHeaders(token),
        body: JSON.stringify(body)
      });
      if (!res || !res.ok) {
        return {ok: false, status: res?.status || 0};
      }
      const data = await res.json().catch(() => null);
      return {ok: true, data};
    } catch (error) {
      return {ok: false, error: String(error?.message || error)};
    }
  }

  async function syncPasses({accessToken = null} = {}) {
    const res = await callRpc('sync_user_passes', {}, accessToken);
    if (!res.ok) return {ok: false, skipped: Boolean(res.skipped), passes: []};
    const list = Array.isArray(res.data) ? res.data.map(normalizeBackendPass).filter(Boolean) : [];
    return {ok: true, passes: list};
  }

  async function registerPass({
    planId,
    platform = 'web',
    provider = 'web',
    productId = null,
    storeTransactionId = null,
    accessToken = null
  } = {}) {
    const res = await callRpc('register_user_pass', {
      p_plan_id: planId,
      p_platform: platform,
      p_provider: provider,
      p_product_id: productId,
      p_store_transaction_id: storeTransactionId
    }, accessToken);
    if (!res.ok) return {ok: false, skipped: Boolean(res.skipped), pass: null};
    const pass = normalizeBackendPass(res.data);
    return {ok: Boolean(pass), pass};
  }

  async function activatePass(passId, {accessToken = null} = {}) {
    if (!passId) return {ok: false, pass: null};
    const res = await callRpc('activate_user_pass', {p_pass_id: passId}, accessToken);
    if (!res.ok) return {ok: false, skipped: Boolean(res.skipped), pass: null};
    const pass = normalizeBackendPass(res.data);
    return {ok: Boolean(pass), pass};
  }

  return {
    isConfigured: () => configured,
    syncPasses,
    registerPass,
    activatePass
  };
}
