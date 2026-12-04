import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {indexNavigationGraph, navigationStateFromRoute, buildNavigationView} from '../src/navigation.js';
import {activePlanMeta, buildTimedRouteWorks, countPaceZones, formatMinutesLabel, moveMyPlanItem, optimizeFloorGroupedWorks, optimizeRemainingWorks, optimizeWorkOrder, paceSummaryFor, planStopEstimates, removeMyPlanItem, routableWorkIds, timeCourseBounds, toggleMyPlan} from '../src/my-plan.js';
import {BILLING_STORAGE_KEY, FREE_AUDIO_WORK_IDS, FREE_DEFAULT_MINUTES, createBillingService} from '../src/app/billing.js';
import {createAppStore, INITIAL_MAP_FLOOR, STORAGE_KEY} from '../src/app/state.js';
import {createPlanActions} from '../src/app/plan-actions.js';
import {planTabView} from '../src/views/plan-tab.js';
import {audioRowsMarkup, catalogAddSheetMarkup} from '../src/views/audio-tab.js';
import {courseSelectView} from '../src/views/course-select.js';
import {paywallModalMarkup, paywallView, uatBarMarkup} from '../src/views/paywall.js';

const graph = JSON.parse(await readFile(new URL('../src/navigation-graph.json', import.meta.url), 'utf8'));
const routes = JSON.parse(await readFile(new URL('../src/routes.json', import.meta.url), 'utf8'));
const index = indexNavigationGraph(graph);

let list = [];
let res = toggleMyPlan(list, 'mona');
assert.equal(res.added, true);
assert.deepEqual(res.ids, ['mona']);

res = toggleMyPlan(res.ids, 'catalog-0001');
assert.deepEqual(res.ids, ['mona', 'catalog-0001']);

res = toggleMyPlan(res.ids, 'catalog-0010');
assert.deepEqual(res.ids, ['mona', 'catalog-0001', 'catalog-0010']);

const movedUp = moveMyPlanItem(res.ids, 'catalog-0001', -1);
assert.deepEqual(movedUp, ['catalog-0001', 'mona', 'catalog-0010']);

const movedClamp = moveMyPlanItem(movedUp, 'catalog-0001', -1);
assert.deepEqual(movedClamp, ['catalog-0001', 'mona', 'catalog-0010']);

const routable = routableWorkIds(index, movedUp);
assert.deepEqual(routable, ['catalog-0001', 'mona'], 'off-view or unmapped works are excluded from map routing while kept in the plan list');

const meta = activePlanMeta({
  planMode: 'myplan',
  minutes: 90,
  routes,
  myPlanIds: movedUp,
  navigationIndex: index,
  duration: 40
});
assert.equal(meta.isCustom, true);
assert.equal(meta.ids.length, 3);
assert.deepEqual(meta.routableIds, ['catalog-0001', 'mona']);
assert.ok(meta.estimatedMinutes > 0);

const navState = navigationStateFromRoute(index, meta.routableIds);
const navView = buildNavigationView(index, navState);
assert.equal(navView.available, true, 'custom my-plan must generate a valid route from the entrance');
assert.equal(navView.destinationNode.workId, 'catalog-0001');
assert.ok(navView.plannedSegments.length > 0, 'subsequent custom plan legs must render');

const removed = removeMyPlanItem(movedUp, 'mona');
assert.deepEqual(removed, ['catalog-0001', 'catalog-0010']);

assert.equal(formatMinutesLabel(45), '45分');
assert.equal(formatMinutesLabel(12.5), '12.5分');

const estimates = planStopEstimates(meta, index, {preferElevator: false});
assert.equal(Object.keys(estimates).length, meta.ids.length);
let prevElapsed = 0;
for (const id of meta.ids) {
  const est = estimates[id];
  assert.ok(est && est.elapsedMinutes > prevElapsed, `elapsedMinutes must increase for ${id}`);
  assert.match(est.elapsedLabel, /^ここまで 約/, `elapsedLabel must be formatted for ${id}`);
  prevElapsed = est.elapsedMinutes;
}

const presetMeta = activePlanMeta({
  planMode: 'preset',
  minutes: 90,
  routes,
  myPlanIds: [],
  navigationIndex: index,
  duration: 40
});
const presetEst = planStopEstimates(presetMeta, index, {preferElevator: true});
assert.equal(Object.keys(presetEst).length, presetMeta.ids.length);
assert.ok(presetEst[presetMeta.ids.at(-1)].elapsedMinutes > 0);

