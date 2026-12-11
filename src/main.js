import {APP_NAME} from './app-config.js';
import {applyReadableTypography, watchTypography} from './app/typography.js';
import {detectBrowserLang, ensureWorkLocale, getLangMeta, normalizeLang, setLang, t} from './i18n.js';
import {indexNavigationGraph, navigationStateFromRoute} from './navigation.js';
import {timeCourseBounds} from './my-plan.js';
import {BILLING_STORAGE_KEY, FREE_COUNT_BOUNDS, FREE_DEFAULT_MINUTES, createBillingService} from './app/billing.js';
import {createPassBackendClient} from './app/pass-backend.js';
import {createAppStore, readPersistedState, SESSION_PROGRESS_KEY, STORAGE_KEY} from './app/state.js';
import {bottomTabsMarkup, createNoticeController, esc, noticeMarkup, wireNoticeToast} from './app/ui-helpers.js';
import {createAudioController} from './app/audio-controller.js';
import {createAudioAnalyticsClient} from './app/audio-analytics.js';
import {createPlanActions} from './app/plan-actions.js';
import {AUTH_STORAGE_KEY, createAuthSyncController} from './app/cloud-sync.js';
import {parseSharedPlanInput, readPendingSharedPlan, savePendingSharedPlan} from './app/plan-share.js';
import {authGateView, wireAuthGate} from './views/auth-gate.js';
import {courseSelectView, languageSelectView, wireCourseSelect} from './views/course-select.js';
import {
  activationExamplePopupMarkup,
  devCodePopupMarkup,
  passActivateConfirmPopupMarkup,
  paywallModalMarkup,
  paywallView,
  planLabelFor,
  uatBarMarkup,
  wireActivationExamplePopup,
  wireDevCodePopup,
  wirePassActivateConfirmPopup,
  wirePaywallModal,
  wirePaywallView,
  wireUatBar
} from './views/paywall.js';
import {mapTabView, wireMapTab} from './views/map-tab.js';
import {bulkSaveSheetMarkup, planTabView, wireBulkSaveSheet, wirePlanTab} from './views/plan-tab.js';
import {audioTabView, catalogAddSheetMarkup, visibleAudioWorks, wireAudioTab, wireCatalogAddSheet} from './views/audio-tab.js';
import {settingsTabView, wireSettingsTab} from './views/settings-tab.js';
import {closeWorkDetail, openWorkDetail, workDetailSheetMarkup, wireWorkDetailSheet} from './views/work-detail-sheet.js';
import {audioSettingsModalMarkup, miniPlayerMarkup, wireAudioSettingsModal, wireMiniPlayer} from './views/mini-player.js';
import {incomingSharedPopupMarkup, sharePlanModalMarkup, sharedPlanBannerMarkup, stopQrScanner, wireSharedPlanUI} from './views/plan-share-modal.js';
import {
  cleanupOnboardingPositioning,
  createOnboardingDemoContext,
  ensureOnboardingDemoState,
  finishOnboardingTour,
  firstStopPopupMarkup,
  onboardingDemoBannerMarkup,
  onboardingTourMarkup,
  wireFirstStopPopup,
  wireOnboardingDemoShell,
  wireOnboardingTour
} from './views/onboarding-tour.js';
import {planCompletePopupMarkup, wirePlanCompletePopup} from './views/plan-complete-popup.js';

const isLocalHost = typeof location !== 'undefined'
  && ['localhost', '127.0.0.1', '::1', ''].includes(location.hostname);

async function clearShellCachesAndSW() {
  if (typeof caches !== 'undefined') {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(key => key.startsWith('louvre-shell-') || key.startsWith('louvre-images-'))
          .map(key => caches.delete(key))
      );
    } catch { /* ignore */ }
  }
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(reg => reg.unregister()));
    } catch { /* ignore */ }
  }
}

async function forceRefreshApp({resetState = false, onOffline = null} = {}) {
  if (!resetState && typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (typeof onOffline === 'function') onOffline();
    return false;
  }
  if (resetState) {
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    try { localStorage.removeItem(BILLING_STORAGE_KEY); } catch { /* ignore */ }
    try { sessionStorage.removeItem(SESSION_PROGRESS_KEY); } catch { /* ignore */ }
    savePendingSharedPlan(null);
  }
  await clearShellCachesAndSW();
  if (typeof location !== 'undefined') {
    const nextUrl = new URL(location.href);
    nextUrl.searchParams.delete('reset');
    nextUrl.searchParams.delete('clear');
    nextUrl.searchParams.set('_r', String(Date.now()));
    location.replace(nextUrl.toString());
  }
  return true;
}

if (typeof location !== 'undefined' && location.search) {
  const bootParams = new URLSearchParams(location.search);
  if (bootParams.has('reset') || bootParams.has('clear')) {
    const preLang = readPersistedState()?.lang ? normalizeLang(readPersistedState().lang) : detectBrowserLang();
    const ok = isLocalHost || (typeof window !== 'undefined' && window.confirm(t('settings.fullResetConfirm', null, preLang)));
    if (ok) {
      await forceRefreshApp({resetState: true});
      await new Promise(() => {});
    } else {
      try {
        const cleanUrl = new URL(location.href);
        cleanUrl.searchParams.delete('reset');
        cleanUrl.searchParams.delete('clear');
        history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
      } catch { /* ignore */ }
    }
  }
  if (bootParams.has('_r')) {
    try {
      const cleanUrl = new URL(location.href);
      cleanUrl.searchParams.delete('_r');
      history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
    } catch { /* ignore */ }
  }
}

