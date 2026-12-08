import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {BILLING_PLANS, BILLING_PLAN_IDS, PASS_ACTIVATION_WINDOW_DAYS, resolveBillingConfig} from '../src/billing-config.js';
import {createRevenueCatProvider, detectBillingPlatform} from '../src/app/billing-provider.js';
import {createPassBackendClient} from '../src/app/pass-backend.js';
import {PASS_STATUS, createBillingService} from '../src/app/billing.js';
import {createAuthSyncController, getOrCreateDeviceId} from '../src/app/cloud-sync.js';
import {paywallModalMarkup, paywallView, uatBarMarkup} from '../src/views/paywall.js';
import {settingsTabView} from '../src/views/settings-tab.js';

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
assert.equal(PASS_ACTIVATION_WINDOW_DAYS, 90, 'activation deadline must be 90 days across all passes');
for (const planId of BILLING_PLAN_IDS) {
  assert.equal(BILLING_PLANS[planId].billingType, 'consumable', `${planId} must be configured as consumable`);
  assert.equal(BILLING_PLANS[planId].activationWindowDays, 90, `${planId} must use 90-day activation window`);
}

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

  // 24時間パス（day1）を UAT モードで購入 → 購入直後は unused（タイマー停止・90日有効化期限）
  const bought = await billing.purchasePass({mode: 'uat', planId: 'day1'});
  assert.equal(bought.ok, true);
  assert.equal(bought.status, PASS_STATUS.UNUSED, 'newly purchased pass must start in unused status');
  assert.equal(billing.isPaidUser(), true);
  assert.equal(billing.getActivePlanId(), 'day1');
  assert.equal(billing.getMyPassSummary().expiresAt, null, 'unused pass must not start expiry countdown yet');
  assert.equal(billing.getMyPassSummary().activationDaysRemaining, 90);
  // 事前ダウンロードおよび無料音声再生ではタイマーを進めない
  assert.equal(billing.canDownloadAudio('lacemaker'), true, 'unused pass holder must be allowed to pre-download paid audio');
  assert.equal(billing.needsActivationForAudio('mona'), false, 'free audio must not require pass activation');
  assert.equal(billing.needsActivationForAudio('lacemaker'), true, 'paid audio with unused pass must require activation confirmation');
  const freePlayRes = await billing.ensurePassActivatedForAudio('mona');
  assert.equal(freePlayRes.ok, true);
  assert.equal(freePlayRes.activatedNow, false, 'playing free audio must not activate the pass');
  assert.equal(billing.getMyPassSummary().status, PASS_STATUS.UNUSED);
  // 初めて有料音声を再生した瞬間に active へ遷移し、24時間のカウントダウン開始
  fakeNow += 5 * 24 * 3600 * 1000; // 購入から5日後
  const paidPlayRes = await billing.ensurePassActivatedForAudio('lacemaker');
  assert.equal(paidPlayRes.ok, true);
  assert.equal(paidPlayRes.activatedNow, true, 'first paid audio play must activate the pass');
  assert.equal(billing.getMyPassSummary().status, PASS_STATUS.ACTIVE);
  assert.equal(billing.needsActivationForAudio('lacemaker'), false, 'already active pass must not ask for activation again');
  assert.ok(billing.getMyPassSummary().expiresAt, 'active pass must have expiresAt');
  // 有効化から25時間後に自動的に expired へ遷移すること
  fakeNow += 25 * 3600 * 1000;
  assert.equal(billing.isPaidUser(), false, 'expired 24-hour pass must automatically revert to locked state');
  assert.equal(billing.getMyPassSummary().status, PASS_STATUS.EXPIRED);

  // 未使用のまま90日経過すると自動的に expired へ遷移すること
  billing.resetToFree();
  await billing.purchasePass({mode: 'uat', planId: 'annual'});
  assert.equal(billing.getMyPassSummary().status, PASS_STATUS.UNUSED);
  fakeNow += 91 * 24 * 3600 * 1000;
  assert.equal(billing.isPaidUser(), false, 'unused pass older than 90 days must expire automatically');
  assert.equal(billing.getMyPassSummary().status, PASS_STATUS.EXPIRED);
  const expiredActivate = await billing.activatePass({reason: 'manual'});
  assert.equal(expiredActivate.ok, false);
  assert.equal(expiredActivate.status, PASS_STATUS.EXPIRED);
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
  // 無料版の制限契約（音声は固定3作品のみ・コースは45分のみ・テーマ別/編集/マイプランは有料）
  billingDev.setFreePlanWorkIdsProvider(() => ['lacemaker', 'liberty', 'scribe', 'dying', 'coronation']);
  assert.equal(billingDev.canPlayAudio('mona'), true, 'free plan must allow Mona Lisa audio');
  assert.equal(billingDev.canPlayAudio('venus'), true, 'free plan must allow Venus de Milo audio');
  assert.equal(billingDev.canPlayAudio('victory'), true, 'free plan must allow Winged Victory audio');
  assert.equal(billingDev.canPlayAudio('lacemaker'), false, 'free plan must lock non-fixed artworks even if placed in plan');
  assert.equal(billingDev.canDownloadAudio('lacemaker'), false, 'free plan must lock downloading non-fixed artworks');
  assert.equal(billingDev.canUseDuration(45), true, 'free plan must allow 45-min course');
  assert.equal(billingDev.canUseDuration(90), false, 'free plan must lock 90-min course');
  assert.equal(billingDev.canUseDuration(180), false, 'free plan must lock 180-min course');
  assert.equal(billingDev.canUseThemeCourse(), false, 'free plan must lock themed courses');
  assert.equal(billingDev.canCustomizePlan(), false, 'free plan must lock route customization');
  assert.equal(billingDev.canCreateCustomPlan(), false, 'free plan must lock creating My Plan');

  // 比較表の5項目（無料版はマップ○、45分のみ△、マイプラン×、音声3作品△、事前保存3作品△）を検証
  const freeMarks = [...pwDev.matchAll(/<td class="col-free"><span class="compare-mark[^"]*">([^<]+)<\/span>/g)].map(m => m[1]);
  assert.deepEqual(freeMarks, ['○', '△', '×', '△', '△'], 'comparison table must reflect 45-min free course (△), locked My Plan (×), and 3-work audio limit (△)');
  assert.doesNotMatch(pwDev, /全200作品の音声ガイドと自由なルートを解放/, 'paywall hero heading must be removed');
  assert.match(pwDev, />館内マップ<\/th>/);
  assert.match(pwDev, />ルート作成・時間調整<\/th>/);
  assert.match(pwDev, />ルート保存・マイプラン<\/th>/);
  assert.match(pwDev, />音声ガイド再生<\/th>/);
  assert.match(pwDev, />事前ダウンロード<\/th>/);
  assert.match(pwDev, /24時間パス/);
  assert.match(pwDev, /72時間パス/);
  assert.match(pwDev, /年間パス/);
  // プラン選択カード内の重複表記は出さず、購入確認エリアの注意ボックス（＋「？」具体例）に1箇所まとめて明記すること
  assert.doesNotMatch(pwDev, /class="paywall-plan-deadline"/, 'plan cards must not repeat the 90-day activation deadline');
  const deadlineMentions = pwDev.match(/購入から90日以内に利用を開始してください/g) || [];
  assert.equal(deadlineMentions.length, 1, '90-day activation deadline must appear once in the consolidated purchase notice area');
  assert.match(modalDev, /購入から90日以内に利用を開始してください/, 'paywall modal must display 90-day activation deadline');
  assert.ok(pwDev.indexOf('data-continue-free') < pwDev.indexOf('data-restore-purchase'), 'restore button must appear below the free plan button');
  assert.match(pwDev, /data-select-billing-plan="day1"/);
  assert.match(pwDev, /data-select-billing-plan="day3"/);
  assert.match(pwDev, /data-select-billing-plan="annual"/);
  assert.match(pwDev, /data-uat-purchase/);
  assert.match(pwDev, /data-uat-quick-plan="annual"/);
  assert.match(modalDev, /data-uat-purchase-modal/);
  assert.match(barDev, /data-uat-reset/);

  // マイパス画面（settings-tab.js）：未開始パスの有効化期限（残り日数＋日付）と有効化ボタンを表示
  const unusedPassStorage = createMemoryStorage();
  const fixedNow = Date.parse('2026-12-06T00:00:00Z');
  const myPassBilling = createBillingService({storage: unusedPassStorage, env: {}, now: () => fixedNow});
  await myPassBilling.purchasePass({mode: 'uat', planId: 'day3'});
  const settingsHtml = settingsTabView({
    state: {
      lang: 'ja',
      themeMode: 'system',
      largeText: false,
      playbackRate: 1.0,
      autoPlayNext: false,
      preferElevator: false,
      offline: false,
      downloaded: new Set(),
      bulkDownload: {active: false, done: 0, total: 0},
      auth: {configured: true, user: null, status: 'idle', emailDraft: '', pending: false, message: '', error: ''},
      isPaidUser: true
    },
    sources: {checkedAt: '2026-12-06', officialMap: '#', availability: '#'},
    imageCredits: [],
    currentPlan: () => ({label: '90分コース', ids: ['mona']}),
    planWorks: () => [],
    preferredLengthFor: () => 60,
    billing: myPassBilling
  }, false);
  assert.match(settingsHtml, /マイパス/, 'settings must include My Pass section');
  assert.match(settingsHtml, /data-mypass-status="unused"/, 'My Pass must display unused pass card');
  assert.match(settingsHtml, /data-mypass-activation-deadline[^>]*>有効化期限：2027\/03\/06（あと90日）/, 'My Pass must show activation deadline date and remaining days');
  assert.match(settingsHtml, /data-activate-pass=/, 'My Pass must show manual Activate Pass button');

  // 手動有効化（「パスを有効化する」ボタン相当）で active に遷移すること
  const manualAct = await myPassBilling.activatePass({reason: 'manual'});
  assert.equal(manualAct.ok, true);
  assert.equal(myPassBilling.getMyPassSummary().status, PASS_STATUS.ACTIVE);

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

// 7. Supabase バックエンド共通パス管理（unused / active / expired）RPC 連携＆スキーマ契約
{
  const rpcCalls = [];
  const backend = createPassBackendClient({
    url: 'https://demo.supabase.co',
    anonKey: 'sb_publishable_demo',
    getAccessToken: () => 'jwt-token',
    fetchImpl: async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : {};
      rpcCalls.push({url: String(url), body});
      if (String(url).endsWith('/rpc/register_user_pass')) {
        return {
          ok: true,
          json: async () => ({
            id: '11111111-1111-4111-8111-111111111111',
            plan_id: body.p_plan_id,
            status: 'unused',
            platform: body.p_platform,
            provider: body.p_provider,
            purchased_at: '2026-12-06T00:00:00Z',
            activation_deadline: '2027-03-06T00:00:00Z',
            activated_at: null,
            expires_at: null
          })
        };
      }
      if (String(url).endsWith('/rpc/activate_user_pass')) {
        return {
          ok: true,
          json: async () => ({
            id: body.p_pass_id,
            plan_id: 'day3',
            status: 'active',
            platform: 'ios',
            provider: 'revenuecat-ios',
            purchased_at: '2026-12-06T00:00:00Z',
            activation_deadline: '2027-03-06T00:00:00Z',
            activated_at: '2026-12-10T09:00:00Z',
            expires_at: '2026-12-13T09:00:00Z'
          })
        };
      }
      if (String(url).endsWith('/rpc/sync_user_passes')) {
        return {
          ok: true,
          json: async () => ([{
            id: '11111111-1111-4111-8111-111111111111',
            plan_id: 'day3',
            status: 'active',
            platform: 'ios',
            provider: 'revenuecat-ios',
            purchased_at: '2026-12-06T00:00:00Z',
            activation_deadline: '2027-03-06T00:00:00Z',
            activated_at: '2026-12-10T09:00:00Z',
            expires_at: '2026-12-13T09:00:00Z'
          }])
        };
      }
      return {ok: false, status: 404};
    }
  });

  const reg = await backend.registerPass({planId: 'day3', platform: 'ios', provider: 'revenuecat-ios'});
  assert.equal(reg.ok, true);
  assert.equal(reg.pass.status, 'unused');
  const act = await backend.activatePass(reg.pass.id);
  assert.equal(act.ok, true);
  assert.equal(act.pass.status, 'active');
  const synced = await backend.syncPasses();
  assert.equal(synced.ok, true);
  assert.equal(synced.passes.length, 1);
  assert.equal(synced.passes[0].status, 'active');
  assert.equal(rpcCalls.length, 3);

  const schemaSql = await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  assert.match(schemaSql, /create table if not exists public\.user_passes/i);
  assert.match(schemaSql, /check \(status in \('unused', 'active', 'expired'\)\)/i);
  assert.match(schemaSql, /create or replace function public\.register_user_pass/i);
  assert.match(schemaSql, /create or replace function public\.activate_user_pass/i);
  assert.match(schemaSql, /create or replace function public\.sync_user_passes/i);
}

