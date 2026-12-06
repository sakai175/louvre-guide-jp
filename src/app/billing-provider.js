import {BILLING_PLAN_IDS, DEFAULT_SELECTED_PLAN_ID, getApiKeyForPlatform, resolveBillingConfig} from '../billing-config.js';

const ANON_USER_ID_STORAGE_KEY = 'louvre-guide-rc-anon-id-v1';

/**
 * 実行環境を自動判定する。
 * - Capacitor ネイティブ iOS アプリ     -> 'ios'     (App Store / StoreKit via @revenuecat/purchases-capacitor)
 * - Capacitor ネイティブ Android アプリ -> 'android' (Google Play Billing via @revenuecat/purchases-capacitor)
 * - 通常の PC / スマホ Web ブラウザ      -> 'web'     (RevenueCat Web Billing / Stripe Adaptive Pricing via @revenuecat/purchases-js)
 */
export function detectBillingPlatform(env = globalThis) {
  const cap = env?.Capacitor;
  if (cap && typeof cap === 'object') {
    const isNative = typeof cap.isNativePlatform === 'function'
      ? Boolean(cap.isNativePlatform())
      : Boolean(cap.isNative);
    const rawPlatform = typeof cap.getPlatform === 'function'
      ? String(cap.getPlatform() || '').toLowerCase()
      : String(cap.platform || '').toLowerCase();
    if (isNative || rawPlatform === 'ios' || rawPlatform === 'android') {
      if (rawPlatform === 'ios') return 'ios';
      if (rawPlatform === 'android') return 'android';
    }
  }
  return 'web';
}

function getOrCreateAnonymousUserId(storage = globalThis.localStorage) {
  try {
    const existing = storage?.getItem?.(ANON_USER_ID_STORAGE_KEY);
    if (existing && typeof existing === 'string') return existing;
  } catch { /* ignore */ }
  const randomPart = (typeof globalThis.crypto?.randomUUID === 'function')
    ? globalThis.crypto.randomUUID().replace(/-/g, '')
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  const generated = `louvre_web_${randomPart}`;
  try {
    storage?.setItem?.(ANON_USER_ID_STORAGE_KEY, generated);
  } catch { /* ignore */ }
  return generated;
}

function toIsoDate(val) {
  if (!val) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return new Date(val).toISOString();
  const str = String(val);
  return Number.isFinite(Date.parse(str)) ? str : null;
}

function inferPlanIdFromProduct(productIdentifier, config) {
  const pid = String(productIdentifier || '').trim();
  if (!pid) return null;
  for (const planId of BILLING_PLAN_IDS) {
    const plan = config.plans?.[planId];
    if (!plan) continue;
    const candidates = [plan.productIds.ios, plan.productIds.android, plan.productIds.web, plan.packageId];
    if (candidates.some(c => c && (pid === c || pid.includes(c)))) return planId;
  }
  if (/annual|year/i.test(pid)) return 'annual';
  if (/3d|3day|72h/i.test(pid)) return 'day3';
  if (/1d|1day|24h/i.test(pid)) return 'day1';
  return null;
}

function normalizeEntitlementActive(customerInfo, entitlementId, config) {
  const info = customerInfo?.customerInfo || customerInfo || null;
  if (!info) return {active: false, purchasedAt: null, expiresAt: null, planId: null, willRenew: false, raw: null};
  const activeMap = info.entitlements?.active || {};
  const ent = activeMap[entitlementId] || null;
  if (!ent) return {active: false, purchasedAt: null, expiresAt: null, planId: null, willRenew: false, raw: info};
  const purchasedAt = toIsoDate(ent.latestPurchaseDate || ent.originalPurchaseDate || ent.latestPurchaseDateMillis) || new Date().toISOString();
  const expiresAt = toIsoDate(ent.expirationDate || ent.expirationDateMillis);
  const planId = inferPlanIdFromProduct(ent.productIdentifier || ent.productPlanIdentifier, config);
  return {
    active: true,
    purchasedAt,
    expiresAt,
    planId,
    willRenew: Boolean(ent.willRenew),
    raw: info
  };
}

