import {BILLING_PLAN_IDS, DEFAULT_SELECTED_PLAN_ID, resolveBillingConfig} from '../billing-config.js';
import {createRevenueCatProvider} from './billing-provider.js';

export const BILLING_STORAGE_KEY = 'louvre-guide-billing-v1';

/**
 * 無料プランで利用可能な範囲の定数定義
 * - 滞在時間：45分のみ（作品数は 3 / 4 / 5 作品）
 * - オーディオ再生：無料版45分コースに組み込まれている作品（3〜5作品すべて）を解放、プラン外はロック
 * - 作品の追加・カスタマイズ / マイプラン（1から作成）：有料パス（1日・3日・年間）で解放
 */
export const FREE_ALLOWED_MINUTES = Object.freeze([45]);
export const FREE_DEFAULT_MINUTES = 45;
export const FREE_COUNT_BOUNDS = Object.freeze({minutes: 45, min: 3, recommended: 4, max: 5});
export const FREE_AUDIO_WORK_IDS = Object.freeze(['mona', 'victory', 'venus']);

const FREE_MINUTES_SET = new Set(FREE_ALLOWED_MINUTES);
const FREE_AUDIO_SET = new Set(FREE_AUDIO_WORK_IDS);

function emptyRecord(platform = 'web') {
  return {
    isPaidUser: false,
    planId: null,
    purchasedAt: null,
    expiresAt: null,
    willRenew: false,
    provider: 'none',
    platform,
    entitlementId: null
  };
}

function readPersistedBilling(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(BILLING_STORAGE_KEY);
    if (!raw) return emptyRecord();
    const parsed = JSON.parse(raw);
    return {
      isPaidUser: Boolean(parsed?.isPaidUser),
      planId: typeof parsed?.planId === 'string' && BILLING_PLAN_IDS.includes(parsed.planId) ? parsed.planId : null,
      purchasedAt: typeof parsed?.purchasedAt === 'string' ? parsed.purchasedAt : null,
      expiresAt: typeof parsed?.expiresAt === 'string' ? parsed.expiresAt : null,
      willRenew: Boolean(parsed?.willRenew),
      provider: typeof parsed?.provider === 'string' ? parsed.provider : 'none',
      platform: typeof parsed?.platform === 'string' ? parsed.platform : 'web',
      entitlementId: typeof parsed?.entitlementId === 'string' ? parsed.entitlementId : null
    };
  } catch {
    return emptyRecord();
  }
}

function writePersistedBilling(record, storage = globalThis.localStorage) {
  try {
    storage?.setItem?.(BILLING_STORAGE_KEY, JSON.stringify({
      isPaidUser: Boolean(record.isPaidUser),
      planId: record.planId || null,
      purchasedAt: record.purchasedAt || null,
      expiresAt: record.expiresAt || null,
      willRenew: Boolean(record.willRenew),
      provider: record.provider || 'none',
      platform: record.platform || 'web',
      entitlementId: record.entitlementId || null
    }));
  } catch { /* ignore private mode quota errors */ }
}

/**
 * 3段階パス課金（1日パス・3日パス・年間パス）・マルチプラットフォーム決済（iOS / Android / Web）・
 * 現地通貨表示・購入復元を集約する専用サービス。
 */