const bootStarted = performance.now();
const persistedBoot = readPersistedState();
const bootLang = setLang(persistedBoot?.lang ? normalizeLang(persistedBoot.lang) : detectBrowserLang());
const skipSplashImmediate = typeof window !== 'undefined'
  && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function resolveTheme(mode) {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(mode) {
  const normalized = ['light', 'dark', 'system'].includes(mode) ? mode : 'light';
  const resolved = resolveTheme(normalized);
  if (typeof document !== 'undefined') {
    if (normalized === 'system') {
      document.documentElement.removeAttribute('data-theme');
      document.documentElement.style.colorScheme = 'light dark';
    } else {
      document.documentElement.dataset.theme = resolved;
      document.documentElement.style.colorScheme = resolved;
    }
    const themeMetas = document.querySelectorAll('meta[name="theme-color"]');
    themeMetas.forEach(meta => {
      if (normalized === 'system') {
        const media = meta.getAttribute('media') || '';
        meta.setAttribute('content', media.includes('dark') ? '#0f1214' : '#174943');
      } else {
        meta.setAttribute('content', resolved === 'dark' ? '#0f1214' : '#174943');
      }
    });
  }
  return resolved;
}

applyTheme(persistedBoot?.themeMode || 'light');

document.title = APP_NAME;
const app = document.querySelector('#app');
watchTypography(app);
const appBase = new URL('../', import.meta.url);
const iconUrl = new URL('icons/icon-192.png', appBase).href;
const monaUrl = new URL('images/mona.jpg', appBase).href;

// Keep tap feedback visible even when an action immediately redraws its button.
document.addEventListener('pointerdown', event => {
  if (event.button !== 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  if (!button || button.disabled || !app.contains(button)) return;
  const ripple = document.createElement('span');
  ripple.className = 'tap-feedback';
  ripple.setAttribute('aria-hidden', 'true');
  ripple.style.left = `${event.clientX}px`;
  ripple.style.top = `${event.clientY}px`;
  document.body.append(ripple);
  ripple.addEventListener('animationend', () => ripple.remove(), {once: true});
}, {passive: true});

let splashReady = false;
let splashStartRequested = false;
let splashSkipped = false;
let finishSplashImpl = null;

function requestSplashFinish() {
  if (splashSkipped) return;
  splashStartRequested = true;
  if (splashReady && finishSplashImpl) {
    void finishSplashImpl();
    return;
  }
}

if (!skipSplashImmediate) {
  app.innerHTML = `<div class="splash" data-skip-splash role="button" tabindex="0" aria-label="${esc(t('app.skipSplashAria', null, bootLang))}"><div class="gallery-arches" aria-hidden="true"></div><div class="splash-stage"><figure class="splash-mona-frame"><div class="splash-mona-mat"><img class="splash-mona-img" src="${monaUrl}" alt="Mona Lisa"></div></figure><h1>${APP_NAME}</h1><span class="splash-hint">${esc(t('app.splashHint', null, bootLang))}</span></div></div>`;

  const skipEl = document.querySelector('[data-skip-splash]');
  skipEl?.addEventListener('click', requestSplashFinish);
  skipEl?.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); requestSplashFinish(); }
  });
} else {
  app.innerHTML = `<div class="boot-loading"><p>${esc(t('app.loading', null, bootLang))}</p></div>`;
}

applyReadableTypography(app);

const [[works, routes, sources, navigationGraph, artworkImages, imageCredits], r2Manifest] = await Promise.all([
  Promise.all([
    'works.json',
    'routes.json',
    'provenance.json',
    'navigation-graph.json',
    'artwork-images.json',
    'image-credits.json'
  ].map(async name => {
    const response = await fetch(new URL(name, import.meta.url));
    if (!response.ok) throw new Error(`Failed to load ${name}`);
    return response.json();
  })),
  fetch(new URL('r2-audio-manifest.json', import.meta.url))
    .then(res => (res.ok ? res.json() : null))
    .catch(() => null),
  ensureWorkLocale(bootLang, appBase)
]).catch(error => {
  app.innerHTML = `<main class="error-screen"><h1>${esc(t('app.errorTitle', null, bootLang))}</h1><p>${esc(t('app.errorBody', null, bootLang))}</p><button class="primary" onclick="location.reload()">${esc(t('app.reload', null, bootLang))}</button></main>`;
  throw error;
});

const byId = Object.fromEntries(works.map(work => [work.id, work]));
const worksByFloorRoom = new Map();
for (const work of works) {
  if (work.locationPrecision === 'room' && work.room != null && work.floor != null) {
    const key = `${work.floor}:${work.room}`;
    if (!worksByFloorRoom.has(key)) worksByFloorRoom.set(key, []);
    worksByFloorRoom.get(key).push(work);
  }
}

const navigationIndex = indexNavigationGraph(navigationGraph);
let storeReady = false;
const readAuthAccessToken = () => {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.access_token === 'string' && parsed.access_token ? parsed.access_token : null;
  } catch {
    return null;
  }
};
const passBackend = createPassBackendClient({getAccessToken: readAuthAccessToken});
const billing = createBillingService({
  passBackend,
  onChange: status => {
    if (!storeReady) return;
    const nextPaid = Boolean(status?.isPaidUser);
    if (store.state.isPaidUser !== nextPaid) {
      store.state.isPaidUser = nextPaid;
      store.persistState();
    }
    render({skipTransition: true});
  }
});

const store = createAppStore({
  works,
  routes,
  byId,
  worksByFloorRoom,
  navigationIndex,
  persistedBoot,
  skipSplashImmediate,
  appBase,
  r2Manifest,
  isPaidUser: billing.isPaidUser()
});
storeReady = true;

// 無料版の音声ガイドは固定3作品（モナ・リザ、サモトラケのニケ、ミロのヴィーナス）のみ解放する

const notices = createNoticeController(store.state);
let pendingPaywallAction = null;
let pendingPassActivateResolver = null;

function openActivationExample() {
  store.state.activationExampleOpen = true;
  render({skipTransition: true, overlayOnly: store.state.appPhase === 'main'});
}

function closeActivationExample() {
  if (!store.state.activationExampleOpen) return;
  store.state.activationExampleOpen = false;
  render({skipTransition: true, overlayOnly: store.state.appPhase === 'main'});
}

function openDevCodeModal({fromPhase = null, fromModal = false} = {}) {
  store.state.devCodeModal = {open: true, value: '', error: '', fromPhase, fromModal};
  render({skipTransition: true, overlayOnly: store.state.appPhase === 'main'});
}

function closeDevCodeModal() {
  if (!store.state.devCodeModal?.open) return;
  store.state.devCodeModal = null;
  render({skipTransition: true, overlayOnly: store.state.appPhase === 'main'});
}

function submitDeveloperCode({code = '', planId = null, fromPhase = null, fromModal = false} = {}) {
  const targetPlan = planId || store.state.selectedBillingPlanId;
  const result = billing.redeemDeveloperCode(code, {planId: targetPlan});
  if (!result?.ok) {
    store.state.devCodeModal = {
      ...(store.state.devCodeModal || {open: true, fromPhase, fromModal}),
      open: true,
      value: String(code || ''),
      error: 'paywall.devCodeInvalidError'
    };
    render({skipTransition: true, overlayOnly: store.state.appPhase === 'main'});
    return false;
  }
  store.state.devCodeModal = null;
  store.state.isPaidUser = true;
  store.state.hasSeenPaywall = true;
  store.state.activationExampleOpen = false;
  store.state.paywallModal = {open: false, reason: 'general', workId: null};
  const nextAction = pendingPaywallAction;
  pendingPaywallAction = null;
  store.persistState();
  const planName = planLabelFor(result.planId, (k, p) => t(k, p, store.state.lang));
  notices.setNotice(t('paywall.devCodeUnlockedNotice', {plan: planName}, store.state.lang), false, 4200);
  if (fromPhase === 'paywall') {
    store.state.courseEntry = 'language';
    store.state.appPhase = resolvePostPaywallPhase();
    render();
    window.scrollTo({top: 0});
    return true;
  }
  render();
  if (typeof nextAction === 'function') {
    nextAction();
  }
  return true;
}