const jumbled = ['lacemaker', 'mona', 'marly', 'venus', 'catalog-0003', 'catalog-0010'];
const opt = optimizeWorkOrder(index, jumbled, {preferElevator: false});
assert.equal(opt.ids.length, jumbled.length, 'optimizer must keep every work including unmapped ones');
assert.equal(opt.ids.at(-1), 'catalog-0010', 'unmapped works should remain at the end');
assert.equal(opt.changed, true, 'jumbled multi-floor order should be reordered');
assert.ok(opt.afterCost < opt.beforeCost, 'optimized route must have strictly lower cost');
assert.ok(opt.savedPercent > 0, 'savedPercent should be positive when cost improves');
const monaPos = opt.ids.indexOf('mona');
const canaPos = opt.ids.indexOf('catalog-0003');
assert.equal(Math.abs(monaPos - canaPos), 1, 'same-room works (room 711) must stay adjacent');
const optAgain = optimizeWorkOrder(index, opt.ids, {preferElevator: false});
assert.equal(optAgain.afterCost, opt.afterCost, 'optimizing an already optimal list must preserve optimal cost');

const optElev = optimizeWorkOrder(index, jumbled, {preferElevator: true});
assert.equal(optElev.ids.length, jumbled.length);
assert.ok(optElev.afterCost <= optElev.beforeCost, 'elevator-priority optimizer must not worsen cost');

const works = JSON.parse(await readFile(new URL('../src/works.json', import.meta.url), 'utf8'));
const b90 = timeCourseBounds(90, 100);
assert.equal(b90.recommended, 8);
assert.equal(b90.max, 14);
assert.deepEqual(countPaceZones(b90), [
  {key: 'easy', min: 3, max: 6},
  {key: 'standard', min: 7, max: 9},
  {key: 'hard', min: 10, max: 14}
]);
const b180 = timeCourseBounds(180, 100);
assert.equal(b180.recommended, 18);
assert.equal(b180.max, 32);
assert.equal(paceSummaryFor(90, 8, b90).key, 'recommended');
assert.equal(paceSummaryFor(90, 14, b90).key, 'limit');
assert.equal(paceSummaryFor(90, 4, b90).key, 'relaxed');

const customTimed = buildTimedRouteWorks(works, index, {minutes: 120, count: 16, preferElevator: false});
assert.equal(customTimed.ids.length, 16, 'timed route builder must return requested work count');
assert.ok(customTimed.ids.includes('mona'), 'timed route must prioritize 超有名 works like Mona Lisa');
const timedMeta = activePlanMeta({
  planMode: 'preset',
  routeId: 'preset-120',
  minutes: 120,
  routes,
  myPlanIds: [],
  navigationIndex: index,
  customTimedIds: customTimed.ids,
  customTimedMinutes: 120
});
assert.equal(timedMeta.ids.length, 16);
assert.match(timedMeta.label, /120分コース：16作品/);

