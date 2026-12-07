// ==============================================================================
// マルチプラットフォーム 3段階課金設定（RevenueCat：iOS / Android / Web 共通 Entitlement）
// ==============================================================================
// 【重要】ここには RevenueCat の Public API Key（公開用キー）のみ記載してください。
// Secret API Key（sk_...）は絶対にフロントエンドのコードや .env に置かないでください。
//
// 設定方法は次のいずれかを選べます：
//   A) 静的PWA構成（現在の npm run build）：このファイルの定数を直接書き換える
//   B) Vite / Capacitor ビルド構成：`.env` に `VITE_RC_API_KEY_*` 等を設定する（自動優先）
//   C) ランタイム注入：`window.__LOUVRE_BILLING_CONFIG__` に設定オブジェクトを渡す

/** Apple App Store 用 Public API Key（例: 'appl_xxxxxxxxxxxxxxxxxxxx'） */
export const REVENUECAT_IOS_API_KEY = '';

/** Google Play 用 Public API Key（例: 'goog_xxxxxxxxxxxxxxxxxxxx'） */
export const REVENUECAT_ANDROID_API_KEY = '';

/** Web Billing（Stripe Adaptive Pricing 連携）用 Public API Key（例: 'rcb_xxxxxxxxxxxxxxxxxxxx'） */
export const REVENUECAT_WEB_API_KEY = '';

/** 3プラットフォーム共通の Entitlement ID（RevenueCat Dashboard で作成） */
export const REVENUECAT_ENTITLEMENT_ID = 'full_access';

/** 使用する Offering ID（空文字または 'default' の場合は Current Offering を使用） */
export const REVENUECAT_OFFERING_ID = 'default';

/** 3段階パスのプランID順序 */
export const BILLING_PLAN_IDS = Object.freeze(['day1', 'day3', 'annual']);
export const DEFAULT_SELECTED_PLAN_ID = 'day3';
/** 購入からアクティベーション（利用開始）までの有効期限（全プラン共通90日） */
export const PASS_ACTIVATION_WINDOW_DAYS = 90;

/**
 * 3段階課金プラン定義（基準通貨 JPY でストア・Stripe 側へ登録）
 * - App Store / Google Play では消耗型（Consumable）として実装し、
 *   利用状態（unused / active / expired）と残り時間はバックエンドで統一管理する。
 * - アプリ内の表示価格は RevenueCat Offering の `priceString`（現地通貨自動変換）を常に優先し、
 *   `fallbackPrice` は未接続・オフライン開発時の参考表示にのみ使用する。
 */
export const BILLING_PLANS = Object.freeze({
  day1: Object.freeze({
    id: 'day1',
    billingType: 'consumable',
    durationHours: 24,
    activationWindowDays: PASS_ACTIVATION_WINDOW_DAYS,
    packageId: 'pass_1day',
    productIds: Object.freeze({
      ios: 'louvre_pass_1day',
      android: 'louvre_pass_1day',
      web: 'louvre_pass_1day'
    }),
    fallbackPrice: '¥1,000',
    recommended: false
  }),
  day3: Object.freeze({
    id: 'day3',
    billingType: 'consumable',
    durationHours: 72,
    activationWindowDays: PASS_ACTIVATION_WINDOW_DAYS,
    packageId: 'pass_3day',
    productIds: Object.freeze({
      ios: 'louvre_pass_3day',
      android: 'louvre_pass_3day',
      web: 'louvre_pass_3day'
    }),
    fallbackPrice: '¥1,800',
    recommended: true
  }),
  annual: Object.freeze({
    id: 'annual',
    billingType: 'consumable',
    durationHours: 24 * 365,
    activationWindowDays: PASS_ACTIVATION_WINDOW_DAYS,
    packageId: '$rc_annual',
    productIds: Object.freeze({
      ios: 'louvre_pass_annual',
      android: 'louvre_pass_annual',
      web: 'louvre_pass_annual'
    }),
    fallbackPrice: '¥2,800',
    recommended: false
  })
});

/**
 * 開発者用テストボタン（3プラン課金テスト切替・未課金リセットバー）の表示フラグ。
 * ストア審査提出・本番公開時は `false`（または環境変数 `VITE_ENABLE_DEBUG_BILLING=false`）
 * に変更するだけで、アプリ全体の開発者テストUIを一括非表示にできます。
 */
export const ENABLE_DEBUG_BILLING = true;
// 後方互換エイリアス
export const ENABLE_DEV_BILLING_TEST_CONTROLS = ENABLE_DEBUG_BILLING;

/**
 * 開発者用無料解放コード（「購入を復元する」横の開発者コード入力から有料プランを無料解放）。
 * 本番運用時は必要に応じて `src/billing-config.js` または環境変数 `VITE_DEV_UNLOCK_CODE` で任意の値へ変更してください。
 * 空文字にすると開発者コードによる解放を無効化できます。
 */
export const DEVELOPER_UNLOCK_CODE = 'CURIO-DEV-2026';

/** バンドラなしの Web 環境で @revenuecat/purchases-js を動的ロードする際の ESM URL */
export const REVENUECAT_WEB_SDK_URL = 'https://esm.sh/@revenuecat/purchases-js@1';

function readEnvValue(key) {
  try {
    const metaEnv = import.meta?.env;
    if (metaEnv && metaEnv[key] !== undefined && metaEnv[key] !== '') return metaEnv[key];
  } catch { /* ignore */ }
  try {
    const procEnv = globalThis.process?.env;
    if (procEnv && procEnv[key] !== undefined && procEnv[key] !== '') return procEnv[key];
  } catch { /* ignore */ }
  return undefined;
}