function confirmPassActivation({workId = null, planId = null} = {}) {
  if (pendingPassActivateResolver) {
    const prev = pendingPassActivateResolver;
    pendingPassActivateResolver = null;
    prev(false);
  }
  return new Promise(resolve => {
    pendingPassActivateResolver = resolve;
    store.state.passActivateConfirm = {open: true, workId, planId};
    render({overlayOnly: store.state.appPhase === 'main'});
  });
}

function resolvePassActivateConfirm(confirmed = false) {
  const resolver = pendingPassActivateResolver;
  pendingPassActivateResolver = null;
  if (store.state.passActivateConfirm?.open) {
    store.state.passActivateConfirm = null;
    render({skipTransition: true, overlayOnly: store.state.appPhase === 'main'});
  }
  if (typeof resolver === 'function') {
    resolver(Boolean(confirmed));
  }
}

function openPaywallModal({reason = 'general', workId = null, onUnlocked = null} = {}) {
  pendingPaywallAction = typeof onUnlocked === 'function' ? onUnlocked : null;
  store.state.paywallModal = {open: true, reason, workId};
  render({overlayOnly: store.state.appPhase === 'main'});
}

function closePaywallModal({skipTransition = false} = {}) {
  if (!store.state.paywallModal?.open) return;
  pendingPaywallAction = null;
  store.state.activationExampleOpen = false;
  store.state.devCodeModal = null;
  store.state.paywallModal = {open: false, reason: 'general', workId: null};
  render({skipTransition, overlayOnly: store.state.appPhase === 'main'});
}

function selectBillingPlan(planId, {overlayOnly = false} = {}) {
  if (!['day1', 'day3', 'annual'].includes(planId)) return;
  if (store.state.selectedBillingPlanId === planId) return;
  store.state.selectedBillingPlanId = planId;
  render({skipTransition: true, overlayOnly: overlayOnly && store.state.appPhase === 'main'});
}

function finalizePaidUnlock({fromPhase = null, noticeKey = 'paywall.unlockedNotice'} = {}) {
  store.state.isPaidUser = true;
  store.state.hasSeenPaywall = true;
  store.state.paywallModal = {open: false, reason: 'general', workId: null};
  const nextAction = pendingPaywallAction;
  pendingPaywallAction = null;
  store.persistState();
  notices.setNotice(t(noticeKey, null, store.state.lang), false, 4200);
  if (fromPhase === 'paywall') {
    store.state.courseEntry = 'language';
    store.state.appPhase = resolvePostPaywallPhase();
    render();
    window.scrollTo({top: 0});
    return true;
  }
  render();
  if (typeof nextAction === 'function') {
    nextAction();
  }
  return true;
}

async function completeStorePurchase({fromPhase = null, planId = null} = {}) {
  const user = store.state.auth?.user || null;
  const resolvedPlanId = planId || store.state.selectedBillingPlanId || 'day3';
  const result = await billing.purchasePass({
    mode: 'store',
    planId: resolvedPlanId,
    appUserId: user?.id || null,
    customerEmail: user?.email || null
  });
  if (result?.ok) {
    return finalizePaidUnlock({fromPhase, noticeKey: 'paywall.storeUnlockedNotice'});
  }
  if (result?.cancelled) {
    notices.setNotice(t('paywall.purchaseCancelledNotice', null, store.state.lang), false, 3200);
    render({skipTransition: true, overlayOnly: store.state.appPhase === 'main'});
    return false;
  }
  if (result?.notConfigured) {
    notices.setNotice(t('paywall.storeNotConfiguredNotice', null, store.state.lang), true, 5200);
    render({skipTransition: true, overlayOnly: store.state.appPhase === 'main'});
    return false;
  }
  notices.setNotice(t('paywall.purchaseFailedNotice', null, store.state.lang), true, 4600);
  render({skipTransition: true, overlayOnly: store.state.appPhase === 'main'});
  return false;
}

async function restoreStorePurchases({fromPhase = null} = {}) {
  const user = store.state.auth?.user || null;
  const result = await billing.restorePurchases({appUserId: user?.id || null});
  if (result?.ok && result?.restored) {
    return finalizePaidUnlock({fromPhase, noticeKey: 'paywall.restoreSuccessNotice'});
  }
  if (result?.notConfigured) {
    notices.setNotice(t('paywall.storeNotConfiguredNotice', null, store.state.lang), true, 5200);
    render({skipTransition: true, overlayOnly: store.state.appPhase === 'main'});
    return false;
  }
  const key = result?.reason === 'no_entitlement'
    ? 'paywall.restoreEmptyNotice'
    : 'paywall.restoreFailedNotice';
  notices.setNotice(t(key, null, store.state.lang), key === 'paywall.restoreFailedNotice', 4200);
  render({skipTransition: true, overlayOnly: store.state.appPhase === 'main'});
  return false;
}

async function completeUatPurchase({fromPhase = null, planId = null} = {}) {
  const resolvedPlanId = planId || store.state.selectedBillingPlanId || 'day3';
  store.state.selectedBillingPlanId = resolvedPlanId;
  const result = await billing.purchasePass({mode: 'uat', planId: resolvedPlanId});
  if (!result?.ok) return false;
  return finalizePaidUnlock({fromPhase, noticeKey: 'paywall.unlockedNotice'});
}

async function activateMyPass(passId = null) {
  const res = await billing.activatePass({passId, reason: 'manual'});
  if (res?.ok) {
    notices.setNotice(t('paywall.passActivatedNotice', null, store.state.lang), false, 4200);
    render({skipTransition: true});
    return true;
  }
  const msgKey = res?.reason === 'activation_expired'
    ? 'paywall.passActivationExpiredNotice'
    : 'paywall.passActivateFailedNotice';
  notices.setNotice(t(msgKey, null, store.state.lang), true, 4200);
  render({skipTransition: true});
  return false;
}

