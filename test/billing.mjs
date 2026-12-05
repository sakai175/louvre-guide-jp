import assert from 'node:assert/strict';
import {BILLING_PLAN_IDS, resolveBillingConfig} from '../src/billing-config.js';
import {createRevenueCatProvider, detectBillingPlatform} from '../src/app/billing-provider.js';
import {createBillingService} from '../src/app/billing.js';
import {createAuthSyncController, getOrCreateDeviceId} from '../src/app/cloud-sync.js';
import {paywallModalMarkup, paywallView, uatBarMarkup} from '../src/views/paywall.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, val) => { map.set(key, String(val)); },
    removeItem: key => { map.delete(key); }
  };
}

// 1. プラットフォーム自動判定（iOS / Android / Web）
assert.equal(detectBillingPlatform({}), 'web', 'plain browser must be detected as web');
assert.equal(
  detectBillingPlatform({Capacitor: {isNativePlatform: () => true, getPlatform: () => 'ios'}}),
  'ios',
  'Capacitor iOS must be detected as ios'
);
assert.equal(
  detectBillingPlatform({Capacitor: {isNativePlatform: () => true, getPlatform: () => 'android'}}),
  'android',
  'Capacitor Android must be detected as android'
);
assert.equal(
  detectBillingPlatform({Capacitor: {isNativePlatform: () => false, getPlatform: () => 'web'}}),
  'web',
  'Capacitor web mode must be detected as web'
);
assert.deepEqual([...BILLING_PLAN_IDS], ['day1', 'day3', 'annual'], '3-tier pass IDs must be day1, day3, annual');

// 2. iOS (App Store) 3プラン＋現地通貨自動表示（USD）＋購入＆復元
{
  const storage = createMemoryStorage();
  const calls = [];
  const mockIosSdk = {
    async configure(opts) { calls.push(['configure', opts]); },
    async getOfferings() {
      return {
        current: {
          availablePackages: [
            {identifier: 'pass_1day', product: {identifier: 'louvre_pass_1day', priceString: '$6.99', currencyCode: 'USD'}},
            {identifier: 'pass_3day', product: {identifier: 'louvre_pass_3day', priceString: '$11.99', currencyCode: 'USD'}},
            {identifier: '$rc_annual', product: {identifier: 'louvre_pass_annual', priceString: '$17.99', currencyCode: 'USD'}}
          ]
        }
      };
    },
    async getCustomerInfo() { return {customerInfo: {entitlements: {active: {}}}}; },
    async purchasePackage({aPackage}) {
      calls.push(['purchasePackage', aPackage.identifier]);
      return {
        customerInfo: {
          entitlements: {
            active: {
              full_access: {
                productIdentifier: aPackage.product.identifier,
                latestPurchaseDate: '2026-12-02T10:00:00Z',
                expirationDate: '2026-12-05T10:00:00Z',
                willRenew: false
              }
            }
          }
        }
      };
    },
    async restorePurchases() {
      calls.push(['restorePurchases']);
      return {
        customerInfo: {
          entitlements: {
            active: {
              full_access: {
                productIdentifier: 'louvre_pass_annual',
                originalPurchaseDate: '2026-11-01T08:00:00Z',
                expirationDate: '2027-11-01T08:00:00Z',
                willRenew: true
              }
            }
          }
        }
      };
    }
  };
  const iosEnv = {Capacitor: {isNativePlatform: () => true, getPlatform: () => 'ios', Plugins: {Purchases: mockIosSdk}}};
  const provider = createRevenueCatProvider({
    env: iosEnv,
    storage,
    config: {apiKeys: {ios: 'appl_test_key'}, entitlementId: 'full_access'}
  });
  const billing = createBillingService({
    storage,
    provider,
    config: {apiKeys: {ios: 'appl_test_key'}},
    now: () => Date.parse('2026-12-02T12:00:00Z')
  });

  const initRes = await billing.initialize();
  assert.equal(initRes.ok, true);
  const catalog = billing.getPlanCatalog();
  assert.equal(catalog.find(p => p.id === 'day1').priceString, '$6.99', '1-day pass must display dynamic USD store price');
  assert.equal(catalog.find(p => p.id === 'day3').priceString, '$11.99', '3-day pass must display dynamic USD store price');
  assert.equal(catalog.find(p => p.id === 'annual').priceString, '$17.99', 'annual pass must display dynamic USD store price');
  assert.equal(catalog.every(p => !p.isFallbackPrice), true, 'live prices must not be marked fallback');

  // Paywall HTML に現地通貨がそのまま表示され、削除対象の補足文が含まれないこと
  const pwHtml = paywallView({
    state: {lang: 'en', selectedBillingPlanId: 'day3', isPaidUser: false},
    iconUrl: './icons/icon-192.png',
    billing
  });
  assert.match(pwHtml, /\$6\.99/);
  assert.match(pwHtml, /\$11\.99/);
  assert.match(pwHtml, /\$17\.99/);
  assert.doesNotMatch(pwHtml, /paywall-lead/, 'purchase lead paragraph must stay removed');
  assert.doesNotMatch(pwHtml, /paywall-price-footnote/, 'fallback footnote must disappear when live currency prices are loaded');
  assert.doesNotMatch(pwHtml, /<small>[^<]*(?:Non-renewing|Auto-renewing)/, 'purchase button must not include a billing subtitle');

  const buyRes = await billing.purchasePass({mode: 'store', planId: 'day3'});
  assert.equal(buyRes.ok, true);
  assert.equal(buyRes.planId, 'day3');
  assert.equal(buyRes.provider, 'revenuecat-ios');
  assert.equal(billing.isPaidUser(), true);

  billing.resetToFree();
  assert.equal(billing.isPaidUser(), false);

  const restoreRes = await billing.restorePurchases();
  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.restored, true);
  assert.equal(billing.getActivePlanId(), 'annual');
  assert.ok(calls.some(([name, id]) => name === 'purchasePackage' && id === 'pass_3day'));
  assert.ok(calls.some(([name]) => name === 'restorePurchases'));
}