function parseBoolFlag(raw, fallback) {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
    if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  }
  return Boolean(fallback);
}

/**
 * 静的定数 → 環境変数（VITE_*）→ window.__LOUVRE_BILLING_CONFIG__ → 引数 overrides の順で統合解決する。
 */
export function resolveBillingConfig(overrides = {}) {
  const runtime = (globalThis.__LOUVRE_BILLING_CONFIG__ && typeof globalThis.__LOUVRE_BILLING_CONFIG__ === 'object')
    ? globalThis.__LOUVRE_BILLING_CONFIG__
    : {};

  const pick = (overrideVal, runtimeVal, envKeys, fallback) => {
    if (overrideVal !== undefined && overrideVal !== null) return overrideVal;
    if (runtimeVal !== undefined && runtimeVal !== null) return runtimeVal;
    const keys = Array.isArray(envKeys) ? envKeys : [envKeys];
    for (const k of keys) {
      if (!k) continue;
      const envVal = readEnvValue(k);
      if (envVal !== undefined) return envVal;
    }
    return fallback;
  };

  const apiKeys = {
    ios: String(pick(overrides?.apiKeys?.ios, runtime?.apiKeys?.ios, 'VITE_RC_API_KEY_IOS', REVENUECAT_IOS_API_KEY) || '').trim(),
    android: String(pick(overrides?.apiKeys?.android, runtime?.apiKeys?.android, 'VITE_RC_API_KEY_ANDROID', REVENUECAT_ANDROID_API_KEY) || '').trim(),
    web: String(pick(overrides?.apiKeys?.web, runtime?.apiKeys?.web, 'VITE_RC_API_KEY_WEB', REVENUECAT_WEB_API_KEY) || '').trim()
  };

  const planEnvPrefix = {day1: '1DAY', day3: '3DAY', annual: 'ANNUAL'};
  const plans = {};
  for (const planId of BILLING_PLAN_IDS) {
    const base = BILLING_PLANS[planId];
    const tag = planEnvPrefix[planId];
    const ovPlan = overrides?.plans?.[planId];
    const rtPlan = runtime?.plans?.[planId];
    plans[planId] = {
      id: planId,
      billingType: base.billingType,
      durationHours: base.durationHours,
      recommended: base.recommended,
      fallbackPrice: String(ovPlan?.fallbackPrice ?? rtPlan?.fallbackPrice ?? base.fallbackPrice),
      packageId: String(pick(ovPlan?.packageId, rtPlan?.packageId, `VITE_RC_PACKAGE_ID_${tag}`, base.packageId) || base.packageId).trim(),
      productIds: {
        ios: String(pick(ovPlan?.productIds?.ios, rtPlan?.productIds?.ios, `VITE_BILLING_PRODUCT_ID_${tag}_IOS`, base.productIds.ios) || base.productIds.ios).trim(),
        android: String(pick(ovPlan?.productIds?.android, rtPlan?.productIds?.android, `VITE_BILLING_PRODUCT_ID_${tag}_ANDROID`, base.productIds.android) || base.productIds.android).trim(),
        web: String(pick(ovPlan?.productIds?.web, rtPlan?.productIds?.web, `VITE_BILLING_PRODUCT_ID_${tag}_WEB`, base.productIds.web) || base.productIds.web).trim()
      }
    };
  }

  const rawDebugFlag = pick(
    overrides?.enableDebugBilling ?? overrides?.enableDevTestControls,
    runtime?.enableDebugBilling ?? runtime?.enableDevTestControls,
    ['VITE_ENABLE_DEBUG_BILLING', 'VITE_ENABLE_DEV_BILLING_TEST'],
    ENABLE_DEBUG_BILLING
  );
  const enableDebugBilling = parseBoolFlag(rawDebugFlag, ENABLE_DEBUG_BILLING);

  const developerUnlockCode = String(
    pick(overrides?.developerUnlockCode, runtime?.developerUnlockCode, 'VITE_DEV_UNLOCK_CODE', DEVELOPER_UNLOCK_CODE) || ''
  ).trim();

  return {
    apiKeys,
    entitlementId: String(pick(overrides?.entitlementId, runtime?.entitlementId, 'VITE_RC_ENTITLEMENT_ID', REVENUECAT_ENTITLEMENT_ID) || 'full_access').trim(),
    offeringId: String(pick(overrides?.offeringId, runtime?.offeringId, 'VITE_RC_OFFERING_ID', REVENUECAT_OFFERING_ID) || 'default').trim(),
    plans,
    enableDebugBilling,
    enableDevTestControls: enableDebugBilling,
    developerUnlockCode,
    webSdkUrl: String(pick(overrides?.webSdkUrl, runtime?.webSdkUrl, 'VITE_RC_WEB_SDK_URL', REVENUECAT_WEB_SDK_URL) || REVENUECAT_WEB_SDK_URL).trim()
  };
}

export function getApiKeyForPlatform(platform, config = resolveBillingConfig()) {
  if (platform === 'ios') return config.apiKeys.ios || '';
  if (platform === 'android') return config.apiKeys.android || '';
  return config.apiKeys.web || '';
}

export function isBillingConfiguredForPlatform(platform, config = resolveBillingConfig()) {
  return Boolean(getApiKeyForPlatform(platform, config));
}