function revertToLockedFreeState({resetSeenPaywall = false} = {}) {
  pendingPaywallAction = null;
  billing.resetToFree();
  const {state} = store;
  state.isPaidUser = false;
  if (resetSeenPaywall) state.hasSeenPaywall = false;
  state.paywallModal = {open: false, reason: 'general', workId: null};
  state.activationExampleOpen = false;
  if (pendingPassActivateResolver) {
    const prev = pendingPassActivateResolver;
    pendingPassActivateResolver = null;
    state.passActivateConfirm = null;
    prev(false);
  }

  // 無料版では45分コースのみ許可するため、有料コース・マイプラン選択中だった場合は45分コースへ戻す
  const activeRoute = routes.find(r => r.id === state.routeId);
  if (state.planMode === 'myplan' || !activeRoute || activeRoute.kind === 'theme' || !billing.canUseDuration(state.minutes)) {
    const freeRoute = routes.find(r => r.kind === 'duration' && Number(r.minutes) === FREE_DEFAULT_MINUTES) || routes[0];
    state.planMode = 'preset';
    if (freeRoute) state.routeId = freeRoute.id;
    state.minutes = FREE_DEFAULT_MINUTES;
    state.draftMinutes = FREE_DEFAULT_MINUTES;
    state.draftCount = FREE_COUNT_BOUNDS.recommended;
    state.routeCounts = {...state.routeCounts, [FREE_DEFAULT_MINUTES]: FREE_COUNT_BOUNDS.recommended};
  }

  // 無料対象外の有料音声を再生中だった場合は安全に停止する
  const activeAudioId = state.player?.workId || state.playing;
  if (activeAudioId && !billing.canPlayAudio(activeAudioId)) {
    ctx.audio?.closeMiniPlayer?.();
  }

  store.persistState({skipSync: true});
}

function resetUatBilling() {
  revertToLockedFreeState({resetSeenPaywall: true});
  notices.setNotice(t('uat.resetNotice', null, store.state.lang), false, 3600);
  render();
}

function handleDeviceSessionEvicted() {
  ctx.audio?.closeMiniPlayer?.();
  revertToLockedFreeState({resetSeenPaywall: false});
}

const ctx = {
  app,
  appBase,
  iconUrl,
  monaUrl,
  works,
  routes,
  sources,
  navigationGraph,
  artworkImages,
  imageCredits,
  byId,
  worksByFloorRoom,
  navigationIndex,
  billing,
  openPaywallModal,
  closePaywallModal,
  openActivationExample,
  closeActivationExample,
  openDevCodeModal,
  closeDevCodeModal,
  submitDeveloperCode,
  confirmPassActivation,
  resolvePassActivateConfirm,
  selectBillingPlan,
  completeStorePurchase,
  restoreStorePurchases,
  completeUatPurchase,
  activateMyPass,
  resetUatBilling,
  handleDeviceSessionEvicted,
  resolvePostPaywallPhase,
  ...store,
  ...notices,
  t: (key, params) => t(key, params, store.state.lang),
  visibleAudioWorks: () => visibleAudioWorks(ctx),
  openWorkDetail: (workId, roomWorkIds) => openWorkDetail(ctx, workId, roomWorkIds),
  closeWorkDetail: () => closeWorkDetail(ctx),
  applyTheme,
  forceRefreshApp: opts => forceRefreshApp({
    ...opts,
    onOffline: () => {
      ctx.setNotice(t('notice.offlineRefreshBlocked', null, ctx.state.lang), false, 3600);
      render();
    }
  }),
  render
};

ctx.analytics = createAudioAnalyticsClient();
ctx.audio = createAudioController(ctx);
ctx.planActions = createPlanActions(ctx);
ctx.cloudSync = createAuthSyncController(ctx);

// 起動時にバックグラウンドで RevenueCat（iOS / Android / Web）の3プラン現地通貨価格と既存購入状態を同期する
billing.initialize({appUserId: store.state.auth?.user?.id || null}).then(initResult => {
  if (initResult?.ok) {
    store.state.isPaidUser = billing.isPaidUser();
    render({skipTransition: true});
  }
}).catch(() => {});

// 1アカウント1端末ルール：フォアグラウンド復帰時にサーバー側のアクティブ端末IDを照合する
const verifyDeviceOnForeground = () => {
  void billing.syncBackendPasses();
  if (!store.state.auth?.user) return;
  ctx.cloudSync?.verifyActiveDevice?.({trigger: 'foreground'}).catch(() => {});
};
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') verifyDeviceOnForeground();
  });
}
if (typeof window !== 'undefined') {
  window.addEventListener('focus', verifyDeviceOnForeground);
  const capAppPlugin = window.Capacitor?.Plugins?.App;
  if (typeof capAppPlugin?.addListener === 'function') {
    capAppPlugin.addListener('appStateChange', ({isActive}) => {
      if (isActive) verifyDeviceOnForeground();
    });
  }
}
applyTheme(ctx.state.themeMode);
window.matchMedia?.('(prefers-color-scheme: dark)')?.addEventListener?.('change', () => {
  if (ctx.state.themeMode === 'system') applyTheme('system');
});

async function switchAppLanguage(next) {
  if (!next || next === ctx.state.lang) return;
  const applied = ctx.setAppLang(next);
  ctx.audio.handleLanguageChange();
  const meta = getLangMeta(applied);
  ctx.setNotice(t('app.languageSwitched', {label: meta.label}, applied), false, 2800);
  render();
  const [localeLoaded] = await Promise.all([
    ensureWorkLocale(applied, appBase),
    ctx.audio.loadDownloads()
  ]);
  if (localeLoaded || ctx.state.lang === applied) render();
}

