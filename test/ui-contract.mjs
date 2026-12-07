import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {mapTabView} from '../src/views/map-tab.js';
import {planTabView} from '../src/views/plan-tab.js';
import {catalogAddSheetMarkup} from '../src/views/audio-tab.js';
import {courseSelectView, languageSelectView} from '../src/views/course-select.js';
import {planCompletePopupMarkup} from '../src/views/plan-complete-popup.js';
import {paywallModalMarkup, passActivateConfirmPopupMarkup} from '../src/views/paywall.js';
import {routeLoaderMarkup} from '../src/app/route-loader.js';
import {CURIO_ANIMATIONS, CURIO_ONBOARDING_NEW_ANIMATIONS, CURIO_ONBOARDING_POOL, CURIO_PARTS, blendCurioPoses, evaluateCurioPose, planOnboardingCurioMotions} from '../src/curio/curio-animations.js';
import {curioFallbackSvgMarkup} from '../src/curio/curio-fallback.js';
import {createPlanActions} from '../src/app/plan-actions.js';
import {PLAYBACK_RATES} from '../src/app-config.js';
import {SUPPORTED_LANGS} from '../src/i18n.js';
import {indexNavigationGraph} from '../src/navigation.js';
import {clampRate} from '../src/app/state.js';
import {
  createOnboardingDemoContext,
  finishOnboardingTour,
  firstStopPopupMarkup,
  onboardingDemoBannerMarkup,
  onboardingTourMarkup,
  showSecondWorkRouteOnMap,
  startOnboardingTour
} from '../src/views/onboarding-tour.js';

async function loadSplitUiSources() {
  const appFiles = (await readdir(new URL('../src/app/', import.meta.url))).filter(f => f.endsWith('.js')).sort();
  const viewFiles = (await readdir(new URL('../src/views/', import.meta.url))).filter(f => f.endsWith('.js')).sort();
  const activeLocaleFiles = new Set(SUPPORTED_LANGS.map(l => `${l.code}.js`));
  const localeFiles = (await readdir(new URL('../src/locales/', import.meta.url))).filter(f => activeLocaleFiles.has(f)).sort();
  const parts = [
    await readFile(new URL('../src/main.js', import.meta.url), 'utf8'),
    await readFile(new URL('../src/i18n.js', import.meta.url), 'utf8')
  ];
  for (const f of appFiles) parts.push(await readFile(new URL(`../src/app/${f}`, import.meta.url), 'utf8'));
  for (const f of viewFiles) parts.push(await readFile(new URL(`../src/views/${f}`, import.meta.url), 'utf8'));
  for (const f of localeFiles) parts.push(await readFile(new URL(`../src/locales/${f}`, import.meta.url), 'utf8'));
  return {
    combined: parts.join('\n'),
    mapTabFile: await readFile(new URL('../src/views/map-tab.js', import.meta.url), 'utf8'),
    splitPaths: [
      './src/i18n.js',
      './src/billing-config.js',
      './src/supabase-config.js',
      ...localeFiles.map(f => `./src/locales/${f}`),
      ...appFiles.map(f => `./src/app/${f}`),
      ...viewFiles.map(f => `./src/views/${f}`)
    ]
  };
}

const {combined: main, mapTabFile, splitPaths} = await loadSplitUiSources();
const splashSource = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const planSource = await readFile(new URL('../src/views/plan-tab.js', import.meta.url), 'utf8');
const courseSource = await readFile(new URL('../src/views/course-select.js', import.meta.url), 'utf8');
const settingsSource = await readFile(new URL('../src/views/settings-tab.js', import.meta.url), 'utf8');
const workDetailSource = await readFile(new URL('../src/views/work-detail-sheet.js', import.meta.url), 'utf8');
const authGateSource = await readFile(new URL('../src/views/auth-gate.js', import.meta.url), 'utf8');
const paywallSource = await readFile(new URL('../src/views/paywall.js', import.meta.url), 'utf8');
const routes = JSON.parse(await readFile(new URL('../src/routes.json', import.meta.url), 'utf8'));
const css = await readFile(new URL('../src/update.css', import.meta.url), 'utf8');
const support = await readFile(new URL('../src/location-support.js', import.meta.url), 'utf8');
const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
const config = await readFile(new URL('../src/app-config.js', import.meta.url), 'utf8');
const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const manifest = JSON.parse(await readFile(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));

assert.match(config, /APP_NAME = 'Curio Guide'/, 'app name must be Curio Guide');
assert.match(authGateSource, /settings\.infoServiceBody/, 'auth gate must display unofficial guide disclaimer');
assert.match(paywallSource, /settings\.infoServiceBody/, 'paywall must display unofficial guide disclaimer');
assert.match(paywallSource, /data-open-activation-example[\s\S]*?class="paywall-help-badge"[\s\S]*?class="paywall-example-dialog"[\s\S]*?class="paywall-example-steps"[\s\S]*?paywall\.activationExampleFreeAudio/, 'paywall activation notice must open a popup dialog with example steps and free audio list');
assert.match(paywallSource, /class="pass-activate-confirm-dialog"[\s\S]*?data-confirm-pass-activate[\s\S]*?data-cancel-pass-activate/, 'paywall view must provide a confirmation popup before starting a pass on paid audio');
assert.match(paywallSource, /data-restore-purchase[\s\S]*?data-open-dev-code="paywall"/, 'paywall screen must place developer code trigger next to restore purchases');
assert.match(paywallSource, /data-restore-purchase-modal[\s\S]*?data-open-dev-code="modal"/, 'paywall modal must place developer code trigger next to restore purchases');
assert.match(paywallSource, /class="dev-code-dialog"[\s\S]*?data-dev-code-input[\s\S]*?data-submit-dev-code/, 'paywall view must provide a developer code input popup');
assert.doesNotMatch(main, /'paywall\.activation(?:DeadlineNotice|RuleSub|ExampleStep\d|ExampleFreeAudio)':\s*'[^']*アクティベート/, 'paywall activation copy in Japanese must avoid technical jargon like アクティベート');
assert.match(paywallSource, /\.\/terms\.html[\s\S]*\.\/privacy\.html[\s\S]*\.\/tokushoho\.html/, 'paywall must link to terms, privacy policy, and commercial transactions notice');
assert.match(settingsSource, /\.\/terms\.html[\s\S]*\.\/privacy\.html[\s\S]*\.\/tokushoho\.html[\s\S]*\.\/support\.html/, 'settings tab must link to all legal and support pages');
assert.doesNotMatch(settingsSource, /<a\b[^>]*louvre\.fr/i, 'settings tab must not contain direct hyperlinks to louvre.fr');
assert.doesNotMatch(settingsSource, /<a\b[^>]*sources\.(?:officialMap|collectionsPlan|collections|availability)/, 'settings tab must render Louvre public sources as plain text');
assert.match(settingsSource, /c\.licenseUrl[\s\S]*href="\$\{esc\(c\.licenseUrl\)\}"/, 'image credits must link license names to their licenseUrl when present');
assert.match(settingsSource, /settings\.creditResized/, 'CC-licensed image credits must note that images are resized');
assert.doesNotMatch(workDetailSource, /<a\b[^>]*work\.source/, 'work detail sheet must not render direct hyperlinks to Louvre pages');
assert.match(workDetailSource, /detail\.sourceCollections[\s\S]*detail\.sourceOfficialSite[\s\S]*detail\.verifiedAt/, 'work detail sheet must keep plain-text source and verification date');