function isUserCancelledError(err) {
  if (!err || typeof err !== 'object') return false;
  if (err.userCancelled === true) return true;
  const code = String(err.code ?? err.errorCode ?? '').toLowerCase();
  if (code === '1' || code === 'user_cancelled' || code === 'purchase_cancelled' || code === 'purchasecancellederror') {
    return true;
  }
  const msg = String(err.message || '').toLowerCase();
  return msg.includes('cancel');
}

function extractPackageProductId(pkg) {
  if (!pkg) return '';
  return String(
    pkg.product?.identifier
    || pkg.rcBillingProduct?.identifier
    || pkg.webBillingProduct?.identifier
    || ''
  );
}

/**
 * RevenueCat の Package からストア・Stripe が返却した現地通貨価格文字列（priceString）をそのまま取得する。
 * 例: "¥1,000" / "$6.99" / "€5.99" / "CN¥48.00" / "₫169,000"
 */
export function extractLocalizedPrice(pkg) {
  if (!pkg) return {priceString: null, currencyCode: null};
  const priceString = pkg.product?.priceString
    || pkg.rcBillingProduct?.currentPrice?.formattedPrice
    || pkg.webBillingProduct?.currentPrice?.formattedPrice
    || pkg.priceString
    || null;
  const currencyCode = pkg.product?.currencyCode
    || pkg.rcBillingProduct?.currentPrice?.currency
    || pkg.webBillingProduct?.currentPrice?.currency
    || null;
  return {
    priceString: priceString ? String(priceString) : null,
    currencyCode: currencyCode ? String(currencyCode) : null
  };
}

function resolveOfferingRoot(offerings, offeringId) {
  if (!offerings) return null;
  if (offeringId && offeringId !== 'default' && offerings.all?.[offeringId]) {
    return offerings.all[offeringId];
  }
  return offerings.current || offerings.all?.[offeringId] || Object.values(offerings.all || {})[0] || null;
}

function matchPackageForPlan(offering, planConfig, platform) {
  if (!offering || !planConfig) return null;
  const available = Array.isArray(offering.availablePackages) ? offering.availablePackages : [];
  const productId = planConfig.productIds[platform] || planConfig.productIds.web;

  // 1) RevenueCat Package Identifier 完全一致（例: 'pass_1day', 'pass_3day', '$rc_annual'）
  if (planConfig.packageId) {
    const byPkgId = available.find(pkg => pkg?.identifier === planConfig.packageId);
    if (byPkgId) return byPkgId;
  }
  // 2) 年間プランは RevenueCat 標準の offering.annual を優先チェック
  if (planConfig.id === 'annual' && offering.annual) {
    return offering.annual;
  }
  // 3) ストア商品ID 一致（例: 'louvre_pass_1day', 'louvre_pass_3day', 'louvre_pass_annual'）
  if (productId) {
    const byProd = available.find(pkg => {
      const pid = extractPackageProductId(pkg);
      return pid === productId || pid.startsWith(`${productId}:`);
    });
    if (byProd) return byProd;
  }
  return null;
}

async function defaultLoadCapacitorPurchases(env = globalThis) {
  const bridged = env?.Capacitor?.Plugins?.Purchases;
  if (bridged && typeof bridged.configure === 'function') return bridged;
  try {
    const modName = '@revenuecat/purchases-capacitor';
    const mod = await import(/* @vite-ignore */ modName);
    if (mod?.Purchases) return mod.Purchases;
  } catch { /* not bundled in plain static PWA mode */ }
  return null;
}