export function createBillingService({
  storage = globalThis.localStorage,
  onChange = null,
  getFreePlanWorkIds = null,
  config: configOverrides = {},
  provider: customProvider = null,
  env = globalThis,
  now = () => Date.now()
} = {}) {
  const config = resolveBillingConfig(configOverrides);
  const billingProvider = customProvider || createRevenueCatProvider({config, env, storage});
  let record = readPersistedBilling(storage);
  let freePlanWorkIdsProvider = typeof getFreePlanWorkIds === 'function' ? getFreePlanWorkIds : null;

  const notify = () => {
    if (typeof onChange === 'function') onChange(getStatus());
  };

  function checkExpiry() {
    if (!record.isPaidUser || !record.expiresAt) return false;
    const expMs = Date.parse(record.expiresAt);
    if (Number.isFinite(expMs) && expMs <= now()) {
      record = emptyRecord(billingProvider.platform);
      writePersistedBilling(record, storage);
      notify();
      return true;
    }
    return false;
  }

  function setFreePlanWorkIdsProvider(provider) {
    freePlanWorkIdsProvider = typeof provider === 'function' ? provider : null;
  }

  function getStatus() {
    checkExpiry();
    return {
      ...record,
      currentPlatform: billingProvider.platform,
      storeConfigured: billingProvider.isConfigured(),
      devTestEnabled: config.enableDebugBilling
    };
  }

  function getPlatform() {
    return billingProvider.platform;
  }

  function isStoreConfigured() {
    return billingProvider.isConfigured();
  }

  function isDevTestControlsEnabled() {
    return Boolean(config.enableDebugBilling);
  }

  function getPlanCatalog() {
    return billingProvider.getPlanCatalog();
  }

  function getOfferingSummary(planId = DEFAULT_SELECTED_PLAN_ID) {
    return billingProvider.getOfferingSummary(planId);
  }

  function isPaidUser() {
    checkExpiry();
    return Boolean(record.isPaidUser);
  }

  function getActivePlanId() {
    return isPaidUser() ? (record.planId || DEFAULT_SELECTED_PLAN_ID) : null;
  }

  function canUseDuration(minutes) {
    if (isPaidUser()) return true;
    return FREE_MINUTES_SET.has(Number(minutes));
  }

  function canPlayAudio(workId, allowedPlanIds = null) {
    if (isPaidUser()) return true;
    const target = String(workId || '');
    if (!target) return false;
    const rawPlanIds = Array.isArray(allowedPlanIds)
      ? allowedPlanIds
      : (freePlanWorkIdsProvider ? freePlanWorkIdsProvider() : null);
    if (Array.isArray(rawPlanIds) && rawPlanIds.length > 0) {
      const capped = rawPlanIds.slice(0, FREE_COUNT_BOUNDS.max).map(id => String(id || ''));
      return capped.includes(target);
    }
    return FREE_AUDIO_SET.has(target);
  }

  function canCustomizePlan() {
    return isPaidUser();
  }

  function canCreateCustomPlan() {
    return isPaidUser();
  }

  function canUseThemeCourse() {
    return isPaidUser();
  }

  function resolveDurationBounds(minutes, baseBounds) {
    if (isPaidUser()) return baseBounds;
    return {...FREE_COUNT_BOUNDS};
  }

  function applyEntitlementSync(syncResult) {
    if (!syncResult?.ok) return;
    if (syncResult.active) {
      const nextPlanId = syncResult.planId || record.planId || DEFAULT_SELECTED_PLAN_ID;
      const changed = !record.isPaidUser
        || record.provider !== syncResult.provider
        || record.planId !== nextPlanId
        || record.expiresAt !== (syncResult.expiresAt || null);
      record = {
        isPaidUser: true,
        planId: nextPlanId,
        purchasedAt: syncResult.purchasedAt || record.purchasedAt || new Date(now()).toISOString(),
        expiresAt: syncResult.expiresAt || null,
        willRenew: Boolean(syncResult.willRenew),
        provider: syncResult.provider || `revenuecat-${billingProvider.platform}`,
        platform: syncResult.platform || billingProvider.platform,
        entitlementId: syncResult.entitlementId || config.entitlementId
      };
      writePersistedBilling(record, storage);
      if (changed) notify();
    } else if (record.isPaidUser && record.provider !== 'uat') {
      // 開発者テスト（provider === 'uat'）の手動解除状態はストア同期で消さない
      record = emptyRecord(billingProvider.platform);
      writePersistedBilling(record, storage);
      notify();
    }
  }

  /**
   * 起動時の初期化：RevenueCat を初期化し、3プランすべての現地通貨価格と既存 Entitlement を同期する。
   */
  async function initialize({appUserId = null} = {}) {
    checkExpiry();
    if (!billingProvider.isConfigured()) {
      return {ok: false, notConfigured: true, platform: billingProvider.platform, plans: getPlanCatalog()};
    }
    const ready = await billingProvider.initialize({appUserId});
    if (!ready?.ok) return {...ready, plans: getPlanCatalog()};
    const [offerResult, syncResult] = await Promise.all([
      billingProvider.fetchOfferings(),
      billingProvider.syncEntitlement({appUserId})
    ]);
    applyEntitlementSync(syncResult);
    return {
      ok: true,
      platform: billingProvider.platform,
      plans: offerResult?.plans || getPlanCatalog(),
      isPaidUser: isPaidUser()
    };
  }

  /**
   * アカウントログイン・ログアウト時に RevenueCat の App User ID を同期する。
   */
  async function identifyUser(appUserId = null) {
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
        willRenew: Boolean(result.willRenew),
        provider: `revenuecat-${billingProvider.platform}`,
        platform: billingProvider.platform,
        entitlementId: config.entitlementId
      });
    }
    return result;
  }

  /**
   * 決済実行メソッド。
   * - mode === 'uat'   : 開発者用テストロック解除（1日 / 3日 / 年間パスの切替テスト対応・課金なし）
   * - mode === 'store' : 実行環境（iOS / Android / Web）に応じた RevenueCat 本番決済を実行
   */
  async function executeCheckout({mode = 'store', planId = DEFAULT_SELECTED_PLAN_ID, appUserId = null, customerEmail = null} = {}) {
    const resolvedPlanId = BILLING_PLAN_IDS.includes(planId) ? planId : DEFAULT_SELECTED_PLAN_ID;
    if (mode === 'uat') {
      const planMeta = config.plans[resolvedPlanId];
      const nowMs = now();
      const expiresAt = planMeta?.durationHours
        ? new Date(nowMs + planMeta.durationHours * 3600 * 1000).toISOString()
        : null;
      return {
        ok: true,
        provider: 'uat',
        platform: billingProvider.platform,
        planId: resolvedPlanId,
        entitlementId: config.entitlementId,
        purchasedAt: new Date(nowMs).toISOString(),
        expiresAt,
        willRenew: planMeta?.billingType === 'auto_renewing'
      };
    }
    return billingProvider.purchase({planId: resolvedPlanId, appUserId, customerEmail});
  }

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
    record = {
      isPaidUser: true,
      planId: result.planId || options?.planId || DEFAULT_SELECTED_PLAN_ID,
      purchasedAt: result.purchasedAt || new Date(now()).toISOString(),
      expiresAt: result.expiresAt || null,
      willRenew: Boolean(result.willRenew),
      provider: result.provider || `revenuecat-${billingProvider.platform}`,
      platform: result.platform || billingProvider.platform,
      entitlementId: result.entitlementId || config.entitlementId
    };
    writePersistedBilling(record, storage);
    notify();
    return {
      ok: true,
      isPaidUser: true,
      planId: record.planId,
      expiresAt: record.expiresAt,
      provider: record.provider,
      platform: record.platform
    };
  }

  /**
   * 購入の復元（App Store / Google Play 審査必須機能 + Web Entitlement 再同期）。
   */
  async function restorePurchases({appUserId = null} = {}) {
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
    record = {
      isPaidUser: true,
      planId: result.planId || DEFAULT_SELECTED_PLAN_ID,
      purchasedAt: result.purchasedAt || new Date(now()).toISOString(),
      expiresAt: result.expiresAt || null,
      willRenew: Boolean(result.willRenew),
      provider: result.provider || `revenuecat-${billingProvider.platform}`,
      platform: result.platform || billingProvider.platform,
      entitlementId: result.entitlementId || config.entitlementId
    };
    writePersistedBilling(record, storage);
    notify();
    return {
      ok: true,
      restored: true,
      isPaidUser: true,
      planId: record.planId,
      expiresAt: record.expiresAt,
      provider: record.provider,
      platform: record.platform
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
    getPlatform,
    isStoreConfigured,
    isDevTestControlsEnabled,
    getPlanCatalog,
    getOfferingSummary,
    isPaidUser,
    getActivePlanId,
    setFreePlanWorkIdsProvider,
    canUseDuration,
    canPlayAudio,
    canCustomizePlan,
    canCreateCustomPlan,
    canUseThemeCourse,
    resolveDurationBounds,
    initialize,
    identifyUser,
    executeCheckout,
    purchasePass,
    purchaseOneTimePass: purchasePass,
    restorePurchases,
    resetToFree
  };
}