// 3. Android (Google Play) キャンセル＆期限切れ自動ロック復帰テスト
{
  const storage = createMemoryStorage();
  let fakeNow = Date.parse('2026-12-02T10:00:00Z');
  const mockAndroidSdk = {
    async configure() {},
    async getOfferings() {
      return {
        current: {
          availablePackages: [
            {identifier: 'pass_1day', product: {identifier: 'louvre_pass_1day', priceString: '€5.99', currencyCode: 'EUR'}},
            {identifier: 'pass_3day', product: {identifier: 'louvre_pass_3day', priceString: '€10.99', currencyCode: 'EUR'}},
            {identifier: '$rc_annual', product: {identifier: 'louvre_pass_annual', priceString: '€16.99', currencyCode: 'EUR'}}
          ]
        }
      };
    },
    async getCustomerInfo() { return {customerInfo: {entitlements: {active: {}}}}; },
    async purchasePackage() {
      const err = new Error('User cancelled');
      err.userCancelled = true;
      throw err;
    },
    async restorePurchases() { return {customerInfo: {entitlements: {active: {}}}}; }
  };
  const androidEnv = {Capacitor: {isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {Purchases: mockAndroidSdk}}};
  const provider = createRevenueCatProvider({
    env: androidEnv,
    storage,
    config: {apiKeys: {android: 'goog_test_key'}, entitlementId: 'full_access'}
  });
  const billing = createBillingService({
    storage,
    provider,
    config: {apiKeys: {android: 'goog_test_key'}},
    now: () => fakeNow
  });

  const cancelRes = await billing.purchasePass({mode: 'store', planId: 'day1'});
  assert.equal(cancelRes.ok, false);
  assert.equal(cancelRes.cancelled, true);

  // 1日パス（24時間）を UAT モードで解放 → 24時間経過後に自動ロック復帰すること
  await billing.purchasePass({mode: 'uat', planId: 'day1'});
  assert.equal(billing.isPaidUser(), true);
  assert.equal(billing.getActivePlanId(), 'day1');
  fakeNow += 25 * 3600 * 1000;
  assert.equal(billing.isPaidUser(), false, 'expired 1-day pass must automatically revert to locked state');
}