// Detect friend's shared plan link (?sp=...) without overwriting the user's own plan.
// Persist in sessionStorage so OAuth / Magic Link redirects preserve it across reloads.
let hadInvalidSharedParam = false;
if (typeof location !== 'undefined' && location.search) {
  const searchParams = new URLSearchParams(location.search);
  const hadSp = searchParams.has('sp');
  const incoming = hadSp ? parseSharedPlanInput(location.search, byId) : null;
  if (incoming) {
    store.state.incomingSharedPlan = incoming;
    savePendingSharedPlan(incoming);
  } else if (hadSp) {
    hadInvalidSharedParam = true;
  }
  if (hadSp) {
    try {
      const cleanUrl = new URL(location.href);
      cleanUrl.searchParams.delete('sp');
      cleanUrl.searchParams.delete('sn');
      history.replaceState?.(null, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
    } catch { /* ignore */ }
  }
}
if (!store.state.incomingSharedPlan) {
  const pending = readPendingSharedPlan(byId);
  if (pending) store.state.incomingSharedPlan = pending;
}
if (hadInvalidSharedParam) {
  ctx.setNotice(t('share.importInvalidError', null, store.state.lang), false, 4200);
}

function resolvePostPaywallPhase() {
  const {state} = ctx;
  if (state.auth.user && !state.hasCompletedAuthGate) {
    state.hasCompletedAuthGate = true;
    ctx.persistState({skipSync: true});
  }
  if (!state.hasCompletedAuthGate && !state.hasChosenCourse) {
    return 'auth_gate';
  }
  return state.hasChosenCourse ? 'main' : 'select_time';
}

function resolvePostLanguagePhase() {
  const {state} = ctx;
  if (!billing.isPaidUser() && !state.hasSeenPaywall) {
    return 'paywall';
  }
  return resolvePostPaywallPhase();
}

function resolveInitialAppPhase() {
  return ctx.state.hasChosenLang ? resolvePostLanguagePhase() : 'select_language';
}

function wireShell(root = document) {
  const {state, maxRoutableCount, planActions} = ctx;

  root.querySelector('[data-change-course]')?.addEventListener('click', () => {
    if (state.navigation?.routeComplete || state.lastCompletedRoute) {
      planActions.openCourseSelectForContinue({preferLastRoom: true});
      return;
    }
    const plan = ctx.currentPlan();
    if (!plan.isCustom && plan.kind === 'time') {
      const targetMin = billing.canUseDuration(plan.minutes || state.minutes)
        ? (plan.minutes || state.minutes)
        : FREE_DEFAULT_MINUTES;
      const baseBounds = timeCourseBounds(targetMin, maxRoutableCount);
      const bounds = billing.resolveDurationBounds(targetMin, baseBounds);
      state.draftMinutes = bounds.minutes;
      state.draftCount = Math.max(bounds.min, Math.min(bounds.max, plan.ids.length || bounds.recommended));
    }
    state.courseCreateMode = 'new';
    state.courseStartMode = 'entrance';
    state.courseStartNodeId = 'entrance:pyramid:fm2';
    state.planCompletePopup = null;
    state.detailWorkId = null;
    state.firstStopPopupWorkId = null;
    state.audioSettingsOpen = false;
    state.planEditOpen = false;
    state.planAddOpen = false;
    state.bulkSaveOpen = false;
    state.paywallModal = {open: false, reason: 'general', workId: null};
  state.activationExampleOpen = false;
  if (pendingPassActivateResolver) {
    const prev = pendingPassActivateResolver;
    pendingPassActivateResolver = null;
    state.passActivateConfirm = null;
    prev(false);
  }
    state.courseEntry = 'main';
    state.appPhase = 'select_time';
    window.scrollTo(0, 0);
    render();
  });

  root.querySelectorAll('.route-mode-subtoggle').forEach(toggle => {
    toggle.onclick = () => planActions.setPreferElevator(!state.preferElevator);
  });
  root.querySelectorAll('[data-prefer-elevator]').forEach(btn => {
    if (btn.closest('.route-mode-subtoggle')) return;
    btn.onclick = () => planActions.setPreferElevator(!state.preferElevator);
  });

  root.querySelectorAll('[data-tab]').forEach(btn => {
    btn.onclick = () => {
      const nextTab = btn.dataset.tab;
      const hadOverlay = Boolean(state.detailWorkId || state.firstStopPopupWorkId || state.planCompletePopup?.open || state.audioSettingsOpen || state.bulkSaveOpen || state.catalogAddWorkId || state.paywallModal?.open || state.shareModal?.open);
      if (state.tab === nextTab && !hadOverlay && !(nextTab === 'plan' && (state.planAddOpen || state.planEditOpen))) {
        window.scrollTo({top: 0, behavior: 'smooth'});
        return;
      }
      const shouldPickupFirstStop = nextTab === 'map'
        && Boolean(state.pendingFirstStopOnMap)
        && Boolean(state.hasSeenOnboarding)
        && !state.onboarding?.active;
      state.tab = nextTab;
      state.planAddOpen = false;
      state.planEditOpen = false;
      state.bulkSaveOpen = false;
      state.detailWorkId = null;
      state.pendingFirstStopOnMap = false;
      const firstPlanId = shouldPickupFirstStop ? (ctx.currentPlan?.()?.ids?.[0] ?? null) : null;
      state.firstStopPopupWorkId = firstPlanId && byId[firstPlanId] ? firstPlanId : null;
      state.planCompletePopup = null;
      state.catalogAddWorkId = null;
      state.audioSettingsOpen = false;
      state.paywallModal = {open: false, reason: 'general', workId: null};
  state.activationExampleOpen = false;
  if (pendingPassActivateResolver) {
    const prev = pendingPassActivateResolver;
    pendingPassActivateResolver = null;
    state.passActivateConfirm = null;
    prev(false);
  }
      pendingPaywallAction = null;
      ctx.persistState();
      window.scrollTo(0, 0);
      render();
    };
  });

  root.querySelectorAll('[data-go-audio-mapped]').forEach(btn => {
    btn.onclick = () => {
      state.tab = 'audio';
      state.audioFilter = 'mapped';
      ctx.persistState();
      window.scrollTo(0, 0);
      render();
    };
  });

  root.querySelectorAll('[data-show-map]').forEach(btn => {
    btn.onclick = event => {
      event.stopPropagation();
      const id = btn.dataset.showMap;
      ctx.clearProgressNotice();
      planActions.selectRouteWork(id, {focusFloor: true});
      state.detailWorkId = null;
      state.tab = 'map';
      ctx.persistState();
      window.scrollTo(0, 0);
      render();
    };
  });

  root.querySelectorAll('[data-toggle-viewed]').forEach(btn => {
    btn.onclick = event => {
      event.stopPropagation();
      planActions.toggleViewed(btn.dataset.toggleViewed);
    };
  });

  root.querySelectorAll('[data-toggle-myplan]').forEach(btn => {
    if (btn.closest('.audio-list')) return;
    btn.onclick = event => {
      event.stopPropagation();
      planActions.handleToggleMyPlan(btn.dataset.toggleMyplan);
    };
  });

  root.querySelectorAll('[data-open-detail]').forEach(el => {
    if (el.closest('.audio-list')) return;
    const open = () => { if (el.dataset.openDetail) openWorkDetail(ctx, el.dataset.openDetail); };
    el.onclick = open;
    el.onkeydown = event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
    };
  });

  root.querySelectorAll('[data-undo-arrival]').forEach(btn => {
    btn.onclick = planActions.undoArrival;
  });
  wireNoticeToast(ctx, root);

  root.querySelectorAll('[data-notice-action="open-myplan"], [data-open-myplan-tab]').forEach(btn => {
    btn.onclick = () => {
      state.detailWorkId = null;
      window.scrollTo(0, 0);
      planActions.chooseMyPlan({goMap: false, animate: false});
    };
  });

  root.querySelectorAll('[data-start-myplan-map]').forEach(btn => {
    btn.onclick = () => {
      state.detailWorkId = null;
      window.scrollTo(0, 0);
      planActions.chooseMyPlan({goMap: true, animate: true});
    };
  });

  root.querySelectorAll('[data-set-lang]').forEach(btn => {
    btn.onclick = () => switchAppLanguage(btn.dataset.setLang);
  });

  root.querySelectorAll('[data-bulk-download]').forEach(btn => {
    btn.onclick = () => {
      if (state.bulkDownload.active) return;
      state.bulkSaveSelectedIds = new Set();
      state.bulkSaveOpen = true;
      render({overlayOnly: true});
    };
  });
}