const theme = routes.find(route => route.kind === 'theme');
const extraWork = works.find(work => index.nodes.has(`work:${work.id}`) && !theme.ids.includes(work.id) && !routes.find(route => route.id === 'preset-90').ids.includes(work.id));
const optionalWork = works.find(work => index.nodes.has(`work:${work.id}`) && !theme.ids.includes(work.id) && work.id !== extraWork.id);
const unmappedWork = works.find(work => !index.nodes.has(`work:${work.id}`) && !theme.ids.includes(work.id));
const saved = new Map();
globalThis.localStorage = {getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value)};
const store = createAppStore({
  works, routes, byId: Object.fromEntries(works.map(work => [work.id, work])),
  worksByFloorRoom: new Map(), navigationIndex: index,
  persistedBoot: {routeId: theme.id, planMode: 'preset', hasChosenCourse: true, lang: 'ja'},
  skipSplashImmediate: true, appBase: new URL('../', import.meta.url)
});
const ctx = {...store, works, routes, byId: Object.fromEntries(works.map(work => [work.id, work])), navigationIndex: index, clearProgressNotice() {}, setNotice() {}, render() {}};
const actions = createPlanActions(ctx);
assert.equal(actions.addWorkToActivePlan(extraWork.id), true);
assert.deepEqual(new Set(ctx.currentPlan().ids), new Set([...theme.ids, extraWork.id]), 'adding a work must retain the whole theme plan');
assert.deepEqual(ctx.currentPlan().ids, optimizeWorkOrder(index, [...theme.ids, extraWork.id]).ids, 'the complete theme plan must be reordered');
assert.equal(ctx.currentPlan().subtitle, '追加した作品を含むルート', 'edited plans must not retain stale theme descriptions');
assert.equal(actions.addWorkToActivePlan(extraWork.id), false, 'duplicate additions must be ignored');
assert.deepEqual(JSON.parse(saved.get(STORAGE_KEY)).routeEdits[theme.id], ctx.currentPlan().ids, 'edited routes must persist');
store.state.routeId = 'preset-90';
assert.equal(actions.addWorkToActivePlan(extraWork.id), true);
assert.equal(store.state.routeEdits[theme.id].length, theme.ids.length + 1, 'switching courses must preserve previous edits');
assert.deepEqual(ctx.currentPlan().ids, store.state.routeEdits['preset-90'], 'time course edits must appear in the active plan');
assert.ok(ctx.currentPlan().estimatedMinutes > presetMeta.estimatedMinutes, 'added works must increase the time estimate');
store.state.routeId = theme.id;
assert.deepEqual(ctx.currentPlan().ids, store.state.routeEdits[theme.id], 'returning to a course must restore its edited order');
const routeBeforeOptional = [...ctx.currentPlan().ids];
const estimateBeforeOptional = ctx.currentPlan().estimatedMinutes;
assert.equal(actions.addOptionalWorkToActivePlan(optionalWork.id), true);
assert.equal(actions.addOptionalWorkToActivePlan(optionalWork.id), false, 'duplicate optional works must be ignored');
assert.deepEqual(ctx.currentPlan().ids, routeBeforeOptional, 'optional work must not change the guided route');
assert.equal(ctx.currentPlan().estimatedMinutes, estimateBeforeOptional, 'optional work must not change the time estimate');
assert.deepEqual(store.state.optionalWorkIds[theme.id], [optionalWork.id]);
assert.equal(ctx.routableIds().at(-1), optionalWork.id, 'optional mapped work must be appended at the very end of routableIds');
const extraOptionalCandidates = works
  .filter(w => index.nodes.has(`work:${w.id}`) && !ctx.currentPlan().ids.includes(w.id) && w.id !== optionalWork.id)
  .slice(0, 3);