// 4. Web (Stripe Adaptive Pricing / @revenuecat/purchases-js) 3プラン購入＆復元
{
  const storage = createMemoryStorage();
  let configuredUser = null;
  const mockWebPurchasesClass = {
    configure(apiKey, appUserId) {
      configuredUser = {apiKey, appUserId};
      return {
        async getOfferings() {
          return {
            current: {
              availablePackages: [
                {identifier: 'pass_1day', webBillingProduct: {identifier: 'louvre_pass_1day', currentPrice: {formattedPrice: 'CN¥48', currency: 'CNY'}}},
                {identifier: 'pass_3day', webBillingProduct: {identifier: 'louvre_pass_3day', currentPrice: {formattedPrice: 'CN¥88', currency: 'CNY'}}},
                {identifier: '$rc_annual', webBillingProduct: {identifier: 'louvre_pass_annual', currentPrice: {formattedPrice: 'CN¥138', currency: 'CNY'}}}
              ]
            }
          };
        },
        async getCustomerInfo() {
          return {
            entitlements: {
              active: {
                full_access: {productIdentifier: 'louvre_pass_1day', latestPurchaseDate: '2026-12-02T11:00:00Z'}
              }
            }
          };
        },
        async purchase({rcPackage}) {
          assert.equal(rcPackage.identifier, 'pass_1day');
          return {
            customerInfo: {
              entitlements: {
                active: {
                  full_access: {productIdentifier: 'louvre_pass_1day', latestPurchaseDate: '2026-12-02T11:00:00Z'}
                }
              }
            }
          };
        }
      };
    }
  };
  const provider = createRevenueCatProvider({
    env: {},
    storage,
    config: {apiKeys: {web: 'rcb_test_key'}, entitlementId: 'full_access'},
    loadWebPurchases: async () => mockWebPurchasesClass
  });
  const billing = createBillingService({storage, provider, config: {apiKeys: {web: 'rcb_test_key'}}});

  const buyRes = await billing.purchasePass({mode: 'store', planId: 'day1', appUserId: 'user-123'});
  assert.equal(buyRes.ok, true);
  assert.equal(buyRes.provider, 'revenuecat-web');
  assert.equal(configuredUser.appUserId, 'user-123');
  assert.equal(billing.getPlanCatalog().find(p => p.id === 'day1').priceString, 'CN¥48');
}