function wireLangButtons() {
  document.querySelectorAll('[data-set-lang]').forEach(btn => {
    btn.onclick = () => switchAppLanguage(btn.dataset.setLang);
  });
}

function wireMain(activeCtx = ctx, isDemoTour = false) {
  if (isDemoTour) {
    wireMapTab(activeCtx);
    wirePlanTab(activeCtx);
    wireOnboardingDemoShell(ctx, activeCtx);
    wireOnboardingTour(ctx);
    return;
  }
  wireShell();
  wireAudioSettingsModal(ctx);
  wireBulkSaveSheet(ctx);
  wireCatalogAddSheet(ctx);
  wirePaywallModal(ctx);
  wireActivationExamplePopup(ctx);
  wireDevCodePopup(ctx);
  wirePassActivateConfirmPopup(ctx);
  wireUatBar(ctx);
  wireMapTab(ctx);
  wirePlanTab(ctx);
  wireWorkDetailSheet(ctx);
  wireMiniPlayer(ctx);
  wireAudioTab(ctx);
  wireSettingsTab(ctx);
  wireSharedPlanUI(ctx);
  wireFirstStopPopup(ctx);
  wirePlanCompletePopup(ctx);
  wireOnboardingTour(ctx);
}

const TAB_ORDER = Object.freeze({map: 0, plan: 1, audio: 2, settings: 3});
let renderedPageMeta = null;
let renderedLayerKey = null;
let renderedHadLayer = false;

function currentPageMeta(state) {
  if (state.appPhase === 'main') {
    const tabOrder = TAB_ORDER[state.tab] ?? 0;
    const subDepth = state.tab === 'plan'
      ? (state.planAddOpen ? (state.planAddMode ? 3 : 2) : (state.planEditOpen ? 1 : 0))
      : 0;
    return {
      key: `main:${state.tab}:${subDepth}`,
      group: 'main',
      order: 4,
      tab: state.tab,
      tabOrder,
      subDepth
    };
  }
  const phaseOrder = state.appPhase === 'select_language'
    ? 0
    : state.appPhase === 'paywall'
      ? 1
      : state.appPhase === 'auth_gate'
        ? 2
        : state.appPhase === 'select_time'
          ? (state.courseEntry === 'main' ? 5 : 3)
          : 0;
  return {
    key: `phase:${state.appPhase}`,
    group: 'phase',
    order: phaseOrder,
    tab: null,
    tabOrder: -1,
    subDepth: 0
  };
}

function transitionClassFor(prevMeta, nextMeta) {
  if (!prevMeta || prevMeta.key === nextMeta.key) return null;
  if (prevMeta.group === 'main' && nextMeta.group === 'main') {
    if (prevMeta.tab === nextMeta.tab) {
      return nextMeta.subDepth >= prevMeta.subDepth ? 'guide-push-enter' : 'guide-pop-enter';
    }
    return nextMeta.tabOrder >= prevMeta.tabOrder ? 'guide-tab-forward' : 'guide-tab-back';
  }
  return nextMeta.order >= prevMeta.order ? 'guide-page-forward' : 'guide-page-back';
}

function applyTransientClass(el, className) {
  if (!el || !className) return;
  el.classList.add(className);
  el.addEventListener('animationend', () => el.classList.remove(className), {once: true});
}

function overlaysMarkup(hasMini) {
  return `
    ${workDetailSheetMarkup(ctx)}
    ${audioSettingsModalMarkup(ctx)}
    ${bulkSaveSheetMarkup(ctx)}
    ${catalogAddSheetMarkup(ctx)}
    ${paywallModalMarkup(ctx)}
    ${activationExamplePopupMarkup(ctx)}
    ${devCodePopupMarkup(ctx)}
    ${passActivateConfirmPopupMarkup(ctx)}
    ${sharePlanModalMarkup(ctx)}
    ${incomingSharedPopupMarkup(ctx)}
    ${firstStopPopupMarkup(ctx)}
    ${planCompletePopupMarkup(ctx)}
    ${onboardingTourMarkup(ctx)}
    ${noticeMarkup(ctx, hasMini)}
  `;
}

function wireOverlayHost(host) {
  wireShell(host);
  wireAudioSettingsModal(ctx, host);
  wireBulkSaveSheet(ctx, host);
  wireCatalogAddSheet(ctx, host);
  wirePaywallModal(ctx, host);
  wireActivationExamplePopup(ctx, host);
  wireDevCodePopup(ctx, host);
  wirePassActivateConfirmPopup(ctx, host);
  wireWorkDetailSheet(ctx);
  wireMiniPlayer(ctx, host);
  wireSharedPlanUI(ctx, host);
  wireFirstStopPopup(ctx, host);
  wirePlanCompletePopup(ctx, host);
  wireOnboardingTour(ctx);
}