assert.equal(actions.addOptionalWorksToActivePlan(extraOptionalCandidates.map(w => w.id)), true, 'multiple optional works can be added');
const lastMainRoutable = ctx.currentPlan().routableIds.at(-1);
const expectedOptionalOrder = optimizeFloorGroupedWorks(
  index,
  [optionalWork.id, ...extraOptionalCandidates.map(w => w.id)],
  store.state.viewed,
  {preferElevator: store.state.preferElevator, startNodeId: `work:${lastMainRoutable}`}
).ids;
assert.deepEqual(store.state.optionalWorkIds[theme.id], expectedOptionalOrder, 'multiple optional works must be floor-grouped and optimized within each floor starting from the end of the main plan');
// Verify explicit 1F -> 2F -> 0F one-way exit-bound floor order (same floor -> upper asc -> lower desc)
const floor0SampleA = works.find(w => w.floor === 0 && index.nodes.has(`work:${w.id}`) && w.room === '403') || works.find(w => w.floor === 0 && index.nodes.has(`work:${w.id}`));
const floor0SampleB = works.find(w => w.floor === 0 && index.nodes.has(`work:${w.id}`) && w.id !== floor0SampleA.id);
const floor1Sample = works.find(w => w.floor === 1 && index.nodes.has(`work:${w.id}`) && w.id !== 'mona');
const floor2Sample = works.find(w => w.floor === 2 && index.nodes.has(`work:${w.id}`));
const groupedOptional = optimizeFloorGroupedWorks(
  index,
  [floor0SampleA.id, floor2Sample.id, floor0SampleB.id, floor1Sample.id],
  new Set(),
  {preferElevator: false, startNodeId: 'work:mona'}
).ids;
const groupedFloors = groupedOptional.map(id => index.nodes.get(`work:${id}`).floor);
assert.deepEqual(groupedFloors, [1, 2, 0, 0], 'optional works starting from 1F must visit 1F -> 2F -> 0F without bouncing between floors');
assert.deepEqual(ctx.routableIds().slice(-expectedOptionalOrder.length), expectedOptionalOrder, 'optimized optional works must follow the end of the main plan in routableIds');
const planHtmlWithOptional = planTabView({...ctx, artworkImages: {}, appBase: new URL('../', import.meta.url)}, false);
assert.match(planHtmlWithOptional, /data-promote-optional/, 'optional work must appear below the route');
assert.match(planHtmlWithOptional, /plan-optional-divider/, 'optional section must be clearly visually separated from the main plan');
assert.match(planHtmlWithOptional, /plan-card is-optional/, 'optional cards must have distinct styling from main plan cards');
assert.equal([...planHtmlWithOptional.matchAll(/data-toggle-viewed=/g)].length, 1, 'only the top next-work pickup may advance viewed progress');
assert.match(planHtmlWithOptional, /class="done-quick-cta"[^>]*data-toggle-viewed[^>]*>次のルートに進む<\/button>/, 'the top pickup action must use the next-route label');
const mainPlanCardsHtml = planHtmlWithOptional.slice(planHtmlWithOptional.indexOf('<ol class="plan-list">'), planHtmlWithOptional.indexOf('plan-optional-divider'));
assert.doesNotMatch(mainPlanCardsHtml, /data-toggle-viewed/, 'main plan cards must not render a duplicate done action');
assert.match(mainPlanCardsHtml, /plan-card-action-row[\s\S]*?(?:data-quick-play|is-audio-preparing)[\s\S]*?data-show-map[\s\S]*?data-remove-plan-work/, 'main plan card actions must keep play/preparing, map, and remove in one equal-width row');
assert.doesNotMatch(planHtmlWithOptional, /status-pill optional/, 'optional cards must not repeat the redundant optional badge inside the optional section');
const optionalSectionHtml = planHtmlWithOptional.slice(planHtmlWithOptional.indexOf('plan-optional-list'));
assert.match(optionalSectionHtml, /<span class="status-pill(?:\s+(?:dest|done))?">/, 'optional cards must always render a single-line status pill matching main plan cards');
assert.doesNotMatch(optionalSectionHtml, /data-toggle-viewed/, 'optional cards must not render a duplicate done action');
assert.match(optionalSectionHtml, /plan-card-actions is-optional-actions[\s\S]*?plan-card-action-row[\s\S]*?(?:data-quick-play|is-audio-preparing)[\s\S]*?data-show-map[\s\S]*?<\/div>\s*<div class="plan-card-action-row">[\s\S]*?data-promote-optional[\s\S]*?data-remove-optional/, 'optional card buttons must stay fixed in a 2-row layout (top: play/preparing and map, bottom: promote/remove)');
for (const w of extraOptionalCandidates) {
  assert.equal(actions.removeOptionalWorkFromActivePlan(w.id), true);
}
assert.deepEqual(store.state.optionalWorkIds[theme.id], [optionalWork.id]);
store.state.routeId = 'preset-90';
assert.ok(!planTabView({...ctx, artworkImages: {}, appBase: new URL('../', import.meta.url)}, false).includes('data-promote-optional'), 'optional works must stay with their course');
store.state.routeId = theme.id;
assert.equal(actions.addWorkToActivePlan(optionalWork.id), true, 'optional work can be promoted into the route');
assert.ok(ctx.currentPlan().ids.includes(optionalWork.id));
assert.deepEqual(store.state.optionalWorkIds[theme.id], []);
assert.equal(actions.addOptionalWorkToActivePlan(unmappedWork.id), true, 'unmapped works can be saved as optional');
assert.equal(actions.removeOptionalWorkFromActivePlan(unmappedWork.id), true);
assert.equal(actions.removeOptionalWorkFromActivePlan(unmappedWork.id), false);
assert.equal(actions.addOptionalWorkToActivePlan(unmappedWork.id), true);
store.state.planAddOpen = true;
ctx.artworkImages = {};
ctx.appBase = new URL('../', import.meta.url);
const choice = planTabView(ctx, false);
assert.match(choice, /data-plan-add-mode="route"/);
assert.match(choice, /data-plan-add-mode="optional"/);
store.state.planAddMode = 'route';
const picker = planTabView(ctx, false);
assert.match(picker, /data-add-route-work=/, 'the plan must show selectable mapped works');
assert.ok(!picker.includes(`data-add-route-work="${extraWork.id}"`), 'works already in the plan must be hidden');
assert.ok(!picker.includes(`data-add-route-work="${unmappedWork.id}"`), 'unmapped works must not be offered for the route');
store.state.planAddMode = 'optional';
const optionalPicker = planTabView(ctx, false);
assert.ok(!optionalPicker.includes(`data-add-optional-work="${unmappedWork.id}"`), 'saved optional works must be hidden');
assert.match(optionalPicker, /data-add-optional-work=/);
store.state.planAddOpen = false;
assert.match(planTabView(ctx, false), /data-open-plan-edit/, 'edited theme plans must show plan edit screen button');
store.state.planEditOpen = true;
assert.match(planTabView(ctx, false), /data-open-plan-add/, 'plan edit screen for edited theme plans must keep an add-work control');
store.state.planEditOpen = false;
assert.match(planTabView(ctx, false), /data-remove-plan-work=/, 'plan list cards must expose a remove button for editable plans');
const countBeforeRemove = ctx.currentPlan().ids.length;
assert.equal(actions.removeWorkFromActivePlan(extraWork.id), true, 'removing a work from an editable preset/theme plan must succeed');
assert.equal(ctx.currentPlan().ids.length, countBeforeRemove - 1, 'removed work must be excluded from active plan');
assert.ok(!ctx.currentPlan().ids.includes(extraWork.id), 'removed work id must no longer appear in plan');
assert.equal(actions.removeWorkFromActivePlan(extraWork.id), false, 'removing an absent work must return false');
assert.equal(actions.addWorkToActivePlan(extraWork.id), true, 're-adding removed work must work');
const restoredStore = createAppStore({
  works, routes, byId: ctx.byId, worksByFloorRoom: new Map(), navigationIndex: index,
  persistedBoot: JSON.parse(saved.get(STORAGE_KEY)), skipSplashImmediate: true,
  appBase: new URL('../', import.meta.url)
});
assert.equal(restoredStore.state.floor, INITIAL_MAP_FLOOR, 'each app session must initially open the map on floor -2 even when another floor was persisted');
restoredStore.state.routeId = theme.id;
assert.deepEqual(restoredStore.currentPlan().ids, store.state.routeEdits[theme.id], 'edited routes must survive app reload');
assert.deepEqual(restoredStore.state.optionalWorkIds[theme.id], [unmappedWork.id], 'optional works must survive app reload');
store.state.planMode = 'myplan';
store.state.myPlanIds = [unmappedWork.id, 'mona'];
const myPlanBefore = [...store.state.myPlanIds];
store.state.planEditOpen = true;
assert.match(planTabView(ctx, false), /data-open-plan-add/, 'my plan edit screen must offer the same add flow');
store.state.planEditOpen = false;
assert.equal(actions.addWorkToActivePlan(extraWork.id), true);
assert.deepEqual(store.state.myPlanIds, optimizeWorkOrder(index, [...myPlanBefore, extraWork.id]).ids, 'my plan additions must be optimized instead of appended');
assert.ok(!store.state.navigation.routeWorkIds.includes(unmappedWork.id), 'unmapped saved works must not become navigation stops');
assert.equal(actions.addOptionalWorkToActivePlan(optionalWork.id), true);
assert.deepEqual(store.state.optionalWorkIds.myplan, [optionalWork.id]);
// Incremental optimization keeps already-viewed works in place and optimizes remaining stops
const remOpt = optimizeRemainingWorks(index, ['venus', 'lacemaker', 'mona', 'marly', 'catalog-0003'], new Set(['venus']), {preferElevator: false});
assert.equal(remOpt.ids[0], 'venus', 'viewed work must stay at front');
assert.equal(remOpt.ids.length, 5);
const remMonaPos = remOpt.ids.indexOf('mona');
const remCanaPos = remOpt.ids.indexOf('catalog-0003');
assert.equal(Math.abs(remMonaPos - remCanaPos), 1, 'remaining same-room works must stay grouped after optimization');