// 9. 開発者コードによる無料解放
{
  const storage = createMemoryStorage();
  const billing = createBillingService({
    storage,
    platform: 'web',
    config: {enableDebugBilling: false, developerUnlockCode: 'SECRET-DEV-777'}
  });
  assert.equal(billing.isDeveloperCodeEnabled(), true);
  assert.equal(billing.isPaidUser(), false);

  const wrong = billing.redeemDeveloperCode('WRONG-CODE', {planId: 'day3'});
  assert.equal(wrong.ok, false);
  assert.equal(wrong.reason, 'invalid_code');
  assert.equal(billing.isPaidUser(), false);

  const ok = billing.redeemDeveloperCode(' secret-dev-777 ', {planId: 'annual'});
  assert.equal(ok.ok, true);
  assert.equal(ok.provider, 'dev_code');
  assert.equal(ok.status, PASS_STATUS.ACTIVE);
  assert.equal(ok.planId, 'annual');
  assert.equal(billing.isPaidUser(), true);
  assert.equal(billing.canPlayAudio('lacemaker'), true);
  assert.equal(billing.needsActivationForAudio('lacemaker'), false);

  const disabledBilling = createBillingService({
    storage: createMemoryStorage(),
    platform: 'web',
    config: {developerUnlockCode: ''}
  });
  assert.equal(disabledBilling.isDeveloperCodeEnabled(), false);
  assert.equal(disabledBilling.redeemDeveloperCode('SECRET-DEV-777').reason, 'disabled');
}

console.log('3-tier consumable activation-based billing + My Pass + backend sync + 1-device enforcement: passed');