function render({skipTransition = false, overlayOnly = false} = {}) {
  const {state} = ctx;
  if (state.appPhase === 'splash') return;
  const pageMeta = currentPageMeta(state);
  const layerKey = [state.detailWorkId, state.firstStopPopupWorkId, Boolean(state.planCompletePopup?.open), state.audioSettingsOpen, state.bulkSaveOpen, state.catalogAddWorkId, state.paywallModal?.open, Boolean(state.activationExampleOpen), Boolean(state.devCodeModal?.open), Boolean(state.passActivateConfirm?.open), state.shareModal?.open,
    Boolean(state.incomingSharedPlan)].join(':');
  const hasLayer = Boolean(state.detailWorkId || state.firstStopPopupWorkId || state.planCompletePopup?.open || state.audioSettingsOpen || state.bulkSaveOpen || state.catalogAddWorkId || state.paywallModal?.open || state.activationExampleOpen || state.devCodeModal?.open || state.passActivateConfirm?.open || state.shareModal?.open || state.incomingSharedPlan);
  const prevPageMeta = renderedPageMeta;
  const prevLayerKey = renderedLayerKey;
  const prevHadLayer = renderedHadLayer;
  const navClass = transitionClassFor(prevPageMeta, pageMeta);
  const kind = navClass
    ? (prevPageMeta?.group === 'main' && pageMeta.group === 'main' ? 'tab' : 'page')
    : prevLayerKey !== null && prevLayerKey !== layerKey ? 'layer' : null;
  renderedPageMeta = pageMeta;
  renderedLayerKey = layerKey;
  renderedHadLayer = hasLayer;
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const shouldAnimateLayer = kind === 'layer' && hasLayer && !prevHadLayer && !skipTransition && !reduceMotion;
  const overlayHost = overlayOnly && state.appPhase === 'main' ? document.getElementById('guide-overlay-host') : null;

  if (overlayHost && kind !== 'tab' && kind !== 'page') {
    const hasMini = Boolean(ctx.audio.miniPlayerContext());
    overlayHost.innerHTML = overlaysMarkup(hasMini);
    wireOverlayHost(overlayHost);
    applyReadableTypography(app);
    ctx.audio.syncSeekBars();
    if (shouldAnimateLayer) {
      const sheet = overlayHost.querySelector('.work-sheet, .audio-settings-sheet, .bulk-save-sheet, .catalog-add-sheet, .paywall-modal-sheet, .share-modal-sheet, .share-popup-dialog');
      const backdrop = overlayHost.querySelector('.sheet-backdrop');
      applyTransientClass(sheet, 'guide-layer-enter');
      applyTransientClass(backdrop, 'guide-backdrop-enter');
    }
    return;
  }

  renderContent();
  applyReadableTypography(app);
  if (kind && !skipTransition && !reduceMotion) {
    if (kind === 'tab' && prevPageMeta?.tab !== pageMeta.tab) {
      applyTransientClass(app.querySelector('.bottom-tabs button.active'), 'guide-tab-arrive');
    }
    if (kind === 'layer') {
      if (shouldAnimateLayer) {
        const sheet = app.querySelector('.work-sheet, .audio-settings-sheet, .bulk-save-sheet, .catalog-add-sheet, .paywall-modal-sheet, .share-modal-sheet, .share-popup-dialog');
        applyTransientClass(sheet, 'guide-layer-enter');
        applyTransientClass(app.querySelector('.sheet-backdrop'), 'guide-backdrop-enter');
      }
    } else if (navClass) {
      const target = kind === 'tab' ? app.querySelector('.tab-screen') : app.firstElementChild;
      applyTransientClass(target, navClass);
    }
  }
}

function renderContent() {
  const {state} = ctx;
  const lang = state.lang;
  if (state.appPhase === 'splash') return;
  if (state.appPhase !== 'main') cleanupOnboardingPositioning();
  if (state.appPhase === 'select_language' && state.hasChosenLang) {
    state.appPhase = resolvePostLanguagePhase();
  }
  if (state.appPhase === 'select_language') {
    app.innerHTML = languageSelectView(ctx) + uatBarMarkup(ctx) + noticeMarkup(ctx, false);
    document.querySelectorAll('[data-set-lang]').forEach(btn => {
      btn.onclick = async () => {
        const next = btn.dataset.setLang;
        if (!next || (next === state.lang && state.hasChosenLang)) return;
        const scrollTop = document.querySelector('.home-language-list')?.scrollTop || 0;
        const restoreScroll = () => {
          const list = document.querySelector('.home-language-list');
          if (list) list.scrollTop = scrollTop;
        };
        const applied = ctx.setAppLang(next, {confirm: false});
        ctx.audio.handleLanguageChange();
        const meta = getLangMeta(applied);
        ctx.setNotice(t('app.languageSwitched', {label: meta.label}, applied), false, 2800);
        render();
        restoreScroll();
        const [localeLoaded] = await Promise.all([
          ensureWorkLocale(applied, appBase),
          ctx.audio.loadDownloads()
        ]);
        if (localeLoaded || state.lang === applied) {
          render();
          restoreScroll();
        }
      };
    });
    document.querySelector('[data-language-next]')?.addEventListener('click', () => {
      ctx.setAppLang(state.lang, {confirm: true});
      state.courseEntry = 'language';
      state.appPhase = resolvePostLanguagePhase();
      render();
      window.scrollTo({top: 0});
    });
    wireUatBar(ctx);
    wireNoticeToast(ctx);
    return;
  }
  if (state.appPhase === 'paywall') {
    app.innerHTML = paywallView(ctx) + activationExamplePopupMarkup(ctx) + devCodePopupMarkup(ctx) + uatBarMarkup(ctx) + noticeMarkup(ctx, false);
    wirePaywallView(ctx);
    wireActivationExamplePopup(ctx);
    wireDevCodePopup(ctx);
    wireLangButtons();
    wireUatBar(ctx);
    wireNoticeToast(ctx);
    return;
  }
  if (state.appPhase === 'auth_gate') {
    app.innerHTML = authGateView(ctx) + uatBarMarkup(ctx) + noticeMarkup(ctx, false);
    wireAuthGate(ctx);
    wireLangButtons();
    wireUatBar(ctx);
    wireNoticeToast(ctx);
    return;
  }
  if (state.appPhase === 'select_time') {
    app.innerHTML = courseSelectView(ctx) + paywallModalMarkup(ctx) + activationExamplePopupMarkup(ctx) + devCodePopupMarkup(ctx) + incomingSharedPopupMarkup(ctx) + uatBarMarkup(ctx) + noticeMarkup(ctx, false);
    wireCourseSelect(ctx);
    wirePaywallModal(ctx);
    wireActivationExamplePopup(ctx);
    wireDevCodePopup(ctx);
    wireSharedPlanUI(ctx);
    wireLangButtons();
    wireUatBar(ctx);
    wireNoticeToast(ctx);
    return;
  }

  if (state.tab === 'map' && state.planMode !== 'shared' && !state.hasSeenOnboarding && !state.onboarding.active && !state.incomingSharedPlan && !state.shareModal?.open) {
    ensureOnboardingDemoState(ctx);
  }

  const isDemoTour = Boolean(state.onboarding?.active && state.appPhase === 'main');
  const activeCtx = isDemoTour ? createOnboardingDemoContext(ctx) : ctx;
  const plan = activeCtx.currentPlan();
  const hasMini = Boolean(activeCtx.audio.miniPlayerContext());
  const body = activeCtx.state.tab === 'plan'
    ? planTabView(activeCtx, hasMini)
    : activeCtx.state.tab === 'audio'
      ? audioTabView(activeCtx, hasMini)
      : activeCtx.state.tab === 'settings'
        ? settingsTabView(activeCtx, hasMini)
        : mapTabView(activeCtx, hasMini);

  app.innerHTML = `
    <header class="main-header">
      <div class="header-brand">
        <span class="header-course-tag">${esc(plan.label)}</span>
        ${state.offline ? `<span class="offline-pill" role="status">${esc(t('app.offline', null, lang))}</span>` : ''}
      </div>
      <div class="header-actions">
        <button type="button" class="header-course-btn" data-change-course>${esc(t('app.changeCourse', null, lang))}</button>
        <button type="button" class="header-audio-btn" data-open-audio-settings aria-label="${esc(t('app.audioSettingsAria', null, lang))}" title="${esc(t('app.audioSettingsTitle', null, lang))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="M17 9a4 4 0 0 1 0 6M19.5 6.5a7.5 7.5 0 0 1 0 11"/></svg></button>
      </div>
    </header>
    ${isDemoTour ? onboardingDemoBannerMarkup(ctx) : sharedPlanBannerMarkup(ctx)}
    ${body}
    ${miniPlayerMarkup(activeCtx)}
    ${bottomTabsMarkup(activeCtx)}
    ${isDemoTour ? '' : uatBarMarkup(ctx, {hasBottomNav: true, hasMini})}
    <div id="guide-overlay-host">${overlaysMarkup(hasMini)}</div>
  `;
  wireMain(activeCtx, isDemoTour);
  if (!isDemoTour) ctx.audio.syncSeekBars();
}