const artworkImages = JSON.parse(await readFile(new URL('../src/artwork-images.json', import.meta.url), 'utf8'));
const imageCredits = JSON.parse(await readFile(new URL('../src/image-credits.json', import.meta.url), 'utf8'));
const publicImageFiles = (await readdir(new URL('../public/images/', import.meta.url))).sort();
const referencedImageFiles = Object.values(artworkImages).map(v => v.src.replace(/^images\//, '')).sort();
assert.deepEqual(publicImageFiles, referencedImageFiles, 'every file in public/images must match artwork-images.json without orphan files');
for (const c of imageCredits) {
  assert.doesNotMatch(c.file, /C2RMF|Google Art|Google_Art|RMN/i, `image credit file must not originate from C2RMF/RMN/Google Art: ${c.file}`);
  assert.doesNotMatch(c.license, /\bNC\b|\bND\b/i, `image credit license must allow commercial use and resizing: ${c.file}`);
  assert.doesNotMatch(c.artist, /<[^>]+>|QS:P\d+|Wikimedia Commons contributor/i, `image credit artist must be clean plain text: ${c.file}`);
  if (/^CC\s+BY/i.test(c.license)) {
    assert.match(String(c.licenseUrl || ''), /^https:\/\/creativecommons\.org\//, `CC BY/BY-SA credit must include an HTTPS licenseUrl: ${c.file}`);
  }
}
for (const [workId, entry] of Object.entries(artworkImages)) {
  assert.doesNotMatch(entry.original, /C2RMF|Google_Art|Google_Arts|louvre\.fr/i, `artwork image original URL must not originate from C2RMF/Google Arts/louvre.fr: ${workId}`);
}
assert.match(indexHtml, /icons\/icon-192\.png/, 'index.html must reference custom app icon');
assert.match(indexHtml, /icons\/apple-touch-icon\.png/, 'index.html must reference apple-touch-icon');
assert.match(indexHtml, /meta name="description"[^>]*非公式/, 'index.html must include an unofficial self-guide meta description');
assert.doesNotMatch(indexHtml, /6言語/, 'index.html must not keep outdated 6-language copy');
assert.match(indexHtml, /property="og:image" content="https:\/\/sakai175\.github\.io\/louvre-guide-jp\/og-image\.png(?:\?[^"]+)?"/, 'index.html must declare an absolute og:image URL for the published site');
assert.match(indexHtml, /meta name="mobile-web-app-capable" content="yes"/, 'index.html must declare mobile-web-app-capable');
assert.match(indexHtml, /<noscript>/, 'index.html must include a noscript fallback');
assert.ok(manifest.icons.some(i => i.src.includes('icon-512.png')), 'manifest must include custom 512px PNG icon');
assert.match(sw, /icons\/icon-192\.png/, 'Service Worker must cache custom app icons');
assert.match(main, /class="splash-mona-frame"/, 'Mona Lisa opening popup frame must be rendered on splash');
assert.match(main, /images\/mona\.jpg/, 'Mona Lisa opening popup must reference local mona.jpg');
assert.match(main, /class="theme-courses-disclosure"/, 'theme courses must be collapsible on the initial selection screen');
assert.ok(routes.filter(r => r.kind === 'theme').length >= 3, 'at least 3 themed courses should be available');
assert.match(main, /data-facility-filter="wc"/, 'toilet pickup sub-tab must exist');
assert.match(main, /data-facility-filter="cafe"/, 'cafe pickup sub-tab must exist');
assert.match(main, /data-prefer-elevator/, 'route priority toggle (shortest vs elevator) must exist');
assert.match(main, /setPreferElevator\(!state\.preferElevator\)/, 'stairs/EV toggle must flip regardless of which side is tapped');
assert.match(main, /data-toggle-autoplay/, 'continuous playback toggle must exist');
assert.match(settingsSource, /settingsDisclosure\(\{id: 'settings-audio-panel'[\s\S]*?body: audioBody/, 'playback speed and autoplay must be grouped in the audio accordion');
assert.match(settingsSource, /const audioBody = `[\s\S]*?data-set-rate=[\s\S]*?data-toggle-autoplay/, 'audio accordion must retain playback speed and autoplay controls');
assert.doesNotMatch(settingsSource, /settings-audio-quick/, 'audio settings must no longer render as an always-visible card');
assert.doesNotMatch(settingsSource, /settings\.(?:lead|speedSub|autoPlaySub|themeSub|textSizeSub|routePrefSub|resetSub|refreshCacheSub|billingPaidSub|billingFreeSub)|app\.languageDesc|tour\.replaySub|auth\.guestNote/, 'settings must not render redundant explanatory copy');
assert.equal((settingsSource.match(/\$\{settingsDisclosure\(\{/g) || []).length, 7, 'settings must be grouped into seven category accordions');
assert.equal((settingsSource.match(/class="settings-group-heading"/g) || []).length, 3, 'settings must organize accordions under three high-level theme headings');
assert.match(css, /\.settings-disclosure-toggle\s*\{[^}]*min-height:\s*56px/s, 'settings accordion toggle must use compact 0.8x height (56px)');
assert.match(settingsSource, /aria-expanded="false"[\s\S]*?aria-hidden="true" inert/, 'settings accordions must be collapsed and non-interactive initially');
assert.match(settingsSource, /data-settings-disclosure\]\.is-open/, 'settings accordion wiring must support exclusive open and close behavior');
assert.match(css, /\.settings-disclosure-panel\s*\{[^}]*grid-template-rows:\s*0fr[^}]*transition:/s, 'settings accordion must use a lightweight CSS transition');
assert.match(css, /\.settings-disclosure\.is-open\s+\.settings-disclosure-panel\s*\{[^}]*grid-template-rows:\s*1fr/s, 'open settings accordion must reveal its panel smoothly');
assert.match(main, /data-set-large-text/, 'text size toggle must exist');
assert.match(main, /data-set-theme="dark"/, 'settings tab must provide dark mode toggle');
assert.match(css, /:root\[data-theme="dark"\]/, 'dark mode theme variables and styles must be defined');
assert.match(main, /data-clear-search/, 'search clear button must exist');
assert.match(main, /data-pick-minutes/, 'step 1 time picker must exist');
assert.match(main, /data-count-slider/, 'step 2 work count slider must exist');
assert.match(main, /data-count-input/, 'step 2 numeric work count input must exist');
assert.match(main, /この時間の限界目安/, 'limit guidance for chosen duration must be displayed');
assert.match(main, /data-start-timed-route/, 'start button for timed custom-count route must exist');
assert.match(main, /data-optimize-myplan/, 'my-plan shortest-order optimize button must exist');
assert.match(main, /route-loader-overlay/, 'route designing loading overlay must exist');
assert.match(css, /\.route-loader-overlay/, 'route designing loading overlay styles must exist');
const mapTabSection = mapTabFile.slice(mapTabFile.indexOf('export function mapTabView('));
assert.match(mapTabSection, /<main class="tab-screen map-screen[^"]*">\s*<div class="map-frame">/, 'map-frame must appear at the very top of the Map tab');
assert.doesNotMatch(mapTabSection, /navigationPanel\(/, 'bulky route-guidance card must not appear in the Map tab');
assert.match(main, /offline-pill/, 'online/offline status pill must exist');
assert.match(main, /planStopEstimates/, 'cumulative elapsed time estimates must be wired');
assert.doesNotMatch(main, /data-focus-destination/, 'auto-zoom button must not be added per user preference');
assert.doesNotMatch(main, /data-work-note/, 'memo feature must not be added per user preference');

assert.match(main, /<details class="movement-support"/, 'movement support must be collapsible below the map');
assert.match(main, /現在地を修正する/);
assert.match(main, /道に迷ったとき/);
assert.match(main, /部屋番号を確認してください/);
assert.match(main, /この地点から経路を作成できません。別の部屋番号を入力してください/);
assert.match(support, /map\.errRouteFromHere/);
assert.match(main, /情報更新日：\{date\}/);
assert.match(main, /sources\.checkedAt/);
assert.match(main, /ご利用前の確認・情報について/);
assert.match(settingsSource, /settings\.infoMapSource/);
assert.match(settingsSource, /settings\.infoPlanSource/);
assert.match(settingsSource, /settings\.infoDbSource/);
assert.match(settingsSource, /settings\.infoAvailSource/);
assert.match(main, /公認サービスではありません/);
assert.match(main, /公式館内マップの複製ではありません/);
assert.doesNotMatch(main, /map-caution|route-data-note|GPS現在地|GPS不使用/);
assert.doesNotMatch(main, /単独再生/, 'audio rows must show tier badges instead of 単独再生');
assert.doesNotMatch(main, /作品タップで解説を読みながら再生できます/, 'verbose audio catalog intro paragraph must stay removed');
assert.match(main, /'tabs\.map': 'マップ'/);
assert.match(main, /'tabs\.plan': 'プラン一覧'/);
assert.match(main, /'tabs\.audio': '音声一覧'/);
assert.match(main, /'tabs\.settings': '設定'/);
const mainEntrySrc = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
assert.doesNotMatch(mainEntrySrc, /class="header-app-icon"/, 'main header must not show the left app logo icon');
assert.doesNotMatch(mainEntrySrc, /<div class="header-brand">\s*<img|<div class="header-brand">\s*<b>/s, 'main header must not show truncated app title text');
assert.match(css, /\.plan-summary-card h1\s*\{[^}]*white-space:\s*nowrap/s, 'course title in plan summary must stay on a single line');
assert.match(main, /data-set-lang/, 'language switcher controls must exist');
assert.doesNotMatch(splashSource, /data-splash-lang|data-splash-start/, 'splash must not ask for language selection');
const languageMarkup = languageSelectView({state: {lang: 'ja'}});
assert.match(languageMarkup, /class="home-language-list"/, 'language page must offer a scrollable list');
const renderedLangOrder = [...languageMarkup.matchAll(/data-set-lang="([^"]+)"/g)].map(m => m[1]);
assert.deepEqual(renderedLangOrder, ['ja', 'en', 'fr'], 'language page must list Japanese first, followed by English and French');
assert.match(languageMarkup, /data-language-next/, 'language page must have a next button');
assert.doesNotMatch(courseSource.split('export function courseSelectView')[1].split('export function wireCourseSelect')[0], /home-language-list|data-set-lang/, 'route page must not repeat language selection');
assert.match(splashSource, /function resolveInitialAppPhase\(\)\s*\{\s*return ctx\.state\.hasChosenLang \? resolvePostLanguagePhase\(\) : 'select_language';\s*\}/, 'language screen must show only once before initial selection and never again afterward');
assert.match(splashSource, /appPhase = resolveInitialAppPhase\(\)/, 'splash must resolve initial phase via resolveInitialAppPhase');
assert.match(splashSource, /if \(state\.appPhase === 'select_language' && state\.hasChosenLang\)/, 'renderContent must guard against reopening language selection after confirmation');
assert.match(css, /\.home-language-list\s*\{[^}]*overflow-y:\s*auto/s, 'language list must scroll vertically');
assert.match(css, /\.course-brand-icon\s*\{[^}]*width:\s*\d+px/s, 'auth gate brand icon must have explicit dimensions');
assert.match(css, /\.lang-pill\s*\{/, 'auth gate language switcher pills must be styled');
assert.match(main, /data-change-course/);
assert.match(main, /data-replay-onboarding/, 'settings tab must offer replay trigger for onboarding tour');
assert.match(main, /data-tour-overlay/, 'coach-mark onboarding overlay must exist');
assert.match(main, /DEMO_WORK_IDS = Object\.freeze\(\['mona', 'venus'\]\)/, 'onboarding must use only the isolated Mona Lisa and Venus de Milo demo plan');
assert.match(main, /DEMO_STEP_COUNT = 11/, 'interactive live demo must contain eleven numbered steps including map reference on Level -1 and Level 0');
assert.match(main, /createOnboardingDemoContext/, 'onboarding must render the real screens through an isolated demo context');
assert.match(main, /selector:\s*'\.map-frame'/, 'map steps must spotlight the real floor map');
assert.match(main, /selector:\s*'\.floor-tabs button\[data-floor="-1"\]'/, 'floor step must spotlight Level -1 button');
assert.match(main, /selector:\s*'\.floor-tabs button\[data-floor="0"\]'/, 'floor step must spotlight Level 0 button');
assert.match(main, /selector:\s*'\.floor-tabs button\[data-floor="1"\]'/, 'floor step must spotlight the real Level 1 button');
assert.match(main, /selector:\s*'\.bottom-tabs button\[data-tab="plan"\]'/, 'tab step must spotlight the real Plan tab');
assert.match(main, /selector:\s*'\[data-quick-play="mona"\]'/, 'audio step must spotlight the real Play button for Mona Lisa');
assert.match(main, /selector:\s*'\.done-quick-cta\[data-toggle-viewed="mona"\]'/, 'next-route step must spotlight the real Continue to Next Route button');
assert.match(main, /selector:\s*'\.progress-next-strip'/, 'after pressing next route, demo must show the plan view updated to artwork 2');
assert.match(main, /action:\s*'show-second-route'/, 'updated plan step must transition to the second artwork route on the map');
assert.match(main, /action:\s*'complete'/, 'final step must provide a dedicated completion action');
assert.match(main, /runWithRouteLoader\(/, 'completing the walkthrough must transition to the user plan via the route loader');
assert.match(css, /\.tour-live-overlay \.tour-spotlight/, 'live demo targets must use a visible coach-mark spotlight');
assert.match(css, /\.tour-mask\s*\{/, 'live demo must mask outside the spotlight while keeping the target interactive');
assert.match(css, /\.tour-demo-banner\s*\{[^}]*background:\s*#ffffff;[^}]*color:\s*#111111/s, 'live demo banner must use crisp black text on white background');
assert.match(css, /\.tour-popover\s*\{[^}]*background:\s*#ffffff;[^}]*color:\s*#111111/s, 'tour popover must use crisp black text on white background');
assert.match(css, /\.tour-popover p\s*\{[^}]*color:\s*#111111/s, 'tour popover body text must use plain black color for legibility');
assert.match(main, /progress-next-strip/, 'plan tab progress area must surface next-stop quick action strip');
assert.match(mapTabFile, /class="map-toolbar-next-work"[\s\S]*?map\.nextWorkBadge[\s\S]*?destWork\.title/, 'map toolbar must show the next artwork title beside the course name');
assert.doesNotMatch(planSource, /<details class="plan-edit-menu"|class="plan-edit-popover"/, 'plan edit must navigate to a dedicated screen instead of a pull-down menu');
assert.match(planSource, /data-open-plan-edit/, 'plan summary must provide a button to open the plan edit screen');
assert.match(planSource, /class="tab-screen plan-edit-screen[\s\S]*?data-plan-edit-back[\s\S]*?class="plan-edit-list"[\s\S]*?data-open-plan-add[\s\S]*?data-open-share-modal[\s\S]*?data-bulk-download/, 'plan edit screen must present add, share, and bulk audio save actions in order');
assert.match(planSource, /class="progress-next-actions"[\s\S]*?data-plan-step-route="-1"[\s\S]*?data-toggle-viewed=/, 'route actions must show previous route before next route');
assert.doesNotMatch(planSource.match(/class="progress-next-actions"[\s\S]*?<\/div>/)?.[0] || '', /data-show-map/, 'route actions must not include the map button');
assert.match(sw, /serveAudioWithRange/, 'Service Worker must support HTTP 206 Range responses for offline audio seeking');
assert.match(sw, /const AUDIO = 'louvre-audio-v3';/, 'AUDIO cache name must stay stable so saved user audio is not wiped');
for (const code of ['en', 'fr']) {
  assert.ok(sw.includes(`'./src/locales/works.${code}.json'`), `Service Worker must precache works.${code}.json for offline multilingual support`);
}
assert.match(sw, /fetchWithTimeout/, 'Service Worker navigate requests must use a timeout fallback for museum Lie-Fi');
assert.match(sw, /status: 503/, 'Service Worker must handle offline uncached fetch failures cleanly');
assert.match(main, /myplan-dock/, 'audio catalog must render floating My Plan summary dock when items are added');
assert.match(main, /plan-add-batch-bar/, 'plan add screen must support batch multi-select confirm bar');
assert.match(main, /function addWorksToActivePlan[\s\S]*?runWithRouteLoader\(/, 'adding artworks to active route must display the route loader while optimizing');
assert.doesNotMatch(mapTabSection, /floor-jump-banner|data-jump-floor/, 'floor jump banner must not be shown on the Map tab per user preference');
assert.match(mapTabSection, /has-destination/, 'floor tab must highlight the floor containing the next artwork');
assert.match(mapTabSection, /class="floor-next-badge"/, 'floor tab must display a clear next-artwork badge on the destination floor');
assert.match(css, /\.floor-tabs button\.has-destination/, 'destination floor tab highlight style must exist');
assert.match(css, /\.floor-tabs button\.has-destination\s*\{[^}]*background:\s*var\(--color-surface\)/s, 'destination floor tab must keep standard button background without tinted fill');
assert.match(css, /\.floor-tabs button\.has-route\s*\{[^}]*background:\s*var\(--color-surface\)/s, 'route floor tab must keep standard button background without tinted fill');
assert.match(css, /\.floor-tabs button\s*\{[^}]*min-height:\s*35px/s, 'desktop floor tabs must use 0.8x height (35px)');
assert.match(css, /@media\s*\(max-width:\s*640px\)\s*\{\s*\.floor-tabs button\s*\{[^}]*min-height:\s*53px/s, 'mobile floor tabs must use 0.8x height (53px)');
assert.match(css, /\.floor-next-badge/, 'destination floor badge style must exist');
assert.match(main, /data-mini-prev/, 'Spotify-style player must provide ⏮ previous control');
assert.match(main, /data-mini-play/, 'Spotify-style player must provide ▶/⏸ toggle');
assert.match(main, /data-mini-next/, 'Spotify-style player must provide ⏭ next/complete control');
assert.match(main, /data-mini-close/, 'mini player must provide ✕ close/dismiss button');
assert.match(css, /\.sheet-player-controls\.has-plan-nav\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*1\.45fr\)\s+minmax\(0,\s*1fr\)/s, 'detail audio player must align prev, play, and next buttons on a single horizontal row');
assert.match(css, /\.sheet-grabber\s*\{[^}]*position:\s*absolute;[^}]*left:\s*50%/s, 'sheet drag handle bar must stay horizontally centered independently of close button');
assert.match(main, /classList\.remove\('guide-layer-enter'\)/, 'sheet swipe dismiss must clear entrance animation before transforming');
assert.match(main, /function transitionClassFor/, 'navigation renderer must select directional forward/back transition classes');
assert.match(css, /\.arrival-toast\s*\{[^}]*top:\s*calc\(12px\s*\+\s*env\(safe-area-inset-top\)\)/s, 'toast notification must appear at the top respecting safe-area-inset-top');
assert.match(main, /function wireNoticeToast/, 'toast notification must support swipe-up dismiss gesture');
assert.match(css, /\.guide-tab-forward\s*\{[^}]*guide-tab-from-right/, 'horizontal tab transitions must animate directionally');
assert.match(css, /\.guide-push-enter\s*\{[^}]*guide-slide-from-right/, 'push/pop screen transitions must animate directionally');
assert.match(main, /data-seek/, 'Spotify-style player must provide interactive seek bar');
assert.match(main, /data-open-audio-settings/, 'top-right audio settings trigger must exist');
assert.match(main, /data-rate-slider/, 'audio settings must include playback speed adjustment');
assert.deepEqual(PLAYBACK_RATES, [1, 1.25, 1.5, 1.75, 2], 'audio speed presets must use the requested five rates');
assert.equal(clampRate(Number.NaN), 1, 'audio speed must default to 1x');
assert.equal(clampRate(0.8), 1, 'legacy speeds below 1x must migrate to 1x');
assert.equal(clampRate(1.4), 1.5, 'legacy speeds must migrate to the nearest supported rate');
assert.match(main, /step="0\.25"/, 'audio speed slider must step in 0.25x increments');
assert.match(main, /data-rate-tick=/, 'audio speed slider must plot tick marks aligned to each rate step');
assert.match(css, /\.audio-settings-sheet\s*\{[^}]*min-height:\s*86dvh/s, 'audio settings sheet must open tall near the top of the viewport');
assert.match(css, /\.rate-tick\s*\{[^}]*calc\(var\(--tick-pos,\s*0\)\s*\*\s*\(100%\s*-\s*var\(--rate-thumb\)\)\s*\+\s*var\(--rate-thumb\)\s*\/\s*2\)/s, 'speed tick labels must align mathematically with the slider thumb center');
const audioTabSrc = await readFile(new URL('../src/views/audio-tab.js', import.meta.url), 'utf8');
assert.doesNotMatch(audioTabSrc, /audio-settings-trigger/, 'audio catalog header must not display the redundant audio settings button below the title');
assert.doesNotMatch(main, /data-audio-length|data-default-duration|data-detail-duration/, 'multi-length audio switching controls must be completely removed');
assert.match(audioTabSrc, /!canCustomize && inActivePlan[\s\S]*?myplan-status-badge/, 'free-plan included works in audio catalog must render a non-locked status badge instead of a contradictory lock+added button');
assert.match(css, /\.audio-row-controls\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)[^}]*width:\s*100%/s, 'audio catalog row controls must align the 3 remaining buttons evenly across the full card width');
assert.match(css, /\.audio-row-controls\s+\.save-btn\s*\{[^}]*min-height:\s*54px/s, 'audio catalog row controls must be 1.5x taller (54px)');
assert.match(indexHtml, /<html\b[^>]*data-theme="light"/, 'index.html must default to light theme before scripts run');
assert.match(main, /themeMode:\s*\['light',\s*'dark',\s*'system'\]\.includes\(persistedBoot\?\.themeMode\)\s*\?\s*persistedBoot\.themeMode\s*:\s*'light'/, 'initial themeMode must default to light for all users');
assert.match(splashSource, /applyTheme\(persistedBoot\?\.themeMode \|\| 'light'\)/, 'boot theme application must default to light');
assert.match(indexHtml, /<meta name="theme-color" media="\(prefers-color-scheme: light\)" content="#[0-9a-fA-F]{6}">/, 'index.html must define light theme-color meta tag');
assert.match(indexHtml, /<meta name="theme-color" media="\(prefers-color-scheme: dark\)" content="#[0-9a-fA-F]{6}">/, 'index.html must define dark theme-color meta tag');
assert.match(css, /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)/s, 'CSS must activate OS-linked dark mode via prefers-color-scheme: dark');
assert.match(css, /\.fac-bg-wc\s*\{\s*fill:\s*#df7a20;/, 'AGENTS.md §3-2 WC orange color must be preserved');
assert.match(css, /\.fac-bg-elevator\s*\{\s*fill:\s*#7c3aed;/, 'AGENTS.md §3-2 elevator purple color must be preserved');
assert.match(css, /\.fac-bg-stairs-down\s*\{\s*fill:\s*#0e9457;/, 'AGENTS.md §3-2 stairs-down green color must be preserved');
assert.match(css, /\.fac-bg-stairs-up\s*\{\s*fill:\s*#1565d8;/, 'AGENTS.md §3-2 stairs-up blue color must be preserved');
const baseCss = await readFile(new URL('../src/style.css', import.meta.url), 'utf8');
assert.match(indexHtml, /fonts\.googleapis\.com\/css2\?family=Cormorant\+Garamond:wght@400;600;700&family=Inter:wght@400;500;600;700&family=Noto\+Sans\+JP:wght@400;500;600;700&family=Noto\+Serif\+JP:wght@400;600;700&subset=latin,latin-ext&display=swap/, 'Google Fonts must load Inter, Noto Sans JP, Cormorant Garamond, and Noto Serif JP with latin-ext and 400/600/700 weights');
assert.match(baseCss, /--font-sans:\s*'Inter',\s*-apple-system,\s*BlinkMacSystemFont,\s*'Segoe UI',\s*Roboto,\s*'Noto Sans JP',\s*'Hiragino Kaku Gothic ProN',\s*'Hiragino Sans',\s*Meiryo,\s*sans-serif;/, 'sans-serif stack must prioritize Latin Inter/system fonts before Japanese Gothic fallback');
assert.match(baseCss, /--font-serif:\s*'Cormorant Garamond',\s*Georgia,\s*'Times New Roman',\s*'Noto Serif JP',\s*'Hiragino Mincho ProN',\s*YuMincho,\s*serif;/, 'serif stack must prioritize Latin Cormorant Garamond/Georgia before Japanese Mincho fallback');
assert.match(css, /font-variant-numeric:\s*lining-nums/, 'update.css must enforce lining numerals across the app');
assert.match(css, /:root:lang\(ja\)\s*\{[^}]*--font-serif:\s*'Noto Serif JP'/s, 'Japanese serif headings must avoid oldstyle numerals from Cormorant Garamond/Georgia');
assert.match(css, /font-family:\s*'Louvre Serif Numerals'[^}]*unicode-range:\s*U\+0030-0039/s, 'non-Japanese serif headings must override U+0030-0039 with lining numerals');
assert.match(baseCss, /:root:lang\(ja\)\s*\{[^}]*--body-line-height:/s, 'Japanese lang attribute must tune body typography variables');
assert.match(baseCss, /:root:lang\(en\),\s*:root:lang\(fr\)\s*\{[^}]*--body-line-height:/s, 'English and French lang attributes must tune Latin typography variables');
assert.match(baseCss, /--color-ink:\s*#111111;/, 'primary text ink must use crisp dark black');
assert.match(baseCss, /--color-muted:\s*#1f1f1f;/, 'secondary text must use legible dark ink instead of faint washed-out gray');
assert.match(css, /\.detail-text-section p\s*\{[^}]*font-family:\s*var\(--font-sans\)/s, 'long-form artwork commentary text must explicitly use sans-serif for readability');
assert.match(baseCss, /body\s*\{[^}]*line-height:\s*var\(--body-line-height\)[^}]*letter-spacing:\s*var\(--body-letter-spacing\)/s, 'body typography must apply language-aware line-height and letter-spacing');
assert.match(baseCss, /button,\s*input,\s*textarea,\s*select\s*\{[^}]*font-family:\s*var\(--font-sans\)[^}]*letter-spacing:\s*inherit/s, 'all interactive controls must use readable sans-serif UI font');
assert.match(main, /data-bulk-download/, 'offline bulk course download must be provided');
assert.match(main, /createBillingService/, 'billing logic must be centralized in BillingService');
assert.match(main, /data-store-purchase/, 'multi-platform store purchase trigger must exist on paywall');
assert.match(main, /data-restore-purchase/, 'App Store / Google Play required Restore Purchases trigger must exist');
assert.match(main, /data-uat-purchase/, 'UAT purchase trigger must exist on paywall');
assert.match(main, /data-uat-reset/, 'persistent UAT reset button must exist');
assert.match(css, /\.time-pick-card\.is-locked-dark/, 'locked duration buttons must have black-inverted styling');
assert.match(css, /\.pro-lock-pill/, 'refined gallery Pro lock pill styles must exist');
assert.match(main, /class="paywall-compare-table"/, 'paywall modal must display Free vs Paid comparison table');
assert.match(css, /\.paywall-modal-cancel-btn\s*\{[^}]*border-radius:\s*14px/s, 'paywall modal close button must match rounded corner radius');
assert.match(main, /function lockIconSvg/, 'locked controls must provide clean monochrome SVG lock icon helper');
assert.match(main, /ui-lock-icon/, 'locked controls must use ui-lock-icon monochrome SVG class');
assert.doesNotMatch(main, /🔒/, 'OS standard lock emoji must be completely removed from UI source');
assert.match(main, /function playIconSvg/, 'audio player controls must provide unified monochrome SVG icons');
assert.match(main, /ui-media-icon/, 'audio player controls must use ui-media-icon monochrome SVG class');
assert.doesNotMatch(main, /[⏮⏭⏸▶]/, 'OS standard media playback emojis must be completely removed from UI source');
assert.match(css, /\.uat-debug-bar/, 'persistent UAT bar styles must exist');
assert.match(main, /mediaSession/, 'Media Session API integration must be wired');
assert.match(sw, /floor-map-geo\.js/, 'Service Worker must cache floor-map-geo.js for offline map support');
for (const assetPath of splitPaths) {
  assert.ok(sw.includes(`'${assetPath}'`), `Service Worker must cache split module ${assetPath}`);
}
assert.equal(routes.some(route => route.minutes === 60), false, 'the 60 minute route must not be offered');
assert.match(css, /\.tier-badge\.tier-gold/, 'gold badge style required for 超有名');
assert.match(css, /\.tier-badge\.tier-silver/, 'silver badge style required for 有名');
assert.match(css, /\.tier-badge\.tier-bronze/, 'bronze badge style required for 傑作');
assert.match(css, /\.room-input-row input \{[^}]*min-height:\s*44px/s, 'room input needs a mobile tap target');
assert.match(css, /\.bottom-tabs \{[^}]*position:\s*fixed;[^}]*bottom:\s*0/s, 'bottom tabs must be fixed at the bottom for one-handed use');

// Dynamic check: destination floor (including floor 0) gets the red highlight + 次の作品 badge; complete route gets none
{
  const works = JSON.parse(await readFile(new URL('../src/works.json', import.meta.url), 'utf8'));
  const byId = Object.fromEntries(works.map(w => [w.id, w]));
  const baseCtx = (nav) => ({
    state: {lang: 'ja', floor: 1, facilityFilter: 'none', preferElevator: false, viewed: new Set(), support: {open: false, editing: false, room: '', error: '', candidates: [], selectedCandidateId: null}},
    works,
    byId,
    navigationGraph: {roomNotices: []},
    currentPlan: () => ({label: 'テスト', ids: ['venus'], routableIds: ['venus']}),
    planWorks: () => [byId.venus].filter(Boolean),
    navigationView: () => nav,
    currentEstimates: () => ({})
  });
  const htmlFloor0Dest = mapTabView(baseCtx({
    available: true,
    complete: false,
    currentNode: {id: 'entrance:pyramid:fm2', floor: -2, x: 480, y: 300, label: 'ピラミッド入口'},
    destinationNode: {id: 'work:venus', workId: 'venus', floor: 0, x: 795.7, y: 364.1, label: 'ミロのヴィーナス'},
    routeFloors: [-2, -1, 0, 1],
    activeRouteFloors: [-2, -1, 0],
    transitions: [],
    passedSegments: [],
    remainingSegments: [],
    plannedSegments: []
  }), false);
  assert.match(htmlFloor0Dest, /data-floor="0" data-destination-floor="true"[^>]*has-destination[^>]*>\s*<em class="floor-next-badge">次の作品<span class="floor-next-room">345室<\/span><\/em>/, 'floor 0 destination must show has-destination and 次の作品 badge with room number');
  const floorTabsHtml = htmlFloor0Dest.match(/<div class="floor-tabs[\s\S]*?<\/div>/)?.[0] || '';
  assert.doesNotMatch(floorTabsHtml, /<small>/, 'floor tabs must not display artwork count labels');
  assert.doesNotMatch(floorTabsHtml, /<i\b/, 'floor tabs must not display blue corner dot indicators');
  assert.match(floorTabsHtml, /data-floor="-2"[^>]*has-route/, 'start floor in active route segment must get blue border');
  assert.match(floorTabsHtml, /data-floor="-1"[^>]*has-route/, 'intermediate floor in active route segment must get blue border');
  assert.doesNotMatch(floorTabsHtml, /data-floor="1"[^>]*has-route/, 'future planned floor outside active route segment must NOT get blue border');
  assert.doesNotMatch(floorTabsHtml, /data-floor="0"[^>]*has-route/, 'destination floor must keep red highlight without conflicting has-route class');
  assert.doesNotMatch(htmlFloor0Dest, /data-floor="1" data-destination-floor="true"/, 'non-destination floor must not be marked as destination');
  assert.match(htmlFloor0Dest, /data-map-step-route="-1"[^>]*>1個前のルートを表示する<\/button>/, 'map toolbar must provide the previous-route button');
  assert.match(htmlFloor0Dest, /data-map-step-route="1"[^>]*>次のルートに進む<\/button>/, 'map toolbar must provide the next-route button');
  assert.doesNotMatch(htmlFloor0Dest, /data-open-plan/, 'map toolbar must no longer show the old プラン一覧を見る button');

  const htmlComplete = mapTabView(baseCtx({
    available: true,
    complete: true,
    destinationNode: null,
    routeFloors: [0, 1],
    transitions: [],
    passedSegments: [],
    remainingSegments: [],
    plannedSegments: []
  }), false);
  assert.doesNotMatch(htmlComplete, /floor-next-badge|data-destination-floor="true"/, 'completed route must not show a 次の作品 floor badge');
  assert.match(htmlComplete, /route-complete-celebration/, 'completed route must display the upgraded gallery celebration card');
  assert.match(htmlComplete, /complete-emblem/, 'completed route celebration card must include the gallery crest emblem');
  assert.match(htmlComplete, /おめでとうございます/, 'completed route celebration card must display a congratulatory message');
}

// Dynamic check: the tutorial demo must never mutate the user's real plan or progress.
{
  const state = {
    appPhase: 'main',
    lang: 'ja',
    tab: 'map',
    planMode: 'preset',
    routeId: 'preset-45',
    selected: 'venus',
    viewed: new Set(['victory']),
    navigation: {currentNodeId: 'work:victory', destinationNodeId: 'work:venus'},
    myPlanIds: ['liberty'],
    routeEdits: {'preset-45': ['victory', 'venus']},
    optionalWorkIds: {'preset-45': ['mona']},
    detailWorkId: 'mona',
    audioSettingsOpen: true,
    hasSeenOnboarding: false,
    hasSeenPlanOnboarding: false,
    onboarding: {active: false, tour: 'demo', step: 0}
  };
  const criticalSnapshot = () => JSON.stringify({
    planMode: state.planMode,
    routeId: state.routeId,
    selected: state.selected,
    viewed: [...state.viewed],
    navigation: state.navigation,
    myPlanIds: state.myPlanIds,
    routeEdits: state.routeEdits,
    optionalWorkIds: state.optionalWorkIds
  });
  const before = criticalSnapshot();
  let persisted = 0;
  let rendered = 0;
  let notice = '';
  const demoWorks = [
    {id: 'mona', title: 'モナ・リザ', floor: 1, wing: 'ドゥノン翼', room: '711', locationPrecision: 'room'},
    {id: 'venus', title: 'ミロのヴィーナス', floor: 0, wing: 'シュリー翼', room: '345', locationPrecision: 'room'}
  ];
  const realNavigationGraph = JSON.parse(await readFile(new URL('../src/navigation-graph.json', import.meta.url), 'utf8'));
  const demoCtx = {
    state,
    appBase: new URL('../', import.meta.url),
    works: demoWorks,
    navigationGraph: realNavigationGraph,
    navigationIndex: indexNavigationGraph(realNavigationGraph),
    artworkImages: {
      venus: {src: 'images/venus.jpg'}
    },
    byId: {
      mona: demoWorks[0],
      venus: demoWorks[1]
    },
    currentPlan: () => ({ids: ['venus', 'mona']}),
    persistState: () => { persisted += 1; },
    render: () => { rendered += 1; },
    setNotice: message => { notice = message; }
  };

  startOnboardingTour(demoCtx);
  assert.equal(criticalSnapshot(), before, 'starting the demo must not mutate real plan or progress state');
  assert.equal(state.onboarding.active, true);
  assert.equal(state.onboarding.step, 0);
  const virtualCtx = createOnboardingDemoContext(demoCtx);
  assert.deepEqual(virtualCtx.currentPlan().ids, ['mona', 'venus'], 'demo context must use isolated 2-work demo plan');
  assert.equal(virtualCtx.state.floor, -2, 'demo must start on level -2');
  assert.match(onboardingDemoBannerMarkup(demoCtx), /data-tour-skip/, 'demo banner must provide skip button');

  let demoHtml = onboardingTourMarkup(demoCtx);
  assert.match(demoHtml, /tour-live-overlay/, 'tour must overlay the real app screen rather than a fake popup');
  assert.doesNotMatch(demoHtml, /tour-demo-map-canvas|tour-demo-work-card/, 'fake popup demo screen must not be rendered');
  assert.match(demoHtml, /data-tour-target="\.map-frame"/);
  assert.match(demoHtml, /data-demo-action="confirm-map"/);
  assert.equal(virtualCtx.state.highlightVerticalAccess, true, 'onboarding floor traversal must highlight route vertical access');
  const demoMapM2 = mapTabView(virtualCtx, false);
  assert.match(demoMapM2, /is-tour-vertical-highlight/, 'demo map must enable vertical access highlight mode');
  assert.match(demoMapM2, /tour-transition-pulse-ring/, 'floor -2 demo map must pulse the route stairs transition marker');
  assert.doesNotMatch(demoMapM2, /data-tour-vertical-pickup="true"/, 'floor -2 demo map must not animate unused elevators or escalators off the route');

  // Step 2: real floor -1 button tap advances to floor -1 map reference step
  state.onboarding.step = 1;
  demoHtml = onboardingTourMarkup(demoCtx);
  assert.match(demoHtml, /data-tour-target="\.floor-tabs button\[data-floor=&quot;-1&quot;\]"/);
  const stepM1Ctx = createOnboardingDemoContext(demoCtx);
  stepM1Ctx.state.floor = -1;
  stepM1Ctx.render();
  assert.equal(state.onboarding.step, 2, 'switching to floor -1 must advance demo to floor -1 map reference step');
  assert.equal(state.onboarding.stage, 'map-m1');
  assert.equal(state.onboarding.demo.floor, -1);

  // Step 3: floor -1 map reference step spotlights .map-frame and animates ONLY route-used vertical access
  demoHtml = onboardingTourMarkup(demoCtx);
  assert.match(demoHtml, /data-tour-target="\.map-frame"/, 'floor -1 step must spotlight the map');
  assert.match(demoHtml, /data-demo-action="confirm-map-m1"/);
  const stepM1MapCtx = createOnboardingDemoContext(demoCtx);
  const demoMapM1 = mapTabView(stepM1MapCtx, false);
  assert.match(demoMapM1, /tour-transition-pulse-ring/, 'floor -1 demo map must pulse the active route transition marker');
  assert.doesNotMatch(demoMapM1, /data-tour-vertical-pickup="true"/, 'when demo route uses stairs on floor -1, unused elevators and escalators must not animate');

  // When elevator-preferred routing uses an elevator on floor -1, ONLY route-used elevators animate (never unused escalators/elevators)
  state.onboarding.demo.preferElevator = true;
  const demoMapM1Ev = mapTabView(createOnboardingDemoContext(demoCtx), false);
  const m1EvPicked = demoMapM1Ev.match(/data-tour-vertical-pickup="true"/g) || [];
  assert.equal(m1EvPicked.length, 2, 'elevator-preferred floor -1 route must animate only its arriving and departing route elevators');
  assert.match(demoMapM1Ev, /data-vertical-link="ev-denon-center-w" data-tour-vertical-pickup="true"/);
  assert.match(demoMapM1Ev, /data-vertical-link="ev-hall-napoleon-east" data-tour-vertical-pickup="true"/);
  assert.doesNotMatch(demoMapM1Ev, /facility-escalator[^"]*is-tour-vertical-pickup/, 'unused Richelieu escalator on floor -1 must not animate');
  state.onboarding.demo.preferElevator = false;

  // Step 4: real floor 0 button tap advances to floor 0 map reference step
  state.onboarding.step = 3;
  state.onboarding.stage = 'floor-to-0';
  demoHtml = onboardingTourMarkup(demoCtx);
  assert.match(demoHtml, /data-tour-target="\.floor-tabs button\[data-floor=&quot;0&quot;\]"/);
  const step0Ctx = createOnboardingDemoContext(demoCtx);
  step0Ctx.state.floor = 0;
  step0Ctx.render();
  assert.equal(state.onboarding.step, 4, 'switching to floor 0 must advance demo to floor 0 map reference step');
  assert.equal(state.onboarding.stage, 'map-0');
  assert.equal(state.onboarding.demo.floor, 0);

  // Step 5: floor 0 map reference step spotlights .map-frame and animates ONLY route-used vertical access
  demoHtml = onboardingTourMarkup(demoCtx);
  assert.match(demoHtml, /data-tour-target="\.map-frame"/, 'floor 0 step must spotlight the map');
  assert.match(demoHtml, /data-demo-action="confirm-map-0"/);
  const step0MapCtx = createOnboardingDemoContext(demoCtx);
  const demoMap0 = mapTabView(step0MapCtx, false);
  assert.match(demoMap0, /tour-transition-pulse-ring/, 'floor 0 demo map must pulse the active route transition marker');
  assert.doesNotMatch(demoMap0, /data-tour-vertical-pickup="true"/, 'when demo route uses stairs on floor 0, unused elevators and escalators must not animate');

  state.onboarding.demo.preferElevator = true;
  const demoMap0Ev = mapTabView(createOnboardingDemoContext(demoCtx), false);
  const f0EvPicked = demoMap0Ev.match(/data-tour-vertical-pickup="true"/g) || [];
  assert.equal(f0EvPicked.length, 1, 'elevator-preferred floor 0 route must animate only the single route-used elevator');
  assert.match(demoMap0Ev, /data-vertical-link="ev-denon-center-w" data-tour-vertical-pickup="true"/);
  state.onboarding.demo.preferElevator = false;

  // Step 6: real floor 1 button tap advances to open-plan step
  state.onboarding.step = 5;
  state.onboarding.stage = 'floor-to-1';
  demoHtml = onboardingTourMarkup(demoCtx);
  assert.match(demoHtml, /data-tour-target="\.floor-tabs button\[data-floor=&quot;1&quot;\]"/);
  const step1Ctx = createOnboardingDemoContext(demoCtx);
  step1Ctx.state.floor = 1;
  step1Ctx.render();
  assert.equal(state.onboarding.step, 6, 'switching to floor 1 must advance demo to open-plan step');
  assert.equal(state.onboarding.demo.floor, 1);

  // Step 7: spotlight bottom Plan tab
  demoHtml = onboardingTourMarkup(demoCtx);
  assert.match(demoHtml, /data-tour-target="\.bottom-tabs button\[data-tab=&quot;plan&quot;\]"/);

  // Step 8: real Mona Lisa play button triggers playback state
  state.onboarding.step = 7;
  state.onboarding.stage = 'play';
  state.onboarding.demo.tab = 'plan';
  demoHtml = onboardingTourMarkup(demoCtx);
  assert.match(demoHtml, /data-tour-target="\[data-quick-play=&quot;mona&quot;\]"/);
  createOnboardingDemoContext(demoCtx).audio.toggleAudio('mona');
  assert.equal(state.onboarding.stage, 'playing');
  assert.equal(state.onboarding.demo.playing, 'mona');
  assert.match(onboardingTourMarkup(demoCtx), /data-tour-target="\.mini-player"/);

  // Step 9: real Next Route button updates the Plan screen to show 2nd work (Venus de Milo) first
  state.onboarding.step = 8;
  state.onboarding.stage = 'next-route';
  demoHtml = onboardingTourMarkup(demoCtx);
  assert.match(demoHtml, /data-tour-target="\.done-quick-cta\[data-toggle-viewed=&quot;mona&quot;\]"/);
  createOnboardingDemoContext(demoCtx).planActions.toggleViewed('mona');
  assert.equal(state.onboarding.step, 9, 'advancing from Mona Lisa must first show the Plan screen updated to artwork 2');
  assert.equal(state.onboarding.stage, 'plan-updated');
  assert.equal(state.onboarding.demo.tab, 'plan', 'demo must stay on the Plan tab so the user sees artwork 2 selected');
  assert.deepEqual(state.onboarding.demo.viewed, ['mona']);
  assert.equal(state.onboarding.demo.selected, 'venus');
  demoHtml = onboardingTourMarkup(demoCtx);
  assert.match(demoHtml, /data-tour-target="\.progress-next-strip"/);
  assert.match(demoHtml, /data-demo-action="show-second-route"/);
  assert.match(demoHtml, /ミロのヴィーナス/);

  // Step 10: transitioning from the updated Plan view displays 2nd work route on real map (floor 0)
  showSecondWorkRouteOnMap(demoCtx);
  assert.equal(state.onboarding.step, 10, 'advancing from the updated Plan step must display 2nd work route and complete step');
  assert.equal(state.onboarding.demo.tab, 'map');
  assert.equal(state.onboarding.demo.floor, 0);
  assert.equal(state.onboarding.demo.selected, 'venus');
  demoHtml = onboardingTourMarkup(demoCtx);
  assert.match(demoHtml, /data-demo-action="complete"/);
  assert.match(demoHtml, /ミロのヴィーナス/);
  assert.match(demoHtml, /操作案内は完了です/);

  // Skipping the walkthrough must ALSO open the 1st artwork destination popup
  finishOnboardingTour(demoCtx, {withLoader: false, goToPlan: false});
  assert.equal(state.firstStopPopupWorkId, 'venus', 'skipping the walkthrough must still open the 1st artwork destination popup');
  assert.match(firstStopPopupMarkup(demoCtx), /class="first-stop-dialog"/, '1st artwork popup must render after skipping onboarding');

  // Re-start and test normal completion as well
  startOnboardingTour(demoCtx);
  persisted = 0;

  // Completion returns to the user's own plan tab without mutating their plan or progress,
  // and surfaces the 1st artwork popup with its photo and destination location.
  finishOnboardingTour(demoCtx, {withLoader: false, goToPlan: true});
  assert.equal(criticalSnapshot(), before, 'finishing the demo must leave real plan and progress state untouched');
  assert.equal(state.tab, 'plan', 'completing the walkthrough must transition to the user plan tab');
  assert.equal(state.firstStopPopupWorkId, 'venus', 'completing the walkthrough must open the 1st artwork destination popup');
  const firstStopHtml = firstStopPopupMarkup(demoCtx);
  assert.match(firstStopHtml, /class="first-stop-dialog"/, '1st artwork popup dialog must render');
  assert.match(firstStopHtml, /images\/venus\.jpg/, '1st artwork popup must display the artwork photo');
  assert.match(firstStopHtml, /ミロのヴィーナス/, '1st artwork popup must show the 1st artwork title');
  assert.match(firstStopHtml, /345室/, '1st artwork popup must show where to head first');
  assert.match(firstStopHtml, /data-first-stop-map="venus"/, '1st artwork popup must offer a direct button to view route on map');
  assert.match(firstStopHtml, /data-first-stop-plan/, '1st artwork popup must offer a button to open plan tab');
  assert.match(css, /\.first-stop-dialog\s*\{[^}]*background:\s*var\(--color-surface\);[^}]*color:\s*var\(--color-ink\)/s, '1st artwork popup must use theme variables so dark mode applies cleanly');
  assert.match(main, /markPlanUpdatedForMapPickup/, 'plan updates must flag 1st artwork pickup when returning to map');
  assert.match(mainEntrySrc, /shouldPickupFirstStop[\s\S]*?state\.pendingFirstStopOnMap[\s\S]*?state\.firstStopPopupWorkId/, 'returning to map tab after plan update must pick up the 1st artwork');
  assert.equal(state.onboarding.active, false);
  assert.equal(state.hasSeenOnboarding, true);
  assert.equal(state.hasSeenPlanOnboarding, true);
  assert.equal(persisted, 1, 'only completion flags should be persisted after the demo');
  assert.ok(rendered >= 2);
}

// Plan completion celebration popup + optional works continuation + 2nd+ route start-point selection
{
  const realWorks = JSON.parse(await readFile(new URL('../src/works.json', import.meta.url), 'utf8'));
  const realRoutes = JSON.parse(await readFile(new URL('../src/routes.json', import.meta.url), 'utf8'));
  const realGraph = JSON.parse(await readFile(new URL('../src/navigation-graph.json', import.meta.url), 'utf8'));
  const navIndex = indexNavigationGraph(realGraph);
  const byId = Object.fromEntries(realWorks.map(w => [w.id, w]));

  const cState = {
    lang: 'ja',
    appPhase: 'main',
    tab: 'plan',
    hasSeenOnboarding: true,
    hasChosenCourse: true,
    planMode: 'preset',
    routeId: 'preset-45',
    minutes: 45,
    customTimedIds: ['venus', 'mona'],
    customTimedMinutes: 45,
    routeEdits: {},
    optionalWorkIds: {'preset-45': ['victory', 'liberty']},
    myPlanIds: [],
    sharedPlan: null,
    viewed: new Set(['venus']),
    selected: 'mona',
    floor: 1,
    preferElevator: false,
    draftMinutes: 45,
    draftCount: 4,
    isPaidUser: true,
    navigation: {
      journeyStartNodeId: 'entrance:pyramid:fm2',
      currentNodeId: 'work:venus',
      destinationNodeId: 'work:mona',
      routeWorkIds: ['venus', 'mona'],
      passedNodeIds: ['entrance:pyramid:fm2', 'work:venus'],
      passedNodeGroups: [['entrance:pyramid:fm2', 'work:venus']],
      routeComplete: false
    },
    onboarding: {active: false, tour: 'demo', step: 0},
    firstStopPopupWorkId: null,
    pendingFirstStopOnMap: false,
    lastCompletedRoute: null,
    planCompletePopup: null,
    courseCreateMode: 'new',
    courseStartMode: 'last-room',
    courseStartNodeId: null,
    courseStartRoomQuery: '',
    courseStartRoomCandidates: [],
    courseStartRoomError: '',
    courseStartCustomLabel: '',
    courseEntry: 'main',
    processedArrivalEvents: new Set(),
    support: {open: false, editing: false, room: '', candidates: [], selectedCandidateId: null, error: ''},
    undo: null
  };

  const cCtx = {
    state: cState,
    works: realWorks,
    routes: realRoutes,
    byId,
    navigationGraph: realGraph,
    navigationIndex: navIndex,
    maxRoutableCount: realWorks.filter(w => w.locationPrecision === 'room' && navIndex.nodes.has(`work:${w.id}`)).length,
    navOptions: () => ({preferElevator: cState.preferElevator, lang: cState.lang}),
    currentPlan: () => {
      const ids = cState.routeEdits['preset-45'] || cState.customTimedIds || [];
      return {
        mode: 'preset',
        id: 'preset-45',
        kind: 'time',
        label: '45分コース',
        minutes: 45,
        ids,
        routableIds: ids.filter(id => navIndex.nodes.has(`work:${id}`)),
        isCustom: false,
        isShared: false
      };
    },
    routableIds: () => cCtx.currentPlan().routableIds,
    optionalIdsFor: plan => (cState.optionalWorkIds[plan.id] || []).filter(id => byId[id]),
    clearProgressNotice: () => {},
    persistState: () => {},
    setNotice: () => {},
    render: () => {}
  };
  const actions = createPlanActions(cCtx);

  // Completing the final artwork triggers celebration popup, gold completed-route map styling, and records 1st route's final room
  actions.toggleViewed('mona');
  assert.equal(cState.navigation.routeComplete, true, 'final toggleViewed must mark routeComplete');
  assert.equal(cState.planCompletePopup?.open, true, 'completing plan must open celebration popup');
  assert.equal(cState.lastCompletedRoute?.lastWorkId, 'mona');
  assert.equal(cState.lastCompletedRoute?.lastNodeId, 'work:mona');
  assert.equal(cState.lastCompletedRoute?.lastRoom, '711');

  const completedMapHtml = mapTabView({
    ...cCtx,
    planWorks: () => cCtx.currentPlan().ids.map(id => byId[id]).filter(Boolean),
    optionalRoutableIds: () => [],
    currentEstimates: () => ({}),
    navigationView: () => ({
      available: true,
      complete: true,
      currentNode: navIndex.nodes.get('work:mona'),
      destinationNode: null,
      passedSegments: [{floor: 1, points: [[550, 386], [620, 410]]}],
      remainingSegments: [],
      transitions: [],
      passedTransitions: [],
      activeRouteFloors: []
    })
  }, false);
  assert.match(completedMapHtml, /class="tab-screen map-screen[^"]*is-route-complete"/, 'completed map screen must receive gold celebration class');
  assert.match(completedMapHtml, /id="floor-map" class="[^"]*is-route-complete/, 'completed SVG map must receive gold route class');
  assert.match(completedMapHtml, /class="route-passed-complete-casing"/, 'completed SVG route must render festive gold casing');
  assert.match(css, /#floor-map\.is-route-complete\s+\.route-passed\s*\{[^}]*stroke:\s*#e2ae34/s, 'completed map route line must be styled in celebratory gold');

  const popupHtml = planCompletePopupMarkup(cCtx);
  assert.match(popupHtml, /class="plan-complete-dialog"/, 'celebration popup dialog must render');
  assert.match(popupHtml, /data-complete-finish/, 'celebration popup must include finish button');
  assert.match(popupHtml, /data-complete-next-route/, 'celebration popup must include unviewed next-route button');
  assert.match(popupHtml, /data-complete-start-optional/, 'celebration popup must include optional-works button');
  assert.match(popupHtml, /711室/, 'celebration popup must display the final room');

  // Opening course select for continuation separates New vs 2nd+ route and shows recommended start points
  actions.openCourseSelectForContinue({preferLastRoom: true});
  assert.equal(cState.appPhase, 'select_time');
  assert.equal(cState.courseCreateMode, 'continue');
  assert.equal(cState.courseStartMode, 'last-room');
  assert.equal(cState.courseStartNodeId, 'work:mona');

  const continueHtml = courseSelectView(cCtx);
  assert.match(continueHtml, /data-course-create-mode="new"/, 'completed course screen must offer New route mode');
  assert.match(continueHtml, /data-course-create-mode="continue"/, 'completed course screen must offer 2nd+ route mode');
  assert.match(continueHtml, /data-course-start-mode="last-room"/, '2nd+ route mode must offer 1st route final room as recommended start');
  assert.match(continueHtml, /data-course-start-mode="entrance"/, '2nd+ route mode must offer Level -2 entrance as recommended start');
  assert.match(continueHtml, /data-course-start-room-input/, '2nd+ route mode must allow choosing another room as start');

  // Building a 2nd route with excludeViewed=true & startNodeId='work:mona' excludes viewed works and starts from room 711 (work:mona)
  actions.chooseTimedCourse(45, 4, {goMap: true, animate: false, excludeViewed: true, startNodeId: 'work:mona'});
  assert.equal(cState.appPhase, 'main');
  assert.equal(cState.navigation.journeyStartNodeId, 'work:mona', '2nd route must start from selected final room node');
  assert.equal(cState.navigation.currentNodeId, 'work:mona', '2nd route currentNodeId must begin at selected start node');
  assert.equal(cState.floor, 1, '2nd route map must open on the start node floor (Level 1)');
  assert.ok(!cState.customTimedIds.includes('mona') && !cState.customTimedIds.includes('venus'), '2nd route must exclude already-viewed works');

  // Starting "If time permits" optional works launches them from the 1st route's final room
  cState.optionalWorkIds['preset-45'] = ['victory', 'liberty'];
  cState.viewed = new Set(['venus', 'mona']);
  const startedOpt = actions.startOptionalWorksRoute({animate: false});
  assert.equal(startedOpt, true, 'starting optional works route must succeed');
  assert.equal(cState.navigation.journeyStartNodeId, 'work:mona', 'optional route must start from the completed route final room');
  assert.deepEqual([...cState.routeEdits['preset-45']].sort(), ['liberty', 'victory'], 'optional works must become the active route');
  assert.equal(cState.optionalWorkIds['preset-45'], undefined, 'promoted optional works must be cleared from optional list');

  // After completing a plan, choosing "Create New" resets viewed works & completed history and reproduces the exact 1st route
  cState.viewed = new Set();
  cState.lastCompletedRoute = null;
  cState.routeEdits = {};
  actions.chooseTimedCourse(45, 4, {goMap: true, animate: false});
  const firstRouteIds = [...cState.customTimedIds];
  assert.equal(firstRouteIds.length, 4, 'first route should contain 4 artworks');

  firstRouteIds.forEach(id => cState.viewed.add(id));
  cState.navigation = {...cState.navigation, routeComplete: true, currentNodeId: `work:${firstRouteIds.at(-1)}`, destinationNodeId: null};
  cState.lastCompletedRoute = {
    planId: 'preset-45',
    completedCount: firstRouteIds.length,
    lastWorkId: firstRouteIds.at(-1),
    lastNodeId: `work:${firstRouteIds.at(-1)}`,
    lastRoom: byId[firstRouteIds.at(-1)]?.room ?? null,
    lastFloor: byId[firstRouteIds.at(-1)]?.floor ?? null,
    lastWing: byId[firstRouteIds.at(-1)]?.wing ?? null,
    completedAt: Date.now()
  };
  actions.openCourseSelectForContinue({preferLastRoom: true});
  cState.courseCreateMode = 'new';
  const freshNewHtml = courseSelectView(cCtx);
  assert.doesNotMatch(freshNewHtml, /data-course-start-mode="last-room"/, 'New route mode must hide 2nd+ start-point picker');

  // Plan edit screen after completion exposes both "Create 2nd+ Route" and "Create New"
  cState.appPhase = 'main';
  cState.planEditOpen = true;
  cState.downloaded = new Set();
  cState.bulkDownload = {active: false, done: 0, total: 0};
  const completedPlanEditHtml = planTabView({
    ...cCtx,
    planWorks: () => cCtx.currentPlan().ids.map(id => byId[id]).filter(Boolean),
    currentEstimates: () => ({}),
    preferredLengthFor: () => 60
  }, false);
  assert.match(completedPlanEditHtml, /data-plan-edit-continue-route/, 'completed plan edit must show 2nd+ route button');
  assert.match(completedPlanEditHtml, /data-plan-edit-new-route/, 'completed plan edit must show Create New button');
  assert.doesNotMatch(completedPlanEditHtml, /data-open-plan-add/, 'completed plan edit must hide add-work button');

  // After plan completion, adding works from audio catalog / plan edit / detail is restricted to "optional" only
  const postCompleteExtra = realWorks.find(w => w.locationPrecision === 'room' && navIndex.nodes.has(`work:${w.id}`) && !firstRouteIds.includes(w.id));
  const postCompleteExtra2 = realWorks.find(w => w.locationPrecision === 'room' && navIndex.nodes.has(`work:${w.id}`) && !firstRouteIds.includes(w.id) && w.id !== postCompleteExtra.id);
  assert.ok(postCompleteExtra && postCompleteExtra2);

  cState.catalogAddWorkId = postCompleteExtra.id;
  const completedCatalogAddHtml = catalogAddSheetMarkup({...cCtx, artworkImages: {}, appBase: new URL('../', import.meta.url)});
  assert.match(completedCatalogAddHtml, /data-catalog-add-mode="route"[^>]*disabled/, 'catalog add sheet must disable route option after plan completion');
  assert.doesNotMatch(completedCatalogAddHtml, /data-catalog-add-mode="optional"[^>]*disabled/, 'catalog add sheet must keep optional option enabled after plan completion');
  cState.catalogAddWorkId = null;

  cState.planEditOpen = false;
  cState.planAddOpen = true;
  cState.planAddMode = null;
  const completedPlanAddChoiceHtml = planTabView({
    ...cCtx,
    planWorks: () => cCtx.currentPlan().ids.map(id => byId[id]).filter(Boolean),
    currentEstimates: () => ({}),
    preferredLengthFor: () => 60
  }, false);
  assert.match(completedPlanAddChoiceHtml, /data-plan-add-mode="route"[^>]*disabled/, 'plan add screen must disable route option after plan completion');
  cState.planAddOpen = false;

  assert.equal(actions.addWorkToActivePlan(postCompleteExtra.id, {animate: false}), false, 'adding to route must be blocked after plan completion');
  assert.equal(actions.addOptionalWorkToActivePlan(postCompleteExtra.id, {animate: false}), true, 'adding to optional works must succeed after plan completion');
  assert.ok((cState.optionalWorkIds['preset-45'] || []).includes(postCompleteExtra.id));
  assert.equal(cState.navigation.routeComplete, true, 'adding optional works after completion must keep completed route state until started');
  // Even after adding 1 optional work, route additions remain blocked because all main plan works are completed
  assert.equal(actions.addWorkToActivePlan(postCompleteExtra2.id, {animate: false}), false, 'route addition must remain blocked even after adding an optional work');
  actions.handleToggleMyPlan(postCompleteExtra2.id);
  assert.ok((cState.optionalWorkIds['preset-45'] || []).includes(postCompleteExtra2.id), 'detail sheet toggle after plan completion must add to optional works');
  const completedPlanListHtml = planTabView({
    ...cCtx,
    artworkImages: {},
    appBase: new URL('../', import.meta.url),
    planWorks: () => cCtx.currentPlan().ids.map(id => byId[id]).filter(Boolean),
    currentEstimates: () => ({}),
    preferredLengthFor: () => 60
  }, false);
  assert.match(completedPlanListHtml, /data-promote-optional="[^"]+"[^>]*disabled/, 'promote-to-route button on optional works must be disabled after plan completion');
  assert.match(completedPlanListHtml, /data-start-optional-route/, 'completed plan list must show start button inside optional works section');
  const lastMainId = firstRouteIds.at(-1);
  assert.ok(completedPlanListHtml.includes(byId[lastMainId].title), 'optional start note must indicate the last artwork of the original plan');

  // Starting optional works from the completed plan list sets the original plan's last artwork as the current location
  const startedFromPlanList = actions.startOptionalWorksRoute({animate: false});
  assert.equal(startedFromPlanList, true, 'starting optional works route from plan list must succeed');
  assert.equal(cState.navigation.journeyStartNodeId, `work:${lastMainId}`, 'optional route must start from the original plan last artwork');
  assert.equal(cState.navigation.currentNodeId, `work:${lastMainId}`, 'current location must be set to the original plan last artwork');
  assert.equal(cState.navigation.routeComplete, false, 'started optional route must become active');
  assert.equal(cState.tab, 'map', 'starting optional route must open the map tab');
  assert.deepEqual([...cState.routeEdits['preset-45']].sort(), [postCompleteExtra.id, postCompleteExtra2.id].sort());
  delete cState.routeEdits['preset-45'];
  delete cState.optionalWorkIds['preset-45'];
  // Restore completed state for subsequent Create New test
  cState.customTimedIds = [...firstRouteIds];
  cState.navigation = {...cState.navigation, routeComplete: true, currentNodeId: `work:${lastMainId}`, destinationNodeId: null};

  cState.planEditOpen = true;
  actions.openCourseSelectForContinue({preferLastRoom: false, mode: 'new'});
  assert.equal(cState.appPhase, 'select_time');
  assert.equal(cState.planEditOpen, false);
  assert.equal(cState.courseCreateMode, 'new');
  assert.equal(cState.courseStartMode, 'entrance');

  actions.chooseTimedCourse(45, 4, {
    goMap: true,
    animate: false,
    excludeViewed: false,
    resetViewed: true,
    startNodeId: 'entrance:pyramid:fm2'
  });
  assert.equal(cState.viewed.size, 0, 'Create New after completion must reset all viewed artworks');
  assert.equal(cState.lastCompletedRoute, null, 'Create New after completion must clear completed route history');
  assert.equal(cState.navigation.routeComplete, false, 'Create New route must start as incomplete');
  assert.equal(cState.navigation.journeyStartNodeId, 'entrance:pyramid:fm2', 'Create New route must start from Pyramid entrance');
  assert.equal(cState.navigation.currentNodeId, 'entrance:pyramid:fm2', 'Create New currentNodeId must reset to Pyramid entrance');
  assert.equal(cState.floor, -2, 'Create New map must start on Level -2');
  assert.deepEqual(cState.customTimedIds, firstRouteIds, 'Create New must reproduce the exact same artworks and order as the 1st route');
  assert.match(courseSource, /resetViewed\s*=\s*hasCompletedHistory && !isContinueMode\(\)/, 'course-select must pass resetViewed when creating a new route after completion');

  // Plan edit screen before completion hides post-completion route creation actions
  cState.planEditOpen = true;
  const incompletePlanEditHtml = planTabView({
    ...cCtx,
    planWorks: () => cCtx.currentPlan().ids.map(id => byId[id]).filter(Boolean),
    currentEstimates: () => ({}),
    preferredLengthFor: () => 60
  }, false);
  assert.doesNotMatch(incompletePlanEditHtml, /data-plan-edit-continue-route/, 'incomplete plan edit must not show 2nd+ route button');
  assert.doesNotMatch(incompletePlanEditHtml, /data-plan-edit-new-route/, 'incomplete plan edit must not show Create New button');
  assert.match(incompletePlanEditHtml, /data-open-plan-add/, 'incomplete plan edit must show add-work button');
}

// Curio character contract: articulated parts, grounded animations, fallback, touchpoint-only placement, SW cache
{
  const requiredParts = ['body', 'armLeft', 'armRight', 'legLeft', 'legRight', 'earCupLeft', 'earCupRight', 'headband', 'eyeLeft', 'eyeRight', 'mouth', 'keyhole'];
  for (const part of requiredParts) {
    assert.ok(CURIO_PARTS.includes(part), `CURIO_PARTS must include ${part}`);
  }
  const requiredAnims = [
    'groundedIdle', 'walk', 'runRight', 'walkIn', 'walkOut', 'stepAndLook', 'turnAround', 'listenGrounded', 'celebrateGrounded',
    'listenToMusic', 'rhythmDance', 'slowTurn',
    'idleFloat', 'gentleSway', 'wave', 'guide', 'tilt', 'listen', 'bow', 'jump', 'blink', 'happy', 'surprised'
  ];
  for (const anim of requiredAnims) {
    assert.ok(CURIO_ANIMATIONS.includes(anim), `CURIO_ANIMATIONS must include ${anim}`);
    const p = evaluateCurioPose(anim, 0.5, {reducedMotion: false});
    const pr = evaluateCurioPose(anim, 0.5, {reducedMotion: true});
    assert.ok(Number.isFinite(p.rootY) && Number.isFinite(pr.rootY), `evaluateCurioPose(${anim}) must produce finite transforms`);
  }
  // Verify grounded contact invariants: idle, listen, listenToMusic never lift feet; walk & rhythmDance keep at least one foot planted
  for (const tSec of [0, 0.25, 0.6, 1.1, 2.3]) {
    const idlePose = evaluateCurioPose('groundedIdle', tSec);
    assert.equal(idlePose.legLeftLift, 0, 'groundedIdle must keep left foot grounded');
    assert.equal(idlePose.legRightLift, 0, 'groundedIdle must keep right foot grounded');
    assert.ok(idlePose.rootY <= 0.001, 'groundedIdle must not float upward');
    const listenPose = evaluateCurioPose('listenGrounded', tSec);
    assert.equal(listenPose.legLeftLift, 0, 'listenGrounded must keep left foot grounded');
    assert.equal(listenPose.legRightLift, 0, 'listenGrounded must keep right foot grounded');
    const musicPose = evaluateCurioPose('listenToMusic', tSec);
    assert.equal(musicPose.legLeftLift, 0, 'listenToMusic must keep left foot grounded');
    assert.equal(musicPose.legRightLift, 0, 'listenToMusic must keep right foot grounded');
    assert.ok(musicPose.rootY <= 0.001, 'listenToMusic must not float upward');
    const walkPose = evaluateCurioPose('walk', tSec);
    assert.ok(walkPose.legLeftLift === 0 || walkPose.legRightLift === 0, 'walk must always keep at least one foot planted on the ground');
    const dancePose = evaluateCurioPose('rhythmDance', tSec);
    assert.ok(dancePose.legLeftLift === 0 || dancePose.legRightLift === 0, 'rhythmDance must always keep at least one foot planted');
    const turnPose = evaluateCurioPose('slowTurn', tSec);
    assert.ok(turnPose.legLeftLift === 0 || turnPose.legRightLift === 0, 'slowTurn must keep feet grounded during rotation');
  }
  const musicMid = evaluateCurioPose('listenToMusic', 0.8);
  assert.ok(musicMid.musicFxLeft > 0 || musicMid.musicFxRight > 0, 'listenToMusic must emit staggered acoustic visual effects');
  const blended = blendCurioPoses(evaluateCurioPose('groundedIdle', 0), evaluateCurioPose('slowTurn', 1.2), 0.5);
  assert.ok(Number.isFinite(blended.rootRotY), 'blendCurioPoses must smoothly interpolate poses');

  // Verify onboarding randomized motion planner guarantees
  const planA = planOnboardingCurioMotions({stepCount: 11, audioSteps: [7], slowTurnCandidates: [0, 2, 4, 9, 10], seed: 42});
  const planA2 = planOnboardingCurioMotions({stepCount: 11, audioSteps: [7], slowTurnCandidates: [0, 2, 4, 9, 10], seed: 42});
  const planB = planOnboardingCurioMotions({stepCount: 11, audioSteps: [7], slowTurnCandidates: [0, 2, 4, 9, 10], seed: 999});
  assert.deepEqual(planA.motions, planA2.motions, 'fixed seed must produce deterministic onboarding motion sequence');
  assert.notDeepEqual(planA.motions, planB.motions, 'different seeds must produce varied onboarding motion sequences');
  for (const requiredNew of CURIO_ONBOARDING_NEW_ANIMATIONS) {
    assert.ok(planA.motions.includes(requiredNew), `onboarding plan must include ${requiredNew} at least once`);
    assert.ok(planB.motions.includes(requiredNew), `onboarding plan B must include ${requiredNew} at least once`);
  }
  assert.equal(planA.motions[7], 'listenToMusic', 'audio-related onboarding step must prioritize listenToMusic');
  for (let i = 1; i < planA.motions.length; i++) {
    assert.notEqual(planA.motions[i], planA.motions[i - 1], 'onboarding motions must never repeat consecutively');
    assert.ok(CURIO_ONBOARDING_POOL.includes(planA.motions[i]), 'onboarding motion must come from allowed pool');
  }

  const svg = curioFallbackSvgMarkup({uid: 'test-curio'});
  assert.match(svg, /data-curio-part="body"[\s\S]*?data-curio-front-features[\s\S]*?data-curio-part="keyhole"/, 'fallback SVG must wrap front face & keyhole for back-view hiding');
  assert.match(svg, /data-music-fx-left[\s\S]*?data-music-fx-right/, 'fallback SVG must include staggered acoustic note effects');
  assert.doesNotMatch(svg, /data-curio-part="body"><path[^>]*stroke=/, 'Curio body silhouette must not have a brown outline stroke');

  const loaderHtml = routeLoaderMarkup({title: 'ルートを編成しています', previewImages: []});
  assert.equal((loaderHtml.match(/data-curio-slot/g) || []).length, 1, 'route loader must render exactly 1 Curio');
  assert.match(loaderHtml, /data-curio-pose="walk"/, 'route loader Curio must use walk animation');

  const curioTourCtx = {
    state: {lang: 'ja', appPhase: 'main', onboarding: {active: true, step: 0, stage: 'location', bounceMode: 'enter', motionSeed: 42}}
  };
  const step0Html = onboardingTourMarkup(curioTourCtx);
  assert.match(step0Html, /tour-popover-with-curio[\s\S]*data-curio-pose="/, 'onboarding step 0 must render Curio beside popover');
  curioTourCtx.state.onboarding.step = 7;
  assert.match(onboardingTourMarkup(curioTourCtx), /data-curio-pose="listenToMusic"/, 'onboarding audio step must prioritize listenToMusic');

  const paywallCtx = {
    state: {
      lang: 'ja',
      selectedBillingPlanId: 'day3',
      paywallModal: {open: true, reason: 'audio', workId: 'mona'},
      passActivateConfirm: {open: true, planId: 'day3', workId: 'mona'}
    },
    byId: {mona: {id: 'mona', title: 'モナ・リザ'}}
  };
  const pwModalHtml = paywallModalMarkup(paywallCtx);
  assert.equal((pwModalHtml.match(/data-curio-slot/g) || []).length, 1, 'paywall modal must render exactly 1 Curio');
  assert.match(pwModalHtml, /data-curio-pose="listenGrounded"/, 'paywall modal Curio must use listenGrounded pose');
  const activateHtml = passActivateConfirmPopupMarkup(paywallCtx);
  assert.match(activateHtml, /data-curio-pose="celebrateGrounded"/, 'pass activation confirmation must use celebrateGrounded pose');

  const completeCtx = {
    state: {lang: 'ja', appPhase: 'main', onboarding: {active: false}, planCompletePopup: {open: true, completedCount: 5}, viewed: new Set(['mona'])},
    byId: {mona: {id: 'mona', title: 'モナ・リザ'}},
    works: [],
    currentPlan: () => ({id: 'route-90', ids: ['mona']})
  };
  const completeHtml = planCompletePopupMarkup(completeCtx);
  assert.equal((completeHtml.match(/data-curio-slot/g) || []).length, 1, 'plan complete popup must render exactly 1 Curio');
  assert.match(completeHtml, /data-curio-pose="celebrateGrounded"/, 'plan complete popup Curio must celebrateGrounded');

  assert.doesNotMatch(workDetailSource, /data-curio-slot/, 'work detail sheet must never permanently show Curio');
  for (const mod of ['curio-animations.js', 'curio-fallback.js', 'curio-webgl.js', 'curio-controller.js']) {
    assert.ok(sw.includes(`./src/curio/${mod}`), `Service Worker SHELL_ASSETS must include ./src/curio/${mod}`);
  }
  for (const token of ['--surface-base', '--surface-raised', '--surface-floating', '--shadow-soft', '--shadow-pressed', '--border-soft', '--highlight-soft', '--radius-card', '--radius-button', '--depth-low', '--depth-medium']) {
    assert.ok(css.includes(token), `update.css must define unified 2.5D/3D design token ${token}`);
  }
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.floor-tabs button:hover/, 'update.css must disable 3D hover/press motion under prefers-reduced-motion');
}

console.log('support and information UI contract: passed');
