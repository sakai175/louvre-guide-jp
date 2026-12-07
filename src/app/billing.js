import {
  BILLING_PLAN_IDS,
  DEFAULT_SELECTED_PLAN_ID,
  PASS_ACTIVATION_WINDOW_DAYS,
  resolveBillingConfig
} from '../billing-config.js';
import {createRevenueCatProvider} from './billing-provider.js';

export const BILLING_STORAGE_KEY = 'louvre-guide-billing-v1';

/**
 * 無料版・有料版の境界定数
 * - ルート作成・保存・時間調整（最大180分）・テーマ別・マイプラン：無料版でもすべて開放
 * - 音声ガイドの再生のみ、無料版は45分コース分（最初の5作品）に制限
 * - 課金済み（unused / active）は事前ダウンロード可、ただしタイマーは初回有料音声再生または有効化ボタンで開始
 */
export const FREE_ALLOWED_MINUTES = Object.freeze([45, 90, 120, 150, 180]);
export const FREE_DEFAULT_MINUTES = 45;
export const FREE_COUNT_BOUNDS = Object.freeze({minutes: 45, min: 3, recommended: 4, max: 5});
export const FREE_AUDIO_MAX_COUNT = 5;
export const FREE_AUDIO_WORK_IDS = Object.freeze(['mona', 'victory', 'venus']);
export const PASS_STATUS = Object.freeze({
  UNUSED: 'unused',
  ACTIVE: 'active',
  EXPIRED: 'expired'
});

const DAY_MS = 24 * 3600 * 1000;
const HOUR_MS = 3600 * 1000;
const FREE_AUDIO_SET = new Set(FREE_AUDIO_WORK_IDS);