if ('serviceWorker' in navigator) {
  const allowLocalSw = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sw');
  if (isLocalHost && !allowLocalSw) {
    void clearShellCachesAndSW();
  } else {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let swReloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || swReloading) return;
      const busy = Boolean(ctx.state.playing || ctx.state.planAddOpen || ctx.state.bulkSaveOpen || ctx.state.bulkDownload?.active || ctx.state.shareModal?.open);
      if (busy) return;
      swReloading = true;
      location.reload();
    });
    navigator.serviceWorker.register(new URL('sw.js', appBase), {updateViaCache: 'none'})
      .then(reg => reg.update().catch(() => {}))
      .catch(() => {});
  }
}

window.addEventListener('online', () => { ctx.state.offline = false; ctx.cloudSync.flushPending(); void ctx.analytics.flush(); render(); });
window.addEventListener('offline', () => { ctx.state.offline = true; render(); });

ctx.audio.player.addEventListener('timeupdate', ctx.audio.syncSeekBars);
ctx.audio.player.addEventListener('loadedmetadata', ctx.audio.syncSeekBars);
ctx.audio.player.addEventListener('durationchange', ctx.audio.syncSeekBars);
ctx.audio.player.addEventListener('canplay', ctx.audio.syncSeekBars);
ctx.audio.player.addEventListener('pause', () => {
  if (ctx.state.playing && ctx.audio.player.paused) {
    ctx.audio.saveCurrentPosition({persist: true});
    ctx.state.playing = null;
    render();
  }
});
ctx.audio.player.addEventListener('play', () => {
  if (ctx.state.player.workId && ctx.state.playing !== ctx.state.player.workId) {
    ctx.state.playing = ctx.state.player.workId;
    render();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    ctx.audio.saveCurrentPosition({persist: true});
    ctx.audio.flushAnalyticsSession({keepalive: true});
  }
});
window.addEventListener('pagehide', () => {
  ctx.audio.saveCurrentPosition({persist: true});
  ctx.audio.flushAnalyticsSession({keepalive: true});
});
window.addEventListener('keydown', event => {
  if (!event.repeat && (event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'r') {
    event.preventDefault();
    void ctx.forceRefreshApp({resetState: false});
    return;
  }
  if (event.key === 'Escape') {
    if (ctx.state.devCodeModal?.open) { closeDevCodeModal(); }
    else if (ctx.state.activationExampleOpen) { closeActivationExample(); }
    else if (ctx.state.passActivateConfirm?.open) { resolvePassActivateConfirm(false); }
    else if (ctx.state.paywallModal?.open) { closePaywallModal(); }
    else if (ctx.state.incomingSharedPlan) { ctx.state.incomingSharedPlan = null; savePendingSharedPlan(null); render({overlayOnly: true}); }
    else if (ctx.state.shareModal?.open) { stopQrScanner(); ctx.state.shareModal.open = false; ctx.state.shareModal.scanning = false; render({overlayOnly: true}); }
    else if (ctx.state.onboarding?.active) { finishOnboardingTour(ctx); }
    else if (ctx.state.planCompletePopup?.open) { ctx.state.planCompletePopup = null; render({overlayOnly: true}); }
    else if (ctx.state.firstStopPopupWorkId) { ctx.state.firstStopPopupWorkId = null; render({overlayOnly: true}); }
    else if (ctx.state.audioSettingsOpen) { ctx.state.audioSettingsOpen = false; render({overlayOnly: true}); }
    else if (ctx.state.catalogAddWorkId) { ctx.state.catalogAddWorkId = null; render({overlayOnly: true}); }
    else if (ctx.state.bulkSaveOpen) { ctx.state.bulkSaveOpen = false; ctx.state.bulkSaveSelectedIds = new Set(); render({overlayOnly: true}); }
    else if (ctx.state.detailWorkId) closeWorkDetail(ctx);
  }
});

const downloadsPromise = Promise.all([
  ctx.audio.loadDownloads(),
  ctx.cloudSync.init(),
  ctx.analytics.flush()
]);

if (!skipSplashImmediate) {
  finishSplashImpl = async () => {
    if (splashSkipped) return;
    splashSkipped = true;
    document.querySelector('.splash')?.classList.add('leaving');
    setTimeout(() => {
      ctx.state.appPhase = resolveInitialAppPhase();
      render();
    }, 460);
  };

  await downloadsPromise;
  splashReady = true;

  if (splashStartRequested) {
    await finishSplashImpl();
  } else {
    await new Promise(resolve => setTimeout(resolve, Math.max(0, 2800 - (performance.now() - bootStarted))));
    if (!splashSkipped) await finishSplashImpl();
  }
} else {
  await downloadsPromise;
  ctx.state.appPhase = resolveInitialAppPhase();
  render();
}