async function defaultLoadWebPurchases(webSdkUrl) {
  try {
    const modName = '@revenuecat/purchases-js';
    const mod = await import(/* @vite-ignore */ modName);
    if (mod?.Purchases) return mod.Purchases;
  } catch { /* fall back to ESM URL */ }
  if (webSdkUrl) {
    const mod = await import(/* @vite-ignore */ webSdkUrl);
    if (mod?.Purchases) return mod.Purchases;
    if (mod?.default?.Purchases) return mod.default.Purchases;
  }
  return null;
}

/**
 * RevenueCat 3プラットフォーム統合プロバイダ（3段階パス＋現地通貨自動表示対応）。
 * - iOS     : @revenuecat/purchases-capacitor (StoreKit)
 * - Android : @revenuecat/purchases-capacitor (Google Play Billing)
 * - Web     : @revenuecat/purchases-js        (RevenueCat Web Billing / Stripe Adaptive Pricing)
 */
export function createRevenueCatProvider({
  config: configOverrides = {},
  env = globalThis,
  storage = globalThis.localStorage,
  loadCapacitorPurchases = null,
  loadWebPurchases = null
} = {}) {
  const config = resolveBillingConfig(configOverrides);
  const platform = detectBillingPlatform(env);
  const apiKey = getApiKeyForPlatform(platform, config);

  let initialized = false;
  let initPromise = null;
  let nativePurchases = null;
  let webPurchasesInstance = null;
  let currentUserId = null;

  /** @type {Record<string, any>} */
  const cachedPackages = {};
  /** @type {Record<string, {priceString: string | null, currencyCode: string | null}>} */
  const cachedPrices = {};

  function isConfigured() {
    return Boolean(apiKey);
  }

  /**
   * UI表示用の3プランカタログを返す。
   * RevenueCat から現地通貨価格（priceString）を取得できていればそれをそのまま表示し、
   * 未接続・オフライン時のみ `isFallbackPrice: true` として参考価格を返す。
   */
  function getPlanCatalog() {
    return BILLING_PLAN_IDS.map(planId => {
      const plan = config.plans[planId];
      const live = cachedPrices[planId];
      const hasLivePrice = Boolean(live?.priceString);
      return {
        id: planId,
        billingType: plan.billingType,
        durationHours: plan.durationHours,
        recommended: Boolean(plan.recommended),
        packageId: plan.packageId,
        productId: plan.productIds[platform] || plan.productIds.web,
        priceString: hasLivePrice ? live.priceString : plan.fallbackPrice,
        currencyCode: live?.currencyCode || 'JPY',
        isFallbackPrice: !hasLivePrice,
        packageLoaded: Boolean(cachedPackages[planId])
      };
    });
  }

  function getOfferingSummary(planId = DEFAULT_SELECTED_PLAN_ID) {
    const catalog = getPlanCatalog();
    const target = catalog.find(p => p.id === planId) || catalog[0];
    return {
      platform,
      configured: isConfigured(),
      entitlementId: config.entitlementId,
      planId: target.id,
      productId: target.productId,
      priceString: target.isFallbackPrice ? null : target.priceString,
      displayPrice: target.priceString,
      isFallbackPrice: target.isFallbackPrice,
      plans: catalog
    };
  }

  async function ensureInitialized({appUserId = null} = {}) {
    if (!isConfigured()) {
      return {ok: false, notConfigured: true, platform};
    }
    if (initialized) {
      if (appUserId && appUserId !== currentUserId) {
        await identifyUser(appUserId);
      }
      return {ok: true, platform};
    }
    if (initPromise) return initPromise;

    initPromise = (async () => {
      try {
        if (platform === 'ios' || platform === 'android') {
          const loader = typeof loadCapacitorPurchases === 'function'
            ? loadCapacitorPurchases
            : () => defaultLoadCapacitorPurchases(env);
          const sdk = await loader();
          if (!sdk) {
            return {ok: false, sdkUnavailable: true, platform};
          }
          nativePurchases = sdk;
          const configurePayload = {apiKey};
          if (appUserId) configurePayload.appUserID = String(appUserId);
          await nativePurchases.configure(configurePayload);
          currentUserId = appUserId ? String(appUserId) : null;
          initialized = true;
          return {ok: true, platform};
        }

        const loader = typeof loadWebPurchases === 'function'
          ? loadWebPurchases
          : () => defaultLoadWebPurchases(config.webSdkUrl);
        const PurchasesClass = await loader();
        if (!PurchasesClass || typeof PurchasesClass.configure !== 'function') {
          return {ok: false, sdkUnavailable: true, platform};
        }
        const resolvedUserId = appUserId ? String(appUserId) : getOrCreateAnonymousUserId(storage);
        webPurchasesInstance = PurchasesClass.configure(apiKey, resolvedUserId);
        currentUserId = resolvedUserId;
        initialized = true;
        return {ok: true, platform};
      } catch (error) {
        return {ok: false, error, platform};
      } finally {
        initPromise = null;
      }
    })();

    return initPromise;
  }

  async function identifyUser(appUserId) {
    if (!isConfigured() || !initialized) {
      currentUserId = appUserId ? String(appUserId) : currentUserId;
      return {ok: false, notInitialized: true, platform};
    }
    try {
      if (platform === 'ios' || platform === 'android') {
        if (appUserId) {
          if (typeof nativePurchases?.logIn === 'function') {
            const res = await nativePurchases.logIn({appUserID: String(appUserId)});
            currentUserId = String(appUserId);
            return {ok: true, platform, ...normalizeEntitlementActive(res, config.entitlementId, config)};
          }
        } else if (typeof nativePurchases?.logOut === 'function' && currentUserId) {
          const res = await nativePurchases.logOut();
          currentUserId = null;
          return {ok: true, platform, ...normalizeEntitlementActive(res, config.entitlementId, config)};
        }
        return {ok: true, platform, active: false};
      }

      const nextUserId = appUserId ? String(appUserId) : getOrCreateAnonymousUserId(storage);
      if (nextUserId === currentUserId) return syncEntitlement();
      if (typeof webPurchasesInstance?.changeUser === 'function') {
        const info = await webPurchasesInstance.changeUser(nextUserId);
        currentUserId = nextUserId;
        return {ok: true, platform, ...normalizeEntitlementActive(info, config.entitlementId, config)};
      }
      return syncEntitlement();
    } catch (error) {
      return {ok: false, error, platform};
    }
  }

  /**
   * 3段階プラン（day1 / day3 / annual）すべての Offering Package と現地通貨価格を取得してキャッシュする。
   */
  async function fetchOfferings() {
    const ready = await ensureInitialized({appUserId: currentUserId});
    if (!ready.ok) return {ok: false, ...ready, plans: getPlanCatalog()};

    try {
      const offerings = (platform === 'ios' || platform === 'android')
        ? await nativePurchases.getOfferings()
        : await webPurchasesInstance.getOfferings();
      const root = resolveOfferingRoot(offerings, config.offeringId);
      let loadedCount = 0;
      for (const planId of BILLING_PLAN_IDS) {
        const pkg = matchPackageForPlan(root, config.plans[planId], platform);
        if (pkg) {
          cachedPackages[planId] = pkg;
          cachedPrices[planId] = extractLocalizedPrice(pkg);
          loadedCount += 1;
        }
      }
      return {
        ok: loadedCount > 0,
        loadedCount,
        platform,
        plans: getPlanCatalog()
      };
    } catch (error) {
      return {ok: false, error, platform, plans: getPlanCatalog()};
    }
  }

  async function syncEntitlement({appUserId = null} = {}) {
    const ready = await ensureInitialized({appUserId: appUserId || currentUserId});
    if (!ready.ok) return {ok: false, active: false, ...ready};

    try {
      const info = (platform === 'ios' || platform === 'android')
        ? await nativePurchases.getCustomerInfo()
        : await webPurchasesInstance.getCustomerInfo();
      return {
        ok: true,
        platform,
        provider: `revenuecat-${platform}`,
        entitlementId: config.entitlementId,
        ...normalizeEntitlementActive(info, config.entitlementId, config)
      };
    } catch (error) {
      return {ok: false, active: false, error, platform};
    }
  }

  async function purchase({planId = DEFAULT_SELECTED_PLAN_ID, appUserId = null, customerEmail = null} = {}) {
    const resolvedPlanId = BILLING_PLAN_IDS.includes(planId) ? planId : DEFAULT_SELECTED_PLAN_ID;
    const ready = await ensureInitialized({appUserId: appUserId || currentUserId});
    if (!ready.ok) return {ok: false, planId: resolvedPlanId, ...ready};

    if (!cachedPackages[resolvedPlanId]) {
      await fetchOfferings();
    }
    const targetPkg = cachedPackages[resolvedPlanId];
    if (!targetPkg) {
      return {
        ok: false,
        platform,
        planId: resolvedPlanId,
        reason: 'offering_unavailable',
        error: new Error(`No purchasable package found for plan "${resolvedPlanId}"`)
      };
    }

    try {
      let result;
      if (platform === 'ios' || platform === 'android') {
        result = await nativePurchases.purchasePackage({aPackage: targetPkg});
      } else {
        const purchaseArgs = {rcPackage: targetPkg};
        if (customerEmail) purchaseArgs.customerEmail = customerEmail;
        result = await webPurchasesInstance.purchase(purchaseArgs);
      }

      const ent = normalizeEntitlementActive(result, config.entitlementId, config);
      const planMeta = config.plans[resolvedPlanId];
      const txId = result?.transaction?.transactionIdentifier
        || result?.storeTransaction?.transactionIdentifier
        || result?.transactionIdentifier
        || null;
      const productId = extractPackageProductId(targetPkg)
        || result?.productIdentifier
        || planMeta?.productIds?.[platform]
        || null;
      const consumableConfirmed = Boolean(
        planMeta?.billingType === 'consumable' && (ent.active || txId || result?.productIdentifier)
      );
      const ok = Boolean(ent.active || consumableConfirmed);
      return {
        ok,
        active: ent.active,
        platform,
        planId: ent.planId || resolvedPlanId,
        provider: `revenuecat-${platform}`,
        entitlementId: config.entitlementId,
        productId,
        storeTransactionId: txId ? String(txId) : null,
        purchasedAt: ent.purchasedAt || new Date().toISOString(),
        expiresAt: null,
        willRenew: false,
        reason: ok ? null : 'entitlement_inactive'
      };
    } catch (error) {
      if (isUserCancelledError(error)) {
        return {ok: false, cancelled: true, platform, planId: resolvedPlanId};
      }
      return {ok: false, error, platform, planId: resolvedPlanId};
    }
  }

  async function restore({appUserId = null} = {}) {
    const ready = await ensureInitialized({appUserId: appUserId || currentUserId});
    if (!ready.ok) return {ok: false, restored: false, ...ready};

    try {
      const info = (platform === 'ios' || platform === 'android')
        ? await nativePurchases.restorePurchases()
        : await webPurchasesInstance.getCustomerInfo();
      const ent = normalizeEntitlementActive(info, config.entitlementId, config);
      return {
        ok: ent.active,
        restored: ent.active,
        active: ent.active,
        platform,
        planId: ent.planId || null,
        provider: `revenuecat-${platform}`,
        entitlementId: config.entitlementId,
        purchasedAt: ent.purchasedAt,
        expiresAt: ent.expiresAt,
        willRenew: Boolean(ent.willRenew),
        reason: ent.active ? null : 'no_entitlement'
      };
    } catch (error) {
      return {ok: false, restored: false, error, platform};
    }
  }

  return {
    platform,
    config,
    isConfigured,
    getPlanCatalog,
    getOfferingSummary,
    initialize: ensureInitialized,
    identifyUser,
    fetchOfferings,
    fetchOfferingPackage: fetchOfferings,
    syncEntitlement,
    purchase,
    restore
  };
}