// Batch multi-select add, shared-plan protection, and entrance floor (-2) start
const batchCandidates = works.filter(w => index.nodes.has(`work:${w.id}`) && !store.state.myPlanIds.includes(w.id)).slice(0, 2);
assert.equal(batchCandidates.length, 2);
assert.equal(actions.addWorksToActivePlan(batchCandidates.map(w => w.id)), true, 'batch route add must succeed');
for (const w of batchCandidates) {
  assert.ok(store.state.myPlanIds.includes(w.id), 'each batch-added work must appear in myPlanIds');
}
store.state.sharedPlan = {title: 'Friend', ids: ['mona', 'venus']};
store.state.planMode = 'shared';
const routeEditsBeforeShared = JSON.stringify(store.state.routeEdits);
assert.equal(actions.addWorksToActivePlan([extraWork.id]), false, 'batch add must be rejected while viewing shared plan');
assert.equal(JSON.stringify(store.state.routeEdits), routeEditsBeforeShared, 'shared plan guard must not corrupt routeEdits');
store.state.planEditOpen = true;
assert.ok(!planTabView(ctx, false).includes('data-open-plan-add'), 'shared plan edit screen must hide add-work button');
store.state.planEditOpen = false;
assert.ok(!planTabView(ctx, false).includes('data-remove-plan-work'), 'shared plan view must hide remove-work button');
assert.equal(actions.removeWorkFromActivePlan('mona'), false, 'removing a work must be rejected while viewing shared plan');
globalThis.window = {scrollTo() {}};
actions.choosePresetCourse('preset-90', {goMap: true, animate: false});
assert.equal(store.state.floor, -2, 'starting a preset course must open the map at entrance floor (-2)');
  actions.chooseTimedCourse(120, 12, {goMap: true, animate: false});
  assert.equal(store.state.floor, -2, 'starting a timed course must open the map at entrance floor (-2)');
  assert.equal(store.state.minutes, 120, 'without billing restrictions attached, existing 90–180 min core logic runs untouched');
  assert.equal(store.state.customTimedIds.length, 12, 'core timed route builder must preserve requested count');