function generateLocalPassId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `pass_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function durationHoursForPlan(planId, config) {
  const fromConfig = config?.plans?.[planId]?.durationHours;
  if (Number.isFinite(fromConfig) && fromConfig > 0) return fromConfig;
  if (planId === 'day1') return 24;
  if (planId === 'annual') return 24 * 365;
  return 72;
}

function activationWindowMsForPlan(planId, config) {
  const days = config?.plans?.[planId]?.activationWindowDays ?? PASS_ACTIVATION_WINDOW_DAYS;
  return Math.max(1, Number(days) || PASS_ACTIVATION_WINDOW_DAYS) * DAY_MS;
}

function normalizePass(raw, config, fallbackPlatform = 'web', nowMs = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  const planId = BILLING_PLAN_IDS.includes(raw.planId) ? raw.planId : DEFAULT_SELECTED_PLAN_ID;
  const purchasedMs = Number.isFinite(Date.parse(raw.purchasedAt)) ? Date.parse(raw.purchasedAt) : nowMs;
  const purchasedAt = new Date(purchasedMs).toISOString();
  const activationDeadline = Number.isFinite(Date.parse(raw.activationDeadline))
    ? new Date(Date.parse(raw.activationDeadline)).toISOString()
    : new Date(purchasedMs + activationWindowMsForPlan(planId, config)).toISOString();
  const activatedAt = Number.isFinite(Date.parse(raw.activatedAt))
    ? new Date(Date.parse(raw.activatedAt)).toISOString()
    : null;
  const expiresAt = Number.isFinite(Date.parse(raw.expiresAt))
    ? new Date(Date.parse(raw.expiresAt)).toISOString()
    : null;
  let status = raw.status;
  if (status !== PASS_STATUS.UNUSED && status !== PASS_STATUS.ACTIVE && status !== PASS_STATUS.EXPIRED) {
    status = activatedAt || expiresAt ? PASS_STATUS.ACTIVE : PASS_STATUS.UNUSED;
  }
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateLocalPassId(),
    planId,
    status,
    platform: typeof raw.platform === 'string' && raw.platform ? raw.platform : fallbackPlatform,
    provider: typeof raw.provider === 'string' && raw.provider ? raw.provider : 'none',
    productId: typeof raw.productId === 'string' ? raw.productId : null,
    storeTransactionId: typeof raw.storeTransactionId === 'string' ? raw.storeTransactionId : null,
    purchasedAt,
    activationDeadline,
    activatedAt,
    expiresAt,
    entitlementId: typeof raw.entitlementId === 'string' ? raw.entitlementId : null
  };
}

function emptyRecord(platform = 'web') {
  return {
    version: 2,
    passes: [],
    platform
  };
}

function readPersistedBilling(storage = globalThis.localStorage, config = null, nowMs = Date.now()) {
  try {
    const raw = storage?.getItem?.(BILLING_STORAGE_KEY);
    if (!raw) return emptyRecord();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.passes)) {
      const passes = parsed.passes
        .map(item => normalizePass(item, config, parsed.platform || 'web', nowMs))
        .filter(Boolean);
      return {
        version: 2,
        passes,
        platform: typeof parsed.platform === 'string' ? parsed.platform : 'web'
      };
    }
    // 旧バージョン（v1）レコードの安全な移行
    if (parsed?.isPaidUser) {
      const migrated = normalizePass({
        planId: parsed.planId || DEFAULT_SELECTED_PLAN_ID,
        status: parsed.expiresAt ? PASS_STATUS.ACTIVE : PASS_STATUS.UNUSED,
        platform: parsed.platform || 'web',
        provider: parsed.provider || 'none',
        purchasedAt: parsed.purchasedAt || new Date(nowMs).toISOString(),
        activatedAt: parsed.expiresAt ? (parsed.purchasedAt || new Date(nowMs).toISOString()) : null,
        expiresAt: parsed.expiresAt || null,
        entitlementId: parsed.entitlementId || null
      }, config, parsed.platform || 'web', nowMs);
      return {
        version: 2,
        passes: migrated ? [migrated] : [],
        platform: parsed.platform || 'web'
      };
    }
    return emptyRecord();
  } catch {
    return emptyRecord();
  }
}

function writePersistedBilling(record, storage = globalThis.localStorage) {
  try {
    storage?.setItem?.(BILLING_STORAGE_KEY, JSON.stringify({
      version: 2,
      platform: record.platform || 'web',
      passes: Array.isArray(record.passes) ? record.passes : []
    }));
  } catch { /* ignore private mode quota errors */ }
}

/**
 * 3段階消耗型パス（24時間 / 72時間 / 年間）・アクティベーション制（購入から90日以内有効化）・
 * マルチプラットフォーム共通状態管理（unused / active / expired）を集約する課金サービス。
 */
export function createBillingService({
  storage = globalThis.localStorage,
  onChange = null,
  getFreePlanWorkIds = null,
  config: configOverrides = {},
  provider: customProvider = null,
  passBackend = null,
  env = globalThis,
  now = () => Date.now()
} = {}) {
  const config = resolveBillingConfig(configOverrides);
  const billingProvider = customProvider || createRevenueCatProvider({config, env, storage});
  let record = readPersistedBilling(storage, config, now());
  let freePlanWorkIdsProvider = typeof getFreePlanWorkIds === 'function' ? getFreePlanWorkIds : null;

  const notify = () => {
    if (typeof onChange === 'function') onChange(getStatus());
  };

  function evaluatePassExpiries() {
    const currentMs = now();
    let changed = false;
    for (const pass of record.passes) {
      if (pass.status === PASS_STATUS.UNUSED) {
        const deadlineMs = Date.parse(pass.activationDeadline);
        if (Number.isFinite(deadlineMs) && deadlineMs <= currentMs) {
          pass.status = PASS_STATUS.EXPIRED;
          changed = true;
        }
      } else if (pass.status === PASS_STATUS.ACTIVE && pass.expiresAt) {
        const expMs = Date.parse(pass.expiresAt);
        if (Number.isFinite(expMs) && expMs <= currentMs) {
          pass.status = PASS_STATUS.EXPIRED;
          changed = true;
        }
      }
    }
    if (changed) {
      writePersistedBilling(record, storage);
      notify();
    }
    return changed;
  }

  function selectActivePass() {
    return record.passes.find(p => p.status === PASS_STATUS.ACTIVE) || null;
  }

  function selectNextUnusedPass() {
    const unused = record.passes
      .filter(p => p.status === PASS_STATUS.UNUSED)
      .sort((a, b) => Date.parse(a.activationDeadline) - Date.parse(b.activationDeadline));
    return unused[0] || null;
  }

  function selectLatestExpiredPass() {
    const expired = record.passes
      .filter(p => p.status === PASS_STATUS.EXPIRED)
      .sort((a, b) => Date.parse(b.purchasedAt) - Date.parse(a.purchasedAt));
    return expired[0] || null;
  }

  function selectPrimaryPass() {
    return selectActivePass() || selectNextUnusedPass() || selectLatestExpiredPass() || null;
  }

  function hasValidPass() {
    evaluatePassExpiries();
    return Boolean(selectActivePass() || selectNextUnusedPass());
  }

  function isPaidUser() {
    return hasValidPass();
  }

  function getActivePlanId() {
    evaluatePassExpiries();
    const usable = selectActivePass() || selectNextUnusedPass();
    return usable ? usable.planId : null;
  }

  function getMyPassSummary() {
    evaluatePassExpiries();
    const currentMs = now();
    const activePass = selectActivePass();
    const unusedPass = selectNextUnusedPass();
    const primary = activePass || unusedPass || selectLatestExpiredPass();
    const unusedPasses = record.passes
      .filter(p => p.status === PASS_STATUS.UNUSED)
      .sort((a, b) => Date.parse(a.activationDeadline) - Date.parse(b.activationDeadline));
    const status = primary ? primary.status : 'none';
    const activationDaysRemaining = unusedPass
      ? Math.max(0, Math.ceil((Date.parse(unusedPass.activationDeadline) - currentMs) / DAY_MS))
      : 0;
    const remainingMs = activePass && activePass.expiresAt
      ? Math.max(0, Date.parse(activePass.expiresAt) - currentMs)
      : 0;
    return {
      status,
      hasValidPass: Boolean(activePass || unusedPass),
      currentPass: primary ? {...primary} : null,
      activePass: activePass ? {...activePass} : null,
      unusedPass: unusedPass ? {...unusedPass} : null,
      unusedPasses: unusedPasses.map(p => ({
        ...p,
        activationDaysRemaining: Math.max(0, Math.ceil((Date.parse(p.activationDeadline) - currentMs) / DAY_MS))
      })),
      passes: record.passes.map(p => ({...p})),
      activationDeadline: unusedPass?.activationDeadline || null,
      activationDaysRemaining,
      expiresAt: activePass?.expiresAt || null,
      remainingMs
    };
  }

  function getStatus() {
    const summary = getMyPassSummary();
    const current = summary.currentPass;
    return {
      isPaidUser: summary.hasValidPass,
      passStatus: summary.status,
      planId: summary.hasValidPass ? (current?.planId || null) : null,
      purchasedAt: current?.purchasedAt || null,
      activationDeadline: summary.activationDeadline,
      activationDaysRemaining: summary.activationDaysRemaining,
      activatedAt: current?.activatedAt || null,
      expiresAt: summary.expiresAt,
      remainingMs: summary.remainingMs,
      provider: current?.provider || 'none',
      platform: current?.platform || billingProvider.platform,
      entitlementId: current?.entitlementId || null,
      passes: summary.passes,
      currentPlatform: billingProvider.platform,
      storeConfigured: billingProvider.isConfigured(),
      devTestEnabled: config.enableDebugBilling
    };
  }

  function setFreePlanWorkIdsProvider(provider) {
    freePlanWorkIdsProvider = typeof provider === 'function' ? provider : null;
  }

  function isFreeAudioWork(workId, allowedPlanIds = null) {
    const target = String(workId || '');
    if (!target) return false;
    const rawPlanIds = Array.isArray(allowedPlanIds)
      ? allowedPlanIds
      : (freePlanWorkIdsProvider ? freePlanWorkIdsProvider() : null);
    if (Array.isArray(rawPlanIds) && rawPlanIds.length > 0) {
      const capped = rawPlanIds.slice(0, FREE_AUDIO_MAX_COUNT).map(id => String(id || ''));
      return capped.includes(target);
    }
    return FREE_AUDIO_SET.has(target);
  }

  // 仕様1：無料版でもルート作成・保存・時間調整（最大180分）・作品数自由選択を開放
  function canUseDuration() {
    return true;
  }

  function canCustomizePlan() {
    return true;
  }

  function canCreateCustomPlan() {
    return true;
  }

  function canUseThemeCourse() {
    return true;
  }

  function resolveDurationBounds(_minutes, baseBounds) {
    return baseBounds;
  }

  // 仕様1 & 3：音声再生は無料対象または有効パス（unused / active）保持時に許可
  function canPlayAudio(workId, allowedPlanIds = null) {
    if (isFreeAudioWork(workId, allowedPlanIds)) return true;
    return hasValidPass();
  }

  // 仕様3：課金済み（unused / active）なら事前ダウンロード可能（タイマーは進めない）
  function canDownloadAudio(workId, allowedPlanIds = null) {
    if (isFreeAudioWork(workId, allowedPlanIds)) return true;
    return hasValidPass();
  }

  function mergeBackendPasses(remotePasses = []) {
    if (!Array.isArray(remotePasses)) return;
    const normalized = remotePasses
      .map(p => normalizePass(p, config, billingProvider.platform, now()))
      .filter(Boolean);
    // ローカルの UAT / 開発者コードパスはバックエンド同期で消さない
    const localUat = record.passes.filter(p => p.provider === 'uat' || p.provider === 'dev_code');
    const byId = new Map();
    for (const p of [...normalized, ...localUat]) {
      byId.set(p.id, p);
    }
    record.passes = [...byId.values()];
    evaluatePassExpiries();
    writePersistedBilling(record, storage);
    notify();
  }

  async function syncBackendPasses({accessToken = null} = {}) {
    evaluatePassExpiries();
    if (!passBackend || typeof passBackend.syncPasses !== 'function') {
      return {ok: false, skipped: true, passes: getMyPassSummary().passes};
    }
    const res = await passBackend.syncPasses({accessToken});
    if (res?.ok) {
      mergeBackendPasses(res.passes);
      return {ok: true, passes: getMyPassSummary().passes};
    }
    return {ok: false, skipped: Boolean(res?.skipped), passes: getMyPassSummary().passes};
  }

  function upsertLocalPass(pass) {
    const idx = record.passes.findIndex(item => item.id === pass.id);
    if (idx >= 0) record.passes[idx] = pass;
    else record.passes.unshift(pass);
    evaluatePassExpiries();
    writePersistedBilling(record, storage);
    notify();
  }

  function applyEntitlementSync(syncResult) {
    if (!syncResult?.ok) return;
    if (syncResult.active) {
      const existingUsable = selectActivePass() || selectNextUnusedPass();
      if (existingUsable && existingUsable.provider !== 'none') return;
      const planId = syncResult.planId || DEFAULT_SELECTED_PLAN_ID;
      const purchasedMs = Number.isFinite(Date.parse(syncResult.purchasedAt))
        ? Date.parse(syncResult.purchasedAt)
        : now();
      const pass = normalizePass({
        planId,
        status: syncResult.expiresAt ? PASS_STATUS.ACTIVE : PASS_STATUS.UNUSED,
        platform: syncResult.platform || billingProvider.platform,
        provider: syncResult.provider || `revenuecat-${billingProvider.platform}`,
        purchasedAt: new Date(purchasedMs).toISOString(),
        activationDeadline: new Date(purchasedMs + activationWindowMsForPlan(planId, config)).toISOString(),
        activatedAt: syncResult.expiresAt ? new Date(purchasedMs).toISOString() : null,
        expiresAt: syncResult.expiresAt || null,
        entitlementId: syncResult.entitlementId || config.entitlementId
      }, config, billingProvider.platform, now());
      if (pass) upsertLocalPass(pass);
    }
  }

  async function initialize({appUserId = null, accessToken = null} = {}) {
    evaluatePassExpiries();
    const backendPromise = syncBackendPasses({accessToken});
    if (!billingProvider.isConfigured()) {
      await backendPromise;
      return {ok: false, notConfigured: true, platform: billingProvider.platform, plans: getPlanCatalog()};
    }
    const ready = await billingProvider.initialize({appUserId});
    if (!ready?.ok) {
      await backendPromise;
      return {...ready, plans: getPlanCatalog()};
    }
    const [offerResult, syncResult] = await Promise.all([
      billingProvider.fetchOfferings(),
      billingProvider.syncEntitlement({appUserId}),
      backendPromise
    ]);
    applyEntitlementSync(syncResult);
    return {
      ok: true,
      platform: billingProvider.platform,
      plans: offerResult?.plans || getPlanCatalog(),
      isPaidUser: isPaidUser()
    };
  }

  async function identifyUser(appUserId = null, {accessToken = null} = {}) {
    if (appUserId) {
      await syncBackendPasses({accessToken});
    }
    if (!billingProvider.isConfigured()) {
      return {ok: false, notConfigured: true, platform: billingProvider.platform};
    }
    const result = await billingProvider.identifyUser(appUserId);
    if (result?.ok) {
      applyEntitlementSync({
        ok: true,
        active: Boolean(result.active),
        planId: result.planId || null,
        purchasedAt: result.purchasedAt || null,
        expiresAt: result.expiresAt || null,
        provider: `revenuecat-${billingProvider.platform}`,
        platform: billingProvider.platform,
        entitlementId: config.entitlementId
      });
    }
    return result;
  }

  async function executeCheckout({mode = 'store', planId = DEFAULT_SELECTED_PLAN_ID, appUserId = null, customerEmail = null} = {}) {
    const resolvedPlanId = BILLING_PLAN_IDS.includes(planId) ? planId : DEFAULT_SELECTED_PLAN_ID;
    if (mode === 'uat') {
      const nowMs = now();
      const planMeta = config.plans[resolvedPlanId];
      return {
        ok: true,
        provider: 'uat',
        platform: billingProvider.platform,
        planId: resolvedPlanId,
        productId: planMeta?.productIds?.[billingProvider.platform] || null,
        storeTransactionId: `uat_${resolvedPlanId}_${nowMs}`,
        entitlementId: config.entitlementId,
        purchasedAt: new Date(nowMs).toISOString(),
        expiresAt: null
      };
    }
    return billingProvider.purchase({planId: resolvedPlanId, appUserId, customerEmail});
  }

  /**
   * 消耗型パスの購入完了処理。
   * 仕様3・4に従い、購入直後は常に `unused`（未開始）かつ `activationDeadline = purchasedAt + 90日` として登録し、
   * 有効期限カウントダウンは開始しない。
   */
  async function purchasePass(options = {}) {
    const result = await executeCheckout(options);
    if (!result?.ok) {
      return {
        ok: false,
        isPaidUser: isPaidUser(),
        planId: result?.planId || options?.planId || DEFAULT_SELECTED_PLAN_ID,
        cancelled: Boolean(result?.cancelled),
        notConfigured: Boolean(result?.notConfigured),
        sdkUnavailable: Boolean(result?.sdkUnavailable),
        platform: result?.platform || billingProvider.platform,
        reason: result?.reason || null,
        error: result?.error || null
      };
    }

    const planId = BILLING_PLAN_IDS.includes(result.planId)
      ? result.planId
      : (BILLING_PLAN_IDS.includes(options?.planId) ? options.planId : DEFAULT_SELECTED_PLAN_ID);
    const purchasedMs = Number.isFinite(Date.parse(result.purchasedAt)) ? Date.parse(result.purchasedAt) : now();
    const purchasedAt = new Date(purchasedMs).toISOString();
    const activationDeadline = new Date(purchasedMs + activationWindowMsForPlan(planId, config)).toISOString();
    const providerName = result.provider || `revenuecat-${billingProvider.platform}`;
    const platformName = result.platform || billingProvider.platform;

    let pass = normalizePass({
      id: generateLocalPassId(),
      planId,
      status: PASS_STATUS.UNUSED,
      platform: platformName,
      provider: providerName,
      productId: result.productId || config.plans?.[planId]?.productIds?.[platformName] || null,
      storeTransactionId: result.storeTransactionId || null,
      purchasedAt,
      activationDeadline,
      activatedAt: null,
      expiresAt: null,
      entitlementId: result.entitlementId || config.entitlementId
    }, config, platformName, now());

    if (providerName !== 'uat' && passBackend && typeof passBackend.registerPass === 'function') {
      const synced = await passBackend.registerPass({
        planId: pass.planId,
        platform: pass.platform,
        provider: pass.provider,
        productId: pass.productId,
        storeTransactionId: pass.storeTransactionId,
        accessToken: options?.accessToken || null
      });
      if (synced?.ok && synced.pass) {
        pass = normalizePass({...pass, ...synced.pass}, config, platformName, now());
      }
    }

    upsertLocalPass(pass);
    return {
      ok: true,
      isPaidUser: true,
      status: pass.status,
      pass,
      planId: pass.planId,
      purchasedAt: pass.purchasedAt,
      activationDeadline: pass.activationDeadline,
      expiresAt: pass.expiresAt,
      provider: pass.provider,
      platform: pass.platform
    };
  }

  /**
   * 未開始（unused）パスを有効化（active）し、24h / 72h / 365日 のカウントダウンを開始する。
   * - 90日の有効化期限を過ぎていた場合は expired へ遷移する。
   */
  async function activatePass({passId = null, reason = 'manual', workId = null, accessToken = null} = {}) {
    evaluatePassExpiries();
    const target = passId
      ? record.passes.find(p => p.id === passId)
      : (selectNextUnusedPass() || selectActivePass() || selectLatestExpiredPass());

    if (!target) {
      return {ok: false, activated: false, reason: 'no_pass', status: 'none'};
    }
    if (target.status === PASS_STATUS.ACTIVE) {
      return {ok: true, activated: false, alreadyActive: true, pass: {...target}, status: PASS_STATUS.ACTIVE, planId: target.planId, expiresAt: target.expiresAt};
    }
    if (target.status === PASS_STATUS.EXPIRED) {
      return {ok: false, activated: false, reason: 'activation_expired', pass: {...target}, status: PASS_STATUS.EXPIRED};
    }

    const nowMs = now();
    if (Date.parse(target.activationDeadline) <= nowMs) {
      target.status = PASS_STATUS.EXPIRED;
      writePersistedBilling(record, storage);
      notify();
      return {ok: false, activated: false, reason: 'activation_expired', pass: {...target}, status: PASS_STATUS.EXPIRED};
    }

    if (target.provider !== 'uat' && target.provider !== 'dev_code' && passBackend && typeof passBackend.activatePass === 'function') {
      const synced = await passBackend.activatePass(target.id, {accessToken});
      if (synced?.ok && synced.pass) {
        const updated = normalizePass({...target, ...synced.pass}, config, target.platform, nowMs);
        upsertLocalPass(updated);
        if (updated.status === PASS_STATUS.EXPIRED) {
          return {ok: false, activated: false, reason: 'activation_expired', pass: {...updated}, status: PASS_STATUS.EXPIRED};
        }
        return {
          ok: true,
          activated: true,
          reason,
          workId,
          pass: {...updated},
          status: updated.status,
          planId: updated.planId,
          activatedAt: updated.activatedAt,
          expiresAt: updated.expiresAt
        };
      }
    }

    const hours = durationHoursForPlan(target.planId, config);
    target.status = PASS_STATUS.ACTIVE;
    target.activatedAt = new Date(nowMs).toISOString();
    target.expiresAt = new Date(nowMs + hours * HOUR_MS).toISOString();
    writePersistedBilling(record, storage);
    notify();

    return {
      ok: true,
      activated: true,
      reason,
      workId,
      pass: {...target},
      status: target.status,
      planId: target.planId,
      activatedAt: target.activatedAt,
      expiresAt: target.expiresAt
    };
  }

  /**
   * 対象作品の再生時に未開始（unused）パスの初回有効化が必要かどうかを返す。
   * - 無料対象作品、またはすでに利用中（active）パスがある場合は false。
   */
  function needsActivationForAudio(workId, {allowedPlanIds = null} = {}) {
    if (isFreeAudioWork(workId, allowedPlanIds)) return false;
    evaluatePassExpiries();
    if (selectActivePass()) return false;
    return Boolean(selectNextUnusedPass());
  }

  /**
   * 音声再生開始時に呼び出し、有料音声かつ未開始（unused）パスの場合のみアクティベートする。
   * - 無料対象作品の再生ではタイマーを開始しない。
   * - ダウンロード（保存）からは呼ばない（事前キャッシュではタイマーを進めない）。
   */
  async function ensurePassActivatedForAudio(workId, {allowedPlanIds = null, accessToken = null} = {}) {
    if (isFreeAudioWork(workId, allowedPlanIds)) {
      return {ok: true, freeAudio: true, activatedNow: false, status: getMyPassSummary().status};
    }
    evaluatePassExpiries();
    const active = selectActivePass();
    if (active) {
      return {ok: true, freeAudio: false, activatedNow: false, status: PASS_STATUS.ACTIVE, pass: {...active}};
    }
    const unused = selectNextUnusedPass();
    if (!unused) {
      return {ok: false, freeAudio: false, activatedNow: false, reason: 'locked', status: getMyPassSummary().status};
    }
    const res = await activatePass({passId: unused.id, reason: 'paid_audio', workId, accessToken});
    return {
      ok: Boolean(res.ok),
      freeAudio: false,
      activatedNow: Boolean(res.activated),
      status: res.status,
      pass: res.pass || null,
      reason: res.reason || null
    };
  }

  async function restorePurchases({appUserId = null, accessToken = null} = {}) {
    const backendSync = await syncBackendPasses({accessToken});
    if (backendSync.ok && hasValidPass()) {
      const current = selectActivePass() || selectNextUnusedPass();
      return {
        ok: true,
        restored: true,
        isPaidUser: true,
        status: current.status,
        planId: current.planId,
        expiresAt: current.expiresAt,
        activationDeadline: current.activationDeadline,
        provider: current.provider,
        platform: current.platform
      };
    }

    const result = await billingProvider.restore({appUserId});
    if (!result?.ok) {
      return {
        ok: false,
        restored: false,
        isPaidUser: isPaidUser(),
        notConfigured: Boolean(result?.notConfigured),
        sdkUnavailable: Boolean(result?.sdkUnavailable),
        platform: result?.platform || billingProvider.platform,
        reason: result?.reason || 'no_entitlement',
        error: result?.error || null
      };
    }

    const planId = BILLING_PLAN_IDS.includes(result.planId) ? result.planId : DEFAULT_SELECTED_PLAN_ID;
    const purchasedMs = Number.isFinite(Date.parse(result.purchasedAt)) ? Date.parse(result.purchasedAt) : now();
    const restoredPass = normalizePass({
      id: generateLocalPassId(),
      planId,
      status: result.expiresAt ? PASS_STATUS.ACTIVE : PASS_STATUS.UNUSED,
      platform: result.platform || billingProvider.platform,
      provider: result.provider || `revenuecat-${billingProvider.platform}`,
      purchasedAt: new Date(purchasedMs).toISOString(),
      activationDeadline: new Date(purchasedMs + activationWindowMsForPlan(planId, config)).toISOString(),
      activatedAt: result.expiresAt ? new Date(purchasedMs).toISOString() : null,
      expiresAt: result.expiresAt || null,
      entitlementId: result.entitlementId || config.entitlementId
    }, config, billingProvider.platform, now());
    upsertLocalPass(restoredPass);
    return {
      ok: true,
      restored: true,
      isPaidUser: isPaidUser(),
      status: restoredPass.status,
      planId: restoredPass.planId,
      expiresAt: restoredPass.expiresAt,
      activationDeadline: restoredPass.activationDeadline,
      provider: restoredPass.provider,
      platform: restoredPass.platform
    };
  }

  function isDeveloperCodeEnabled() {
    return Boolean(String(config.developerUnlockCode || '').trim());
  }

  /**
   * 開発者コードで有料プランを無料解放する（即座に active 状態で付与）。
   */
  function redeemDeveloperCode(inputCode, {planId = DEFAULT_SELECTED_PLAN_ID} = {}) {
    const expected = String(config.developerUnlockCode || '').trim();
    if (!expected) {
      return {ok: false, reason: 'disabled', isPaidUser: isPaidUser()};
    }
    const entered = String(inputCode || '').trim();
    if (!entered || entered.toUpperCase() !== expected.toUpperCase()) {
      return {ok: false, reason: 'invalid_code', isPaidUser: isPaidUser()};
    }
    const targetPlanId = BILLING_PLAN_IDS.includes(planId) ? planId : DEFAULT_SELECTED_PLAN_ID;
    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();
    const hours = durationHoursForPlan(targetPlanId, config);
    const expiresAt = new Date(nowMs + hours * HOUR_MS).toISOString();
    const activationDeadline = new Date(nowMs + activationWindowMsForPlan(targetPlanId, config)).toISOString();
    const platformName = billingProvider.platform;

    const pass = normalizePass({
      id: generateLocalPassId(),
      planId: targetPlanId,
      status: PASS_STATUS.ACTIVE,
      platform: platformName,
      provider: 'dev_code',
      productId: config.plans?.[targetPlanId]?.productIds?.[platformName] || null,
      storeTransactionId: null,
      purchasedAt: nowIso,
      activationDeadline,
      activatedAt: nowIso,
      expiresAt,
      entitlementId: config.entitlementId
    }, config, platformName, nowMs);

    upsertLocalPass(pass);
    return {
      ok: true,
      isPaidUser: true,
      status: pass.status,
      planId: pass.planId,
      activatedAt: pass.activatedAt,
      expiresAt: pass.expiresAt,
      provider: 'dev_code',
      platform: platformName,
      pass: {...pass}
    };
  }

  function resetToFree() {
    record = emptyRecord(billingProvider.platform);
    writePersistedBilling(record, storage);
    notify();
    return {isPaidUser: false};
  }

  return {
    getStatus,
    getMyPassSummary,
    getPlatform: () => billingProvider.platform,
    isStoreConfigured: () => billingProvider.isConfigured(),
    isDevTestControlsEnabled: () => Boolean(config.enableDebugBilling),
    isDeveloperCodeEnabled,
    redeemDeveloperCode,
    getPlanCatalog: () => billingProvider.getPlanCatalog(),
    getOfferingSummary: (planId = DEFAULT_SELECTED_PLAN_ID) => billingProvider.getOfferingSummary(planId),
    isPaidUser,
    hasValidPass,
    getActivePlanId,
    setFreePlanWorkIdsProvider,
    isFreeAudioWork,
    canUseDuration,
    canPlayAudio,
    canDownloadAudio,
    canCustomizePlan,
    canCreateCustomPlan,
    canUseThemeCourse,
    resolveDurationBounds,
    initialize,
    identifyUser,
    syncBackendPasses,
    executeCheckout,
    purchasePass,
    purchaseOneTimePass: purchasePass,
    activatePass,
    needsActivationForAudio,
    ensurePassActivatedForAudio,
    restorePurchases,
    resetToFree
  };
}