// 5. 開発者用テストボタン維持（3プラン切替）＆ VITE_ENABLE_DEBUG_BILLING フラグ非表示
{
  const storage = createMemoryStorage();
  const billingDev = createBillingService({storage, env: {}, config: {apiKeys: {ios: '', android: '', web: ''}, enableDebugBilling: true}});
  for (const planId of ['day1', 'day3', 'annual']) {
    const res = await billingDev.purchasePass({mode: 'uat', planId});
    assert.equal(res.ok, true);
    assert.equal(billingDev.getActivePlanId(), planId);
  }
  billingDev.resetToFree();
  assert.equal(billingDev.isPaidUser(), false);

  const baseCtx = b => ({
    state: {lang: 'ja', selectedBillingPlanId: 'day3', isPaidUser: b.isPaidUser(), paywallModal: {open: true, reason: 'general', workId: null}},
    iconUrl: './icons/icon-192.png',
    billing: b
  });

  const pwDev = paywallView(baseCtx(billingDev));
  const modalDev = paywallModalMarkup(baseCtx(billingDev));
  const barDev = uatBarMarkup(baseCtx(billingDev));
  // 比較表の6項目と無料版の評価順（○ → ○ → △ → × → × → ×）を検証
  const freeMarks = [...pwDev.matchAll(/<td class="col-free"><span class="compare-mark[^"]*">([^<]+)<\/span>/g)].map(m => m[1]);
  assert.deepEqual(freeMarks, ['○', '○', '△', '×', '×', '×'], 'comparison table must strictly follow Free-tier order ○ -> ○ -> △ -> × -> × -> ×');
  assert.doesNotMatch(pwDev, /全200作品の音声ガイドと自由なルートを解放/, 'paywall hero heading must be removed');
  assert.match(pwDev, />館内マップ<\/th>/);
  assert.match(pwDev, />45分コース<\/th>/);
  assert.match(pwDev, />音声ガイド<\/th>/);
  assert.match(pwDev, />コースの時間調整<\/th>/);
  assert.match(pwDev, />テーマ別コース<\/th>/);
  assert.match(pwDev, />マイプランの作成<\/th>/);
  assert.ok(pwDev.indexOf('data-continue-free') < pwDev.indexOf('data-restore-purchase'), 'restore button must appear below the free plan button');
  assert.doesNotMatch(pwDev, /paywall-plan-duration|paywall-plan-note/, 'plan cards must show only plan name and price without extra descriptions');
  assert.match(pwDev, /data-select-billing-plan="day1"/);
  assert.match(pwDev, /data-select-billing-plan="day3"/);
  assert.match(pwDev, /data-select-billing-plan="annual"/);
  assert.match(pwDev, /data-uat-purchase/);
  assert.match(pwDev, /data-uat-quick-plan="annual"/);
  assert.match(modalDev, /data-uat-purchase-modal/);
  assert.match(barDev, /data-uat-reset/);

  const billingProd = createBillingService({storage, env: {}, config: {enableDebugBilling: false}});
  assert.equal(billingProd.isDevTestControlsEnabled(), false);
  assert.doesNotMatch(paywallView(baseCtx(billingProd)), /data-uat-purchase|data-uat-quick-plan/);
  assert.doesNotMatch(paywallModalMarkup(baseCtx(billingProd)), /data-uat-purchase-modal|data-uat-quick-plan/);
  assert.equal(uatBarMarkup(baseCtx(billingProd)), '');

  assert.equal(resolveBillingConfig({enableDebugBilling: 'false'}).enableDebugBilling, false);
}

// 6. アカウント使い回し防止（1アカウント1端末ルール）
{
  const storageA = createMemoryStorage();
  const devIdA = getOrCreateDeviceId(storageA);
  assert.equal(devIdA, getOrCreateDeviceId(storageA), 'device ID must persist across calls');

  let serverActiveDeviceId = devIdA;
  let clearedLocal = false;
  let evicted = false;
  let lastNotice = '';
  const fakeSession = {access_token: 'tok', user: {id: 'uid-1', email: 'test@example.com'}};

  const mockClient = {
    configured: true,
    readSession: () => (clearedLocal ? null : fakeSession),
    writeSession: () => {},
    clearLocalSession: () => { clearedLocal = true; },
    readSyncMeta: () => ({pending: false, lastSyncedAt: null}),
    writeSyncMeta: () => {},
    restoreSessionFromHash: async () => fakeSession,
    claimActiveDevice: async (_sess, id) => { serverActiveDeviceId = id; return {ok: true, deviceId: id}; },
    fetchActiveDeviceId: async () => ({ok: true, activeDeviceId: serverActiveDeviceId}),
    pullCloudData: async () => ({profile: {active_device_id: serverActiveDeviceId}, plan: null, progress: null}),
    pushCloudData: async () => true,
    signOut: async () => { clearedLocal = true; }
  };

  const mockCtx = {
    state: {
      lang: 'ja',
      offline: false,
      auth: {configured: true, user: fakeSession.user, status: 'idle', pending: false, message: '', error: ''},
      viewed: new Set(),
      myPlanIds: [],
      routeEdits: {},
      optionalWorkIds: {}
    },
    t: key => (key === 'auth.kickedByOtherDeviceNotice' ? '別の端末でログインされたためログアウトしました' : key),
    setPersistListener: () => {},
    persistState: () => {},
    setNotice: msg => { lastNotice = msg; },
    render: () => {},
    handleDeviceSessionEvicted: () => { evicted = true; }
  };

  const syncCtrl = createAuthSyncController(mockCtx, mockClient, {deviceId: devIdA});

  // 同一端末なら通過
  assert.equal(await syncCtrl.verifyActiveDevice({trigger: 'startup', force: true}), true);
  assert.equal(evicted, false);

  // 別端末Bが同じGoogleアカウントでログインしてサーバーの active_device_id を上書き
  serverActiveDeviceId = 'dev_other_device_B';

  // 音声再生開始時の照合で不一致を検知 → 強制ログアウト＆ロック復帰＆通知表示
  const allowedOnAudio = await syncCtrl.verifyActiveDevice({trigger: 'audio', force: true});
  assert.equal(allowedOnAudio, false, 'stale device must be blocked when another device claimed the account');
  assert.equal(clearedLocal, true, 'stale device must clear only its local session');
  assert.equal(mockCtx.state.auth.user, null, 'stale device must be logged out');
  assert.equal(evicted, true, 'stale device must invoke lock eviction handler');
  assert.equal(lastNotice, '別の端末でログインされたためログアウトしました');
}

console.log('3-tier multi-platform billing + dynamic currency + 1-device enforcement + UAT toggle: passed');