// BillingService (one-time purchase) & UAT entitlement gating verification
{
  const billingStorageMap = new Map();
  const mockStorage = {
    getItem: key => billingStorageMap.get(key) ?? null,
    setItem: (key, value) => billingStorageMap.set(key, value),
    removeItem: key => billingStorageMap.delete(key)
  };
  const billing = createBillingService({storage: mockStorage});
  assert.equal(billing.isPaidUser(), false, 'billing must default to free user');
  assert.equal(billing.canUseDuration(45), true);
  for (const m of [90, 120, 150, 180]) {
    assert.equal(billing.canUseDuration(m), false, `free user must not use ${m}-min course`);
  }
  assert.deepEqual([...FREE_AUDIO_WORK_IDS], ['mona', 'victory', 'venus']);
  for (const freeId of ['mona', 'victory', 'venus']) {
    assert.equal(billing.canPlayAudio(freeId), true, `free user must be able to play ${freeId}`);
  }
  for (const lockedId of ['catalog-0001', 'lacemaker', 'marly']) {
    assert.equal(billing.canPlayAudio(lockedId), false, `free user must be blocked from playing ${lockedId}`);
  }
  assert.equal(billing.canCustomizePlan(), false);
  assert.equal(billing.canCreateCustomPlan(), false);
  assert.equal(billing.canUseThemeCourse(), false);

  const openedModals = [];
  const billedCtx = {
    ...ctx,
    iconUrl: './icons/icon-192.png',
    billing,
    openPaywallModal(payload) {
      openedModals.push(payload);
      store.state.paywallModal = {open: true, reason: payload.reason || 'general', workId: payload.workId || null};
    }
  };
  const billedActions = createPlanActions(billedCtx);

  // Free course UI: 90–180 min cards are black-inverted (.is-locked-dark) and clickable (NOT disabled)
  const freeCourseHtml = courseSelectView(billedCtx);
  assert.match(freeCourseHtml, /data-pick-minutes="45"[^>]*aria-pressed="true"(?![^>]*disabled)/, 'free tier must select 45-min course');
  for (const m of [90, 120, 150, 180]) {
    const match = freeCourseHtml.match(new RegExp(`<button[^>]*data-pick-minutes="${m}"[^>]*>`));
    assert.ok(match, `${m}-min button must exist`);
    assert.match(match[0], /is-locked-dark/, `${m}-min button must have black-inverted locked class`);
    assert.doesNotMatch(match[0], /\bdisabled\b/, `${m}-min button must stay clickable (not disabled) so tapping opens paywall modal`);
  }
  assert.match(freeCourseHtml, /min="3" max="5"/, 'free tier slider must restrict count to 3..5');
  assert.match(freeCourseHtml, /class="theme-course-card course-custom-card[^"]*is-locked-feature"[^>]*data-choose-myplan/, 'My Plan card must be marked locked for free users');

  // Free user attempting timed 120 min falls back safely to 45 min (3..5 works)
  billedActions.chooseTimedCourse(120, 12, {goMap: false, animate: false});
  assert.equal(store.state.minutes, FREE_DEFAULT_MINUTES);
  assert.ok(store.state.customTimedIds.length >= 3 && store.state.customTimedIds.length <= 5);

  // Free user attempting customization or My Plan opens paywall modal without mutating state
  const planCountBefore = ctx.currentPlan().ids.length;
  assert.equal(billedActions.addWorkToActivePlan(extraWork.id, {animate: false}), false);
  assert.equal(ctx.currentPlan().ids.length, planCountBefore);
  assert.equal(openedModals.at(-1)?.reason, 'customize');

  billedActions.chooseMyPlan({goMap: false, animate: false});
  assert.equal(openedModals.at(-1)?.reason, 'myplan');

  // Paywall screen, modal, and persistent UAT bar markup checks
  const paywallScreenHtml = paywallView(billedCtx);
  assert.match(paywallScreenHtml, /data-uat-purchase/, 'paywall screen must provide UAT purchase button');
  assert.match(paywallScreenHtml, /data-continue-free/, 'paywall screen must provide continue-free button');
  store.state.paywallModal = {open: true, reason: 'audio', workId: 'lacemaker'};
  const modalHtml = paywallModalMarkup(billedCtx);
  assert.match(modalHtml, /data-uat-purchase-modal/, 'paywall modal must provide UAT purchase button');
  assert.match(modalHtml, /レースを編む女/, 'audio paywall modal should mention the locked artwork title');
  const uatFreeHtml = uatBarMarkup(billedCtx);
  assert.match(uatFreeHtml, /無料版/, 'UAT bar must indicate Free status');
  assert.match(uatFreeHtml, /data-uat-reset/, 'UAT bar must provide reset button');

  // Audio catalog & 45-min dynamic plan audio unlocking (3 / 4 / 5 selected works all unlocked; non-plan works locked)
  billing.setFreePlanWorkIdsProvider(() => {
    if (store.state.planMode !== 'preset') return [];
    const active = store.currentPlan();
    if (!active || active.kind === 'theme' || Number(active.minutes || store.state.minutes) !== FREE_DEFAULT_MINUTES) return [];
    return active.ids;
  });
  for (const targetCount of [3, 4, 5]) {
    billedActions.chooseTimedCourse(45, targetCount, {goMap: false, animate: false});
    const activeIds = store.currentPlan().ids;
    assert.equal(activeIds.length, targetCount, `free 45-min plan must contain ${targetCount} works`);
    for (const id of activeIds) {
      assert.equal(billing.canPlayAudio(id), true, `free 45-min (${targetCount} works) must unlock audio for included work ${id}`);
    }
    const outsideWork = works.find(w => !activeIds.includes(w.id));
    assert.equal(billing.canPlayAudio(outsideWork.id), false, `free 45-min (${targetCount} works) must lock audio for non-plan work ${outsideWork.id}`);
    const lastIncludedWork = works.find(w => w.id === activeIds.at(-1));
    const sampleAudioHtml = audioRowsMarkup({...billedCtx, preferredLengthFor: () => 60, hasAudioFor: () => true}, [lastIncludedWork, outsideWork]);
    assert.match(sampleAudioHtml, new RegExp(`class="play-btn\\s*"[^>]*data-audio-play="${lastIncludedWork.id}"`), `included work (${lastIncludedWork.id}) must render unlocked play button`);
    assert.match(sampleAudioHtml, new RegExp(`class="play-btn[^"]*is-audio-locked"[^>]*data-audio-play="${outsideWork.id}"`), `non-plan work (${outsideWork.id}) must render locked play button`);
  }
  billing.setFreePlanWorkIdsProvider(null);

  // UAT purchase immediately unlocks all entitlements and persists across reload
  const purchaseRes = await billing.purchaseOneTimePass({mode: 'uat'});
  assert.equal(purchaseRes.ok, true);
  assert.equal(billing.isPaidUser(), true);
  assert.equal(JSON.parse(billingStorageMap.get(BILLING_STORAGE_KEY)).isPaidUser, true);
  const reloadedBilling = createBillingService({storage: mockStorage});
  assert.equal(reloadedBilling.isPaidUser(), true, 'paid status must persist via localStorage');
  for (const m of [45, 90, 120, 150, 180]) assert.equal(billing.canUseDuration(m), true);
  assert.equal(billing.canPlayAudio('lacemaker'), true);
  assert.equal(billing.canCustomizePlan(), true);
  assert.equal(billing.canCreateCustomPlan(), true);
  assert.equal(billing.canUseThemeCourse(), true);

  const paidCourseHtml = courseSelectView(billedCtx);
  assert.doesNotMatch(paidCourseHtml, /is-locked-dark/, 'paid user must see all duration buttons unlocked');
  const uatPaidHtml = uatBarMarkup(billedCtx);
  assert.match(uatPaidHtml, /有料版/, 'UAT bar must reflect Paid status immediately');

  // Paid user can use existing 90–180 min core logic unrestricted
  billedActions.chooseTimedCourse(120, 12, {goMap: false, animate: false});
  assert.equal(store.state.minutes, 120);
  assert.equal(store.state.customTimedIds.length, 12);

  // UAT reset reverts cleanly to free
  billing.resetToFree();
  assert.equal(billing.isPaidUser(), false);
  assert.equal(billing.canUseDuration(90), false);
  assert.equal(billing.canPlayAudio('lacemaker'), false);
  assert.equal(billing.canPlayAudio('venus'), true);
  store.state.paywallModal = {open: false, reason: 'general', workId: null};
}

// Audio catalog "+ 追加" must offer route/optional choice for the active course without overwriting with My Plan
actions.choosePresetCourse('preset-90', {goMap: false, animate: false});
const myPlanBeforeCatalogAdd = [...store.state.myPlanIds];
const catalogCandidate = works.find(w => index.nodes.has(`work:${w.id}`) && !ctx.currentPlan().ids.includes(w.id));
assert.ok(catalogCandidate, 'need a mapped work outside preset-90 for catalog add test');
const audioRowHtml = audioRowsMarkup({...ctx, preferredLengthFor: () => 60}, [catalogCandidate]);
assert.match(audioRowHtml, /data-catalog-add-work=/, 'audio catalog cards must open the route/optional choice sheet instead of forcing My Plan');
assert.doesNotMatch(audioRowHtml, /data-toggle-myplan=/, 'audio catalog cards must not directly toggle myPlanIds');
store.state.catalogAddWorkId = catalogCandidate.id;
const addSheetHtml = catalogAddSheetMarkup(ctx);
assert.match(addSheetHtml, /data-catalog-add-mode="route"/, 'catalog add sheet must offer adding to the active route');
assert.match(addSheetHtml, /data-catalog-add-mode="optional"/, 'catalog add sheet must offer adding to optional works');
assert.equal(actions.addOptionalWorkToActivePlan(catalogCandidate.id, {animate: false}), true);
assert.equal(store.state.planMode, 'preset', 'adding an optional work from catalog must NOT switch planMode to myplan');
assert.equal(store.state.routeId, 'preset-90', 'active preset course must remain selected');
assert.deepEqual(store.state.myPlanIds, myPlanBeforeCatalogAdd, 'preset course catalog add must not mutate myPlanIds');
assert.ok((store.state.optionalWorkIds['preset-90'] || []).includes(catalogCandidate.id), 'optional work must be attached to preset-90');
assert.equal(actions.addWorkToActivePlan(catalogCandidate.id, {animate: false}), true);
assert.equal(store.state.planMode, 'preset', 'adding to route from catalog must NOT switch planMode to myplan');
assert.ok(ctx.currentPlan().ids.includes(catalogCandidate.id), 'work must be included in preset-90 route');
store.state.catalogAddWorkId = null;

// Map toolbar route stepping (next route & previous route)
actions.choosePresetCourse('preset-45', {goMap: false, animate: false});
store.state.viewed = new Set();
const firstLegId = ctx.routableIds()[0];
const secondLegId = ctx.routableIds()[1];
assert.equal(actions.stepMapRoute(-1), false, 'cannot step before the first route leg');
assert.equal(actions.stepMapRoute(1), true, 'next-route button must complete first stop and advance to second');
assert.equal(store.state.viewed.has(firstLegId), true);
assert.equal(store.state.navigation.destinationNodeId, `work:${secondLegId}`);
assert.equal(actions.stepMapRoute(-1), true, 'previous-route button must restore the previous leg');
assert.equal(store.state.viewed.has(firstLegId), false);
assert.equal(store.state.navigation.destinationNodeId, `work:${firstLegId}`);

console.log('my-plan and custom routing: passed');
