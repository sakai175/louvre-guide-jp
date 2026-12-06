import {navigationStateForSelection, navigationStateFromRoute} from '../navigation.js';
import {advanceOnRouteAudio, destinationWorkId} from '../route-progress.js';
import {correctLocation, findRoomCandidates} from '../location-support.js';
import {buildTimedRouteWorks, moveMyPlanItem, optimizeFloorGroupedWorks, optimizeRemainingWorks, optimizeWorkOrder, paceSummaryFor, removeMyPlanItem, timeCourseBounds, toggleMyPlan} from '../my-plan.js';
import {localizeRoute, localizeWork, t} from '../i18n.js';
import {FREE_DEFAULT_MINUTES} from './billing.js';
import {savePendingSharedPlan} from './plan-share.js';
import {runWithRouteLoader} from './route-loader.js';

export function isActivePlanCompleted(state, plan) {
  if (!state) return false;
  if (state.navigation?.routeComplete) return true;
  const ids = Array.isArray(plan?.ids) ? plan.ids : [];
  return ids.length > 0 && Boolean(state.viewed) && ids.every(id => state.viewed.has(id));
}

export function createPlanActions(ctx) {
  const tr = (key, params) => t(key, params, ctx.state.lang);
  const previewImagesFor = ids => {
    if (!ctx.appBase) return [];
    return [...new Set(ids)].map(id => ctx.artworkImages?.[id]?.src)
      .filter(Boolean).slice(0, 3).map(src => new URL(src, ctx.appBase).href);
  };

  function optionalAnchorNodeId(plan = ctx.currentPlan()) {
    const mainRoutable = plan?.routableIds || [];
    for (let i = mainRoutable.length - 1; i >= 0; i -= 1) {
      const candidate = `work:${mainRoutable[i]}`;
      if (ctx.navigationIndex.nodes.has(candidate)) return candidate;
    }
    return 'entrance:pyramid:fm2';
  }

  function optimizeOptionalList(plan, rawIds) {
    const mainSet = new Set(plan?.ids || []);
    const unique = [...new Set((rawIds || []).filter(id => id && ctx.byId[id] && !mainSet.has(id)))];
    if (unique.length <= 1) return {ids: unique, changed: false};
    const result = optimizeFloorGroupedWorks(ctx.navigationIndex, unique, ctx.state.viewed, {
      preferElevator: ctx.state.preferElevator,
      startNodeId: optionalAnchorNodeId(plan)
    });
    return {ids: result.ids, changed: result.changed};
  }

  function reoptimizeActiveOptionalWorks(plan = ctx.currentPlan()) {
    if (!plan || plan.isShared) return {ids: [], changed: false};
    const current = ctx.state.optionalWorkIds[plan.id] || [];
    if (!current.length) return {ids: [], changed: false};
    const opt = optimizeOptionalList(plan, current);
    ctx.state.optionalWorkIds[plan.id] = opt.ids;
    return opt;
  }

  function activeStartNodeId() {
    const cur = ctx.state.navigation?.currentNodeId;
    if (cur && ctx.navigationIndex.nodes.has(cur)) return cur;
    return 'entrance:pyramid:fm2';
  }

  function floorForCurrentLocation(fallback = -2) {
    const curId = ctx.state.navigation?.currentNodeId;
    const node = curId ? ctx.navigationIndex.nodes.get(curId) : null;
    if (Number.isFinite(node?.floor)) return node.floor;
    const entrance = ctx.navigationIndex.nodes.get('entrance:pyramid:fm2');
    if (Number.isFinite(entrance?.floor)) return entrance.floor;
    return fallback;
  }

  function autoOptimizeMyPlan({startNodeId = null} = {}) {
    if (ctx.state.myPlanIds.length < 2) {
      return {ids: ctx.state.myPlanIds, changed: false, savedPercent: 0};
    }
    const anchor = startNodeId || (ctx.state.planMode === 'myplan' ? activeStartNodeId() : 'entrance:pyramid:fm2');
    const result = optimizeRemainingWorks(ctx.navigationIndex, ctx.state.myPlanIds, ctx.state.viewed, {
      preferElevator: ctx.state.preferElevator,
      startNodeId: anchor
    });
    ctx.state.myPlanIds = result.ids;
    return result;
  }

  function autoOptimizeActiveRoute({startNodeId = null} = {}) {
    if (ctx.state.planMode === 'myplan') {
      return autoOptimizeMyPlan({startNodeId});
    }
    if (ctx.state.planMode === 'preset') {
      const edited = ctx.state.routeEdits?.[ctx.state.routeId];
      if (Array.isArray(edited) && edited.length >= 2) {
        const anchor = startNodeId || activeStartNodeId();
        const result = optimizeRemainingWorks(ctx.navigationIndex, edited, ctx.state.viewed, {
          preferElevator: ctx.state.preferElevator,
          startNodeId: anchor
        });
        ctx.state.routeEdits[ctx.state.routeId] = result.ids;
        return result;
      }
      if (Array.isArray(ctx.state.customTimedIds) && ctx.state.customTimedIds.length >= 2) {
        const anchor = startNodeId || activeStartNodeId();
        const result = optimizeRemainingWorks(ctx.navigationIndex, ctx.state.customTimedIds, ctx.state.viewed, {
          preferElevator: ctx.state.preferElevator,
          startNodeId: anchor
        });
        ctx.state.customTimedIds = result.ids;
        return result;
      }
    }
    return {ids: [], changed: false, savedPercent: 0};
  }

  function rebuildNavigationFromCurrent(ids, startNodeId = null) {
    if (!ids.length) {
      ctx.state.navigation = navigationStateFromRoute(ctx.navigationIndex, []);
      return;
    }
    const nextUnviewed = ids.find(id => !ctx.state.viewed.has(id)) ?? null;
    if (!nextUnviewed) {
      const lastId = ids.at(-1);
      ctx.state.navigation = {
        ...navigationStateFromRoute(ctx.navigationIndex, ids),
        currentNodeId: startNodeId || `work:${lastId}`,
        destinationNodeId: null,
        routeComplete: true
      };
      ctx.state.selected = lastId;
      return;
    }
    if (startNodeId && ctx.navigationIndex.nodes.has(startNodeId) && startNodeId !== 'entrance:pyramid:fm2') {
      const base = navigationStateForSelection(ctx.navigationIndex, ids, nextUnviewed, ctx.navOptions());
      ctx.state.navigation = {
        ...base,
        currentNodeId: startNodeId,
        destinationNodeId: `work:${nextUnviewed}`,
        routeComplete: false
      };
    } else {
      ctx.state.navigation = navigationStateForSelection(ctx.navigationIndex, ids, nextUnviewed, ctx.navOptions());
    }
    ctx.state.selected = nextUnviewed;
  }

  function setPreferElevator(prefer) {
    const next = Boolean(prefer);
    if (ctx.state.preferElevator === next) return;
    const apply = () => {
      ctx.state.preferElevator = next;
      const optResult = autoOptimizeActiveRoute();
      const optionalOpt = reoptimizeActiveOptionalWorks();
      if (optResult.ids.length || optionalOpt.ids.length) {
        rebuildNavigationFromCurrent(ctx.routableIds(), activeStartNodeId());
      }
      if (ctx.state.tab !== 'map') {
        markPlanUpdatedForMapPickup({openNowIfMap: false});
      }
      ctx.persistState();
      const noticeKey = (optResult.changed || optionalOpt.changed)
        ? (ctx.state.preferElevator ? 'notice.evOnOptimized' : 'notice.evOffOptimized')
        : (ctx.state.preferElevator ? 'notice.evOn' : 'notice.evOff');
      ctx.setNotice(tr(noticeKey), false, 3400);
      ctx.render();
    };
    if (ctx.state.appPhase === 'main' && ctx.routableIds().length > 0) {
      runWithRouteLoader({
        title: tr('loader.simpleTitle'),
        durationMs: 1650,
        previewImages: previewImagesFor(ctx.routableIds())
      }, apply);
    } else {
      apply();
    }
  }

  function markPlanUpdatedForMapPickup({openNowIfMap = false} = {}) {
    const firstId = ctx.currentPlan?.()?.ids?.[0] ?? null;
    if (!firstId || !ctx.byId?.[firstId]) {
      ctx.state.pendingFirstStopOnMap = false;
      return;
    }
    if (!ctx.state.hasSeenOnboarding || ctx.state.onboarding?.active) {
      ctx.state.pendingFirstStopOnMap = false;
      return;
    }
    if (openNowIfMap && ctx.state.tab === 'map') {
      ctx.state.pendingFirstStopOnMap = false;
      ctx.state.firstStopPopupWorkId = firstId;
    } else {
      ctx.state.pendingFirstStopOnMap = true;
    }
  }

  function resolveStartNodeId(candidateId = null) {
    if (candidateId && ctx.navigationIndex.nodes.has(candidateId)) return candidateId;
    return 'entrance:pyramid:fm2';
  }

  function resetCompletedHistoryForNewRoute() {
    ctx.state.viewed?.clear?.();
    ctx.state.lastCompletedRoute = null;
    ctx.state.processedArrivalEvents?.clear?.();
    ctx.state.undo = null;
    ctx.state.courseCreateMode = 'new';
    ctx.state.courseStartMode = 'entrance';
    ctx.state.courseStartNodeId = 'entrance:pyramid:fm2';
  }

  function buildCompletedRouteRecord(lastWorkId = null) {
    const plan = ctx.currentPlan();
    const fallbackWorkId = plan?.routableIds?.at(-1) || plan?.ids?.at(-1) || null;
    const workId = lastWorkId && ctx.byId?.[lastWorkId] ? lastWorkId : fallbackWorkId;
    const work = workId ? ctx.byId?.[workId] : null;
    const workNodeId = workId && ctx.navigationIndex.nodes.has(`work:${workId}`) ? `work:${workId}` : null;
    const curNodeId = ctx.state.navigation?.currentNodeId && ctx.navigationIndex.nodes.has(ctx.state.navigation.currentNodeId)
      ? ctx.state.navigation.currentNodeId
      : null;
    const lastNodeId = workNodeId || curNodeId || 'entrance:pyramid:fm2';
    const node = ctx.navigationIndex.nodes.get(lastNodeId);
    return {
      planId: plan?.id || ctx.state.routeId || 'preset-45',
      planLabel: plan?.label || '',
      completedCount: plan?.ids?.length || 0,
      lastWorkId: workId,
      lastNodeId,
      lastRoom: work?.room != null ? String(work.room) : (node?.room != null ? String(node.room) : null),
      lastFloor: Number.isFinite(work?.floor) ? work.floor : (Number.isFinite(node?.floor) ? node.floor : null),
      lastWing: work?.wing || node?.wing || null,
      completedAt: Date.now()
    };
  }

  function handlePlanCompleted(lastWorkId = null) {
    const record = buildCompletedRouteRecord(lastWorkId);
    ctx.state.lastCompletedRoute = record;
    ctx.state.firstStopPopupWorkId = null;
    ctx.state.pendingFirstStopOnMap = false;
    ctx.state.planCompletePopup = {
      open: true,
      planId: record.planId,
      completedCount: record.completedCount,
      lastWorkId: record.lastWorkId
    };
    return record;
  }

  function openCourseSelectForContinue({preferLastRoom = true, mode = 'continue'} = {}) {
    const plan = ctx.currentPlan?.();
    const allViewedInPlan = Boolean(plan?.ids?.length && plan.ids.every(id => ctx.state.viewed?.has(id)));
    if (!ctx.state.lastCompletedRoute && (ctx.state.navigation?.routeComplete || allViewedInPlan)) {
      ctx.state.lastCompletedRoute = buildCompletedRouteRecord(ctx.state.selected);
    }
    const createMode = mode === 'new' ? 'new' : 'continue';
    const isContinue = createMode === 'continue';
    const last = ctx.state.lastCompletedRoute;
    const hasLastRoom = Boolean(
      last?.lastNodeId
      && last.lastNodeId !== 'entrance:pyramid:fm2'
      && ctx.navigationIndex.nodes.has(last.lastNodeId)
    );
    const unviewedRoutableCount = ctx.works.filter(
      w => w && w.locationPrecision === 'room' && ctx.navigationIndex.nodes.has(`work:${w.id}`) && !ctx.state.viewed.has(w.id)
    ).length;
    const targetMin = ctx.billing && !ctx.billing.canUseDuration(ctx.state.draftMinutes || ctx.state.minutes)
      ? FREE_DEFAULT_MINUTES
      : (ctx.state.draftMinutes || ctx.state.minutes || FREE_DEFAULT_MINUTES);
    const poolMax = isContinue ? Math.max(1, unviewedRoutableCount || ctx.maxRoutableCount) : ctx.maxRoutableCount;
    const baseBounds = timeCourseBounds(targetMin, poolMax);
    const bounds = ctx.billing ? ctx.billing.resolveDurationBounds(targetMin, baseBounds) : baseBounds;
    const maxAllowed = isContinue && unviewedRoutableCount > 0 ? Math.min(bounds.max, unviewedRoutableCount) : bounds.max;
    const minAllowed = isContinue && unviewedRoutableCount > 0 ? Math.min(bounds.min, maxAllowed) : bounds.min;

    ctx.state.draftMinutes = bounds.minutes;
    ctx.state.draftCount = Math.max(minAllowed, Math.min(maxAllowed, ctx.state.draftCount || bounds.recommended));
    ctx.state.planCompletePopup = null;
    ctx.state.detailWorkId = null;
    ctx.state.firstStopPopupWorkId = null;
    ctx.state.audioSettingsOpen = false;
    ctx.state.planEditOpen = false;
    ctx.state.planAddOpen = false;
    ctx.state.bulkSaveOpen = false;
    ctx.state.paywallModal = {open: false, reason: 'general', workId: null};
    ctx.state.courseCreateMode = createMode;
    ctx.state.courseStartMode = isContinue && preferLastRoom && hasLastRoom ? 'last-room' : 'entrance';
    ctx.state.courseStartNodeId = isContinue && preferLastRoom && hasLastRoom ? last.lastNodeId : 'entrance:pyramid:fm2';
    ctx.state.courseStartRoomQuery = '';
    ctx.state.courseStartRoomCandidates = [];
    ctx.state.courseStartRoomError = '';
    ctx.state.courseStartCustomLabel = '';
    ctx.state.courseEntry = 'main';
    ctx.state.appPhase = 'select_time';
    ctx.render();
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({top: 0});
    }
  }

  function startOptionalWorksRoute({animate = true} = {}) {
    const plan = ctx.currentPlan();
    const allOptional = ctx.optionalIdsFor
      ? ctx.optionalIdsFor(plan)
      : (ctx.state.optionalWorkIds?.[plan.id] || []).filter(id => ctx.byId[id]);
    if (!allOptional.length) {
      ctx.state.planCompletePopup = null;
      ctx.setNotice(tr('completePopup.noOptionalNotice'), false, 3200);
      ctx.render();
      return false;
    }
    const unviewedOptional = allOptional.filter(id => !ctx.state.viewed.has(id));
    const targetIds = unviewedOptional.length ? unviewedOptional : allOptional;
    const isCurrentPlanDone = isActivePlanCompleted(ctx.state, plan);
    const planLastNodeId = optionalAnchorNodeId(plan);
    const startNodeId = resolveStartNodeId(
      isCurrentPlanDone && planLastNodeId !== 'entrance:pyramid:fm2'
        ? planLastNodeId
        : (ctx.state.lastCompletedRoute?.lastNodeId || (planLastNodeId !== 'entrance:pyramid:fm2' ? planLastNodeId : activeStartNodeId()))
    );
    const opt = optimizeFloorGroupedWorks(ctx.navigationIndex, targetIds, unviewedOptional.length ? ctx.state.viewed : null, {
      preferElevator: ctx.state.preferElevator,
      startNodeId
    });
    const orderedIds = opt.ids.length ? opt.ids : targetIds;

    const apply = () => {
      ctx.clearProgressNotice();
      if (!unviewedOptional.length) {
        orderedIds.forEach(id => ctx.state.viewed.delete(id));
      }
      if (ctx.state.planMode === 'myplan') {
        ctx.state.myPlanIds = [...orderedIds];
        delete ctx.state.optionalWorkIds.myplan;
      } else {
        ctx.state.planMode = 'preset';
        ctx.state.routeId = plan.id;
        ctx.state.routeEdits[plan.id] = [...orderedIds];
        ctx.state.customTimedIds = null;
        ctx.state.customTimedMinutes = null;
        delete ctx.state.optionalWorkIds[plan.id];
      }
      ctx.state.planCompletePopup = null;
      const rIds = ctx.routableIds();
      ctx.state.navigation = navigationStateFromRoute(ctx.navigationIndex, rIds, {startNodeId});
      ctx.state.selected = rIds[0] ?? orderedIds[0] ?? null;
      ctx.state.floor = floorForCurrentLocation(-2);
      ctx.state.appPhase = 'main';
      ctx.state.tab = 'map';
      markPlanUpdatedForMapPickup({openNowIfMap: true});
      ctx.persistState();
      ctx.setNotice(tr('completePopup.optionalStartedNotice', {count: orderedIds.length}), false, 3800);
      ctx.render();
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({top: 0});
      }
    };

    if (!animate) {
      apply();
      return true;
    }
    runWithRouteLoader({
      title: tr('loader.simpleTitle'),
      durationMs: 1650,
      previewImages: previewImagesFor(orderedIds)
    }, apply);
    return true;
  }

  function choosePresetCourse(routeIdOrMinutes, {goMap = true, animate = true, excludeViewed = false, resetViewed = false, startNodeId = null} = {}) {
    const target = typeof routeIdOrMinutes === 'string'
      ? ctx.routes.find(item => item.id === routeIdOrMinutes)
      : ctx.routes.find(item => item.kind !== 'theme' && item.minutes === routeIdOrMinutes);
    const chosen = localizeRoute(target || ctx.routes[0], ctx.state.lang);
    if (ctx.billing) {
      if (chosen.kind === 'theme' && !ctx.billing.canUseThemeCourse()) {
        ctx.openPaywallModal?.({
          reason: 'theme',
          onUnlocked: () => choosePresetCourse(routeIdOrMinutes, {goMap, animate, excludeViewed, resetViewed, startNodeId})
        });
        return;
      }
      if (chosen.kind !== 'theme' && !ctx.billing.canUseDuration(chosen.minutes)) {
        ctx.openPaywallModal?.({
          reason: 'duration',
          onUnlocked: () => choosePresetCourse(routeIdOrMinutes, {goMap, animate, excludeViewed, resetViewed, startNodeId})
        });
        return;
      }
    }
    const resolvedStart = resetViewed ? 'entrance:pyramid:fm2' : resolveStartNodeId(startNodeId);
    const apply = () => {
      ctx.clearProgressNotice();
      ctx.state.planCompletePopup = null;
      if (resetViewed) resetCompletedHistoryForNewRoute();
      ctx.state.planMode = 'preset';
      ctx.state.routeId = chosen.id;
      ctx.state.minutes = chosen.minutes;
      ctx.state.customTimedIds = null;
      ctx.state.customTimedMinutes = null;
      ctx.state.hasChosenCourse = true;
      if (excludeViewed && !resetViewed) {
        const baseIds = [...(chosen.ids || [])];
        const unviewedIds = baseIds.filter(id => !ctx.state.viewed.has(id));
        const pool = unviewedIds.length ? unviewedIds : baseIds;
        const opt = optimizeWorkOrder(ctx.navigationIndex, pool, {
          preferElevator: ctx.state.preferElevator,
          startNodeId: resolvedStart
        });
        ctx.state.routeEdits[chosen.id] = opt.ids;
      } else {
        delete ctx.state.routeEdits[chosen.id];
        if (resetViewed) delete ctx.state.optionalWorkIds[chosen.id];
      }
      const ids = ctx.routableIds();
      ctx.state.navigation = navigationStateFromRoute(ctx.navigationIndex, ids, {startNodeId: resolvedStart});
      ctx.state.selected = ids[0] ?? null;
      ctx.state.floor = floorForCurrentLocation(-2);
      ctx.state.appPhase = 'main';
      if (goMap) ctx.state.tab = 'map';
      markPlanUpdatedForMapPickup({openNowIfMap: true});
      ctx.persistState();
      ctx.render();
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({top: 0});
      }
    };
    if (!animate) {
      apply();
      return;
    }
    runWithRouteLoader({
      title: tr('loader.simpleTitle'),
      durationMs: 2250,
      previewImages: previewImagesFor(ctx.state.routeEdits?.[chosen.id] || chosen.ids)
    }, apply);
  }

  function chooseTimedCourse(minutes, count, {goMap = true, animate = true, excludeViewed = false, resetViewed = false, startNodeId = null} = {}) {
    const billing = ctx.billing;
    const effectiveMinutes = !billing || billing.canUseDuration(minutes) ? minutes : FREE_DEFAULT_MINUTES;
    const baseBounds = timeCourseBounds(effectiveMinutes, ctx.maxRoutableCount);
    const bounds = billing ? billing.resolveDurationBounds(effectiveMinutes, baseBounds) : baseBounds;
    const safeCount = Math.max(1, Math.min(bounds.max, Math.round(Number(count) || bounds.recommended)));
    const resolvedStart = resetViewed ? 'entrance:pyramid:fm2' : resolveStartNodeId(startNodeId);
    const built = buildTimedRouteWorks(ctx.works, ctx.navigationIndex, {
      minutes: bounds.minutes,
      count: safeCount,
      preferElevator: ctx.state.preferElevator,
      excludeIds: excludeViewed && !resetViewed ? ctx.state.viewed : null,
      startNodeId: resolvedStart
    });
    if (!built.ids.length) {
      ctx.setNotice(tr('course.noUnviewedNotice'), false, 4000);
      ctx.render();
      return;
    }
    const apply = () => {
      ctx.clearProgressNotice();
      ctx.state.planCompletePopup = null;
      if (resetViewed) resetCompletedHistoryForNewRoute();
      ctx.state.planMode = 'preset';
      ctx.state.routeId = `preset-${built.minutes}`;
      ctx.state.minutes = built.minutes;
      ctx.state.customTimedIds = built.ids;
      ctx.state.customTimedMinutes = built.minutes;
      delete ctx.state.routeEdits[`preset-${built.minutes}`];
      delete ctx.state.optionalWorkIds[`preset-${built.minutes}`];
      ctx.state.draftMinutes = built.minutes;
      ctx.state.draftCount = built.count;
      ctx.state.hasChosenCourse = true;
      const ids = ctx.routableIds();
      ctx.state.navigation = navigationStateFromRoute(ctx.navigationIndex, ids, {startNodeId: resolvedStart});
      ctx.state.selected = ids[0] ?? null;
      ctx.state.floor = floorForCurrentLocation(-2);
      ctx.state.appPhase = 'main';
      if (goMap) ctx.state.tab = 'map';
      markPlanUpdatedForMapPickup({openNowIfMap: true});
      ctx.persistState();
      ctx.render();
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({top: 0});
      }
    };
    if (!animate) {
      apply();
      return;
    }
    runWithRouteLoader({
      title: tr('loader.simpleTitle'),
      durationMs: 2250,
      previewImages: previewImagesFor(built.ids)
    }, apply);
  }

  function chooseMyPlan({goMap = false, animate = true, resetViewed = false, startNodeId = null} = {}) {
    if (ctx.billing && !ctx.billing.canCreateCustomPlan()) {
      ctx.openPaywallModal?.({
        reason: 'myplan',
        onUnlocked: () => chooseMyPlan({goMap, animate, resetViewed, startNodeId})
      });
      return;
    }
    const resolvedStart = resetViewed ? 'entrance:pyramid:fm2' : (startNodeId ? resolveStartNodeId(startNodeId) : null);
    const alreadyMyPlan = !resetViewed && ctx.state.planMode === 'myplan' && ctx.state.hasChosenCourse && !resolvedStart;
    const apply = () => {
      ctx.clearProgressNotice();
      ctx.state.planCompletePopup = null;
      if (resetViewed) resetCompletedHistoryForNewRoute();
      ctx.state.planMode = 'myplan';
      ctx.state.hasChosenCourse = true;
      const ids = ctx.routableIds();
      if (resetViewed) {
        ctx.state.navigation = navigationStateFromRoute(ctx.navigationIndex, ids, {startNodeId: 'entrance:pyramid:fm2'});
        ctx.state.selected = ids[0] ?? ctx.state.myPlanIds[0] ?? null;
        ctx.state.floor = floorForCurrentLocation(-2);
      } else if (!alreadyMyPlan) {
        rebuildNavigationFromCurrent(ids, resolvedStart);
        ctx.state.floor = floorForCurrentLocation(-2);
      }
      ctx.state.appPhase = 'main';
      ctx.state.tab = goMap && ids.length ? 'map' : 'plan';
      markPlanUpdatedForMapPickup({openNowIfMap: true});
      ctx.persistState();
      ctx.render();
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({top: 0});
      }
    };
    if (!animate || alreadyMyPlan || !ctx.state.myPlanIds.length) {
      apply();
      return;
    }
    runWithRouteLoader({
      title: tr('loader.simpleTitle'),
      durationMs: 2050,
      previewImages: previewImagesFor(ctx.state.myPlanIds)
    }, apply);
  }

  function requireCustomizeEntitlement(onUnlocked) {
    if (!ctx.billing || ctx.billing.canCustomizePlan()) return true;
    ctx.openPaywallModal?.({reason: 'customize', onUnlocked});
    return false;
  }

  function handleOptimizeMyPlan() {
    if (!requireCustomizeEntitlement(() => handleOptimizeMyPlan())) return;
    if (ctx.state.planMode !== 'myplan') return;
    const routableCount = ctx.routableIds().length;
    if (routableCount < 2) {
      ctx.setNotice(tr('notice.optNeedTwo'), false, 3400);
      ctx.render();
      return;
    }
    runWithRouteLoader({
      title: tr('loader.simpleTitle'),
      durationMs: 2150,
      previewImages: previewImagesFor(ctx.state.myPlanIds)
    }, () => {
      const anchor = activeStartNodeId();
      const result = autoOptimizeMyPlan({startNodeId: anchor});
      reoptimizeActiveOptionalWorks();
      const nextRoutable = ctx.routableIds();
      rebuildNavigationFromCurrent(nextRoutable, anchor);
      ctx.state.floor = floorForCurrentLocation(-2);
      markPlanUpdatedForMapPickup({openNowIfMap: false});
      ctx.persistState();
      const message = result.changed
        ? (result.savedPercent > 0
          ? tr('notice.optSaved', {pct: result.savedPercent})
          : tr('notice.optGrouped'))
        : tr('notice.optAlready');
      ctx.setNotice(message, false, 4500);
      ctx.render();
    });
  }

  function addWorksToActivePlan(workIds, {animate = true} = {}) {
    if (!requireCustomizeEntitlement(() => addWorksToActivePlan(workIds, {animate}))) return false;
    const plan = ctx.currentPlan();
    if (plan.isShared) return false;
    if (isActivePlanCompleted(ctx.state, plan)) {
      ctx.setNotice(tr('plan.completedOnlyOptionalNotice'), false, 3400);
      ctx.render();
      return false;
    }
    const list = (Array.isArray(workIds) ? workIds : [workIds])
      .filter((id, idx, arr) => id && arr.indexOf(id) === idx && ctx.byId[id] && ctx.navigationIndex.nodes.has(`work:${id}`) && !plan.ids.includes(id));
    if (!list.length) return false;
    const apply = () => {
      const latestPlan = ctx.currentPlan();
      if (latestPlan.isShared) return;
      const freshList = list.filter(id => !latestPlan.ids.includes(id));
      if (!freshList.length) return;
      const anchor = activeStartNodeId();
      const result = optimizeRemainingWorks(ctx.navigationIndex, [...latestPlan.ids, ...freshList], ctx.state.viewed, {
        preferElevator: ctx.state.preferElevator,
        startNodeId: anchor
      });
      if (latestPlan.isCustom) ctx.state.myPlanIds = result.ids;
      else ctx.state.routeEdits[ctx.state.routeId] = result.ids;
      const addedSet = new Set(freshList);
      ctx.state.optionalWorkIds[latestPlan.id] = (ctx.state.optionalWorkIds[latestPlan.id] || []).filter(id => !addedSet.has(id));
      reoptimizeActiveOptionalWorks(ctx.currentPlan());
      rebuildNavigationFromCurrent(ctx.routableIds(), anchor);
      ctx.state.undo = null;
      ctx.state.planEditOpen = false;
      ctx.state.planAddOpen = false;
      ctx.state.planAddMode = null;
      ctx.state.planAddQuery = '';
      ctx.state.planAddSelected = [];
      markPlanUpdatedForMapPickup({openNowIfMap: false});
      ctx.persistState();
      ctx.setNotice(
        freshList.length === 1
          ? tr('notice.routeWorkAdded')
          : tr('notice.routeWorksBatchAdded', {count: freshList.length}),
        false,
        3400
      );
      ctx.render();
    };
    if (!animate || typeof document === 'undefined' || !document.body) {
      apply();
      return true;
    }
    runWithRouteLoader({
      title: tr('loader.simpleTitle'),
      durationMs: 2150,
      previewImages: previewImagesFor([...list, ...plan.ids])
    }, apply);
    return true;
  }

  function addWorkToActivePlan(workId, options) {
    return addWorksToActivePlan([workId], options);
  }

  function removeWorkFromActivePlan(workId) {
    if (!requireCustomizeEntitlement(() => removeWorkFromActivePlan(workId))) return false;
    const plan = ctx.currentPlan();
    if (plan.isShared) return false;
    if (!plan.ids.includes(workId)) return false;
    const anchor = activeStartNodeId();
    if (plan.isCustom) {
      ctx.state.myPlanIds = removeMyPlanItem(ctx.state.myPlanIds, workId);
      autoOptimizeMyPlan();
      reoptimizeActiveOptionalWorks();
      syncMyPlanNavigation();
    } else {
      const remaining = plan.ids.filter(id => id !== workId);
      const nextIds = remaining.length >= 2
        ? optimizeRemainingWorks(ctx.navigationIndex, remaining, ctx.state.viewed, {
            preferElevator: ctx.state.preferElevator,
            startNodeId: anchor
          }).ids
        : remaining;
      ctx.state.routeEdits[plan.id] = nextIds;
      reoptimizeActiveOptionalWorks(ctx.currentPlan());
      rebuildNavigationFromCurrent(ctx.routableIds(), anchor);
    }
    ctx.state.undo = null;
    markPlanUpdatedForMapPickup({openNowIfMap: false});
    ctx.persistState();
    const title = localizeWork(ctx.byId[workId], ctx.state.lang)?.title ?? tr('notice.workFallback');
    ctx.setNotice(tr('notice.planWorkRemoved', {title}), false, 3200);
    ctx.render();
    return true;
  }

  function addOptionalWorksToActivePlan(workIds, {animate = true} = {}) {
    if (!requireCustomizeEntitlement(() => addOptionalWorksToActivePlan(workIds, {animate}))) return false;
    const plan = ctx.currentPlan();
    if (plan.isShared) return false;
    const optionalIds = ctx.state.optionalWorkIds[plan.id] || [];
    const list = (Array.isArray(workIds) ? workIds : [workIds])
      .filter((id, idx, arr) => id && arr.indexOf(id) === idx && ctx.byId[id] && !plan.ids.includes(id) && !optionalIds.includes(id));
    if (!list.length) return false;
    const apply = () => {
      const latestPlan = ctx.currentPlan();
      if (latestPlan.isShared) return;
      const currentOptional = ctx.state.optionalWorkIds[latestPlan.id] || [];
      const freshList = list.filter(id => !latestPlan.ids.includes(id) && !currentOptional.includes(id));
      if (!freshList.length) return;
      const opt = optimizeOptionalList(latestPlan, [...currentOptional, ...freshList]);
      ctx.state.optionalWorkIds[latestPlan.id] = opt.ids;
      if (!isActivePlanCompleted(ctx.state, latestPlan) && freshList.some(id => ctx.navigationIndex.nodes.has(`work:${id}`))) {
        rebuildNavigationFromCurrent(ctx.routableIds(), activeStartNodeId());
      }
      ctx.state.planEditOpen = false;
      ctx.state.planAddOpen = false;
      ctx.state.planAddMode = null;
      ctx.state.planAddQuery = '';
      ctx.state.planAddSelected = [];
      markPlanUpdatedForMapPickup({openNowIfMap: false});
      ctx.persistState();
      ctx.setNotice(
        freshList.length === 1
          ? tr('notice.optionalWorkAdded')
          : tr('notice.optionalWorksBatchAdded', {count: freshList.length}),
        false,
        3400
      );
      ctx.render();
    };
    const hasMapped = list.some(id => ctx.navigationIndex.nodes.has(`work:${id}`));
    const willOptimizeMultiple = optionalIds.filter(id => ctx.navigationIndex.nodes.has(`work:${id}`)).length
      + list.filter(id => ctx.navigationIndex.nodes.has(`work:${id}`)).length >= 2;
    if (!animate || !hasMapped || !willOptimizeMultiple || typeof document === 'undefined' || !document.body) {
      apply();
      return true;
    }
    runWithRouteLoader({
      title: tr('loader.simpleTitle'),
      durationMs: 2050,
      previewImages: previewImagesFor([...list, ...optionalIds])
    }, apply);
    return true;
  }

  function addOptionalWorkToActivePlan(workId, options) {
    return addOptionalWorksToActivePlan([workId], options);
  }

  function removeOptionalWorkFromActivePlan(workId) {
    if (!requireCustomizeEntitlement(() => removeOptionalWorkFromActivePlan(workId))) return false;
    const plan = ctx.currentPlan();
    const optionalIds = ctx.state.optionalWorkIds[plan.id] || [];
    if (!optionalIds.includes(workId)) return false;
    const remaining = optionalIds.filter(id => id !== workId);
    ctx.state.optionalWorkIds[plan.id] = optimizeOptionalList(plan, remaining).ids;
    if (!isActivePlanCompleted(ctx.state, plan) && ctx.navigationIndex.nodes.has(`work:${workId}`)) {
      rebuildNavigationFromCurrent(ctx.routableIds(), activeStartNodeId());
    }
    markPlanUpdatedForMapPickup({openNowIfMap: false});
    ctx.persistState();
    ctx.render();
    return true;
  }

  function syncMyPlanNavigation({preserveCurrentDest = false} = {}) {
    if (ctx.state.planMode !== 'myplan') return;
    const ids = ctx.routableIds();
    const anchor = activeStartNodeId();
    if (preserveCurrentDest) {
      const currentDest = destinationWorkId(ctx.navigationIndex, ctx.state.navigation);
      if (ids.length && currentDest && ids.includes(currentDest) && !ctx.state.viewed.has(currentDest)) {
        ctx.state.navigation = navigationStateForSelection(ctx.navigationIndex, ids, currentDest, ctx.navOptions());
        return;
      }
    }
    rebuildNavigationFromCurrent(ids, anchor);
  }

  function selectRouteWork(workId, {focusFloor = false} = {}) {
    ctx.state.selected = workId;
    ctx.state.pendingFirstStopOnMap = false;
    const ids = ctx.routableIds();
    if (ids.includes(workId)) {
      ctx.state.navigation = navigationStateForSelection(ctx.navigationIndex, ids, workId, ctx.navOptions());
    } else if (ctx.navigationIndex.nodes.has(`work:${workId}`)) {
      ctx.state.navigation = {
        ...(ctx.state.navigation || navigationStateFromRoute(ctx.navigationIndex, [workId])),
        destinationNodeId: `work:${workId}`,
        routeComplete: false
      };
    }
    if (focusFloor && ctx.byId[workId]?.floor != null) {
      ctx.state.floor = ctx.byId[workId].floor;
    }
    ctx.persistState();
  }

  function handleToggleMyPlan(workId) {
    if (!requireCustomizeEntitlement(() => handleToggleMyPlan(workId))) return;
    const plan = ctx.currentPlan();
    if (!plan.isShared && isActivePlanCompleted(ctx.state, plan)) {
      const optionalIds = ctx.state.optionalWorkIds?.[plan.id] || [];
      if (optionalIds.includes(workId)) {
        removeOptionalWorkFromActivePlan(workId);
        return;
      }
      if (!plan.ids.includes(workId)) {
        addOptionalWorkToActivePlan(workId);
        return;
      }
      ctx.setNotice(tr('plan.completedOnlyOptionalNotice'), false, 3400);
      ctx.render();
      return;
    }
    const result = toggleMyPlan(ctx.state.myPlanIds, workId);
    ctx.state.myPlanIds = result.ids;
    if (result.added) {
      ctx.state.optionalWorkIds.myplan = (ctx.state.optionalWorkIds.myplan || []).filter(id => id !== workId);
    }
    const opt = autoOptimizeMyPlan();
    syncMyPlanNavigation();
    markPlanUpdatedForMapPickup({openNowIfMap: false});
    ctx.persistState();
    const title = localizeWork(ctx.byId[workId], ctx.state.lang)?.title ?? tr('notice.workFallback');
    const addedIsRoutable = ctx.navigationIndex.nodes.has(`work:${workId}`);
    const routableCount = ctx.state.myPlanIds.filter(id => ctx.navigationIndex.nodes.has(`work:${id}`)).length;
    const msg = result.added
      ? (addedIsRoutable && routableCount >= 2
        ? tr('notice.myPlanAddedOpt', {title, count: ctx.state.myPlanIds.length})
        : tr('notice.myPlanAdded', {title}))
      : (opt.changed
        ? tr('notice.myPlanRemovedOpt', {title})
        : tr('notice.myPlanRemoved', {title}));
    const action = result.added && !(ctx.state.tab === 'plan' && ctx.state.planMode === 'myplan')
      ? {id: 'open-myplan', label: tr('notice.openMyPlanAction')}
      : null;
    ctx.setNotice(msg, false, 3800, action);
    ctx.render();
  }

  function handleMoveMyPlan(workId, delta) {
    if (!requireCustomizeEntitlement(() => handleMoveMyPlan(workId, delta))) return;
    ctx.state.myPlanIds = moveMyPlanItem(ctx.state.myPlanIds, workId, delta);
    syncMyPlanNavigation({preserveCurrentDest: true});
    markPlanUpdatedForMapPickup({openNowIfMap: false});
    ctx.persistState();
    ctx.render();
  }

  function handleRemoveMyPlan(workId) {
    if (!requireCustomizeEntitlement(() => handleRemoveMyPlan(workId))) return;
    ctx.state.myPlanIds = removeMyPlanItem(ctx.state.myPlanIds, workId);
    autoOptimizeMyPlan();
    syncMyPlanNavigation();
    markPlanUpdatedForMapPickup({openNowIfMap: false});
    ctx.persistState();
    ctx.render();
  }

  function toggleViewed(workId) {
    const wasViewed = ctx.state.viewed.has(workId);
    const title = localizeWork(ctx.byId[workId], ctx.state.lang)?.title ?? tr('notice.workFallback');
    const rIds = ctx.routableIds();

    if (wasViewed) {
      ctx.state.viewed.delete(workId);
      if (ctx.state.navigation?.routeComplete && rIds.includes(workId)) {
        ctx.state.navigation = navigationStateForSelection(ctx.navigationIndex, rIds, workId, ctx.navOptions());
        ctx.state.selected = workId;
      }
      ctx.persistState();
      ctx.setNotice(tr('notice.viewedRemoved', {title}), false, 2800);
      ctx.render();
      return;
    }

    ctx.state.undo = {
      planMode: ctx.state.planMode,
      routeId: ctx.state.routeId,
      minutes: ctx.state.minutes,
      navigation: ctx.state.navigation,
      selected: ctx.state.selected,
      floor: ctx.state.floor,
      viewedWorkId: workId
    };
    ctx.state.viewed.add(workId);

    const workIdx = rIds.indexOf(workId);
    if (workIdx >= 0) {
      const nextAfter = rIds.slice(workIdx + 1).find(id => !ctx.state.viewed.has(id));
      const nextBefore = rIds.slice(0, workIdx).find(id => !ctx.state.viewed.has(id));
      const nextId = nextAfter || nextBefore || null;
      if (nextId) {
        const base = navigationStateForSelection(ctx.navigationIndex, rIds, nextId, ctx.navOptions());
        ctx.state.navigation = {
          ...base,
          currentNodeId: `work:${workId}`,
          destinationNodeId: `work:${nextId}`,
          routeComplete: false
        };
        ctx.state.selected = nextId;
        const nextTitle = localizeWork(ctx.byId[nextId], ctx.state.lang)?.title ?? tr('notice.workFallback');
        ctx.persistState();
        ctx.setNotice(tr('notice.viewedAdvanced', {title, next: nextTitle}), true, 5200);
        ctx.render();
        return;
      }
      ctx.state.navigation = {
        ...(ctx.state.navigation || navigationStateFromRoute(ctx.navigationIndex, rIds)),
        currentNodeId: `work:${workId}`,
        destinationNodeId: null,
        routeComplete: true
      };
      ctx.state.selected = workId;
      handlePlanCompleted(workId);
      ctx.persistState();
      ctx.setNotice(tr('notice.viewedComplete', {title}), true, 5800);
      ctx.render();
      return;
    }

    ctx.persistState();
    ctx.setNotice(tr('notice.viewedMarked', {title}), true, 4200);
    ctx.render();
  }

  function stepMapRoute(delta) {
    const rIds = ctx.routableIds();
    if (!rIds.length) return false;
    const isComplete = Boolean(ctx.state.navigation?.routeComplete);
    const currentDestId = isComplete
      ? null
      : (destinationWorkId(ctx.navigationIndex, ctx.state.navigation) || rIds.find(id => !ctx.state.viewed.has(id)) || rIds[0]);
    const currentIndex = isComplete ? rIds.length : rIds.indexOf(currentDestId);

    if (delta > 0) {
      if (isComplete || !currentDestId) return false;
      if (!ctx.state.viewed.has(currentDestId)) {
        toggleViewed(currentDestId);
        return true;
      }
      const nextId = rIds.slice(Math.max(0, currentIndex) + 1).find(id => !ctx.state.viewed.has(id)) || null;
      if (nextId) {
        const base = navigationStateForSelection(ctx.navigationIndex, rIds, nextId, ctx.navOptions());
        ctx.state.navigation = {
          ...base,
          currentNodeId: `work:${currentDestId}`,
          destinationNodeId: `work:${nextId}`,
          routeComplete: false
        };
        ctx.state.selected = nextId;
      } else {
        ctx.state.navigation = {
          ...(ctx.state.navigation || navigationStateFromRoute(ctx.navigationIndex, rIds)),
          currentNodeId: `work:${currentDestId}`,
          destinationNodeId: null,
          routeComplete: true
        };
        ctx.state.selected = currentDestId;
        handlePlanCompleted(currentDestId);
      }
      ctx.persistState();
      ctx.render();
      return true;
    }

    if (delta < 0) {
      const targetIndex = currentIndex - 1;
      if (targetIndex < 0 || targetIndex >= rIds.length) return false;
      const targetId = rIds[targetIndex];
      ctx.state.viewed.delete(targetId);
      ctx.state.navigation = navigationStateForSelection(ctx.navigationIndex, rIds, targetId, ctx.navOptions());
      ctx.state.selected = targetId;
      const targetNode = ctx.navigationIndex.nodes.get(`work:${targetId}`);
      if (Number.isFinite(targetNode?.floor)) {
        ctx.state.floor = targetNode.floor;
      }
      ctx.state.undo = null;
      ctx.persistState();
      const title = localizeWork(ctx.byId[targetId], ctx.state.lang)?.title ?? tr('notice.workFallback');
      ctx.setNotice(tr('audio.backTargetNotice', {title}), false, 3000);
      ctx.render();
      return true;
    }
    return false;
  }

  function handleRouteArrival(workId, eventId) {
    if (ctx.state.processedArrivalEvents.has(eventId)) return false;
    ctx.state.processedArrivalEvents.add(eventId);
    const ids = ctx.routableIds();
    const result = advanceOnRouteAudio(ctx.navigationIndex, ctx.state.navigation, ids, workId, ctx.navOptions());
    if (!result.updated) return false;
    ctx.state.undo = {planMode: ctx.state.planMode, routeId: ctx.state.routeId, minutes: ctx.state.minutes, navigation: result.previous, selected: ctx.state.selected, floor: ctx.state.floor};
    ctx.state.navigation = result.navigation;
    ctx.state.selected = result.nextWorkId ?? workId;
    ctx.state.viewed.add(workId);
    if (result.navigation?.routeComplete) {
      handlePlanCompleted(workId);
    }
    ctx.persistState();
    const roomText = ctx.byId[workId]?.room
      ? tr('location.room', {room: ctx.byId[workId].room})
      : (localizeWork(ctx.byId[workId], ctx.state.lang)?.title ?? tr('notice.currentLocFallback'));
    ctx.setNotice(tr('notice.arrivalUpdated', {room: roomText}), true, 6500);
    ctx.render();
    return true;
  }

  function undoArrival() {
    if (!ctx.state.undo) return;
    const snapshot = ctx.state.undo;
    ctx.state.planMode = snapshot.planMode;
    ctx.state.routeId = snapshot.routeId ?? ctx.state.routeId;
    ctx.state.minutes = snapshot.minutes;
    ctx.state.navigation = snapshot.navigation;
    ctx.state.selected = snapshot.selected;
    if (Number.isFinite(snapshot.floor)) ctx.state.floor = snapshot.floor;
    if (snapshot.viewedWorkId) ctx.state.viewed.delete(snapshot.viewedWorkId);
    ctx.state.planCompletePopup = null;
    ctx.state.undo = null;
    ctx.persistState();
    ctx.setNotice(tr('notice.arrivalUndone'), false, 3200);
    ctx.render();
  }

  function lookupRoom(room) {
    ctx.state.support.room = room;
    ctx.state.support.candidates = findRoomCandidates(ctx.navigationIndex, ctx.works, room, ctx.state.lang);
    ctx.state.support.selectedCandidateId = ctx.state.support.candidates.length === 1 ? ctx.state.support.candidates[0].nodeId : null;
    ctx.state.support.error = ctx.state.support.candidates.length ? '' : tr('map.errCheckRoom');
    ctx.state.support.open = true;
    ctx.state.support.editing = true;
    ctx.render();
  }

  function confirmLocationCorrection() {
    const candidateId = ctx.state.support.selectedCandidateId;
    if (!candidateId) {
      ctx.state.support.error = ctx.state.support.candidates.length > 1 ? tr('map.errSelectCandidate') : tr('map.errCheckRoom');
      ctx.render();
      return;
    }
    const result = correctLocation(ctx.navigationIndex, ctx.state.navigation, candidateId, ctx.navOptions());
    if (!result.updated) {
      ctx.state.support.error = result.message;
      ctx.render();
      return;
    }
    const candidate = ctx.state.support.candidates.find(item => item.nodeId === candidateId);
    ctx.clearProgressNotice();
    const optResult = autoOptimizeActiveRoute({startNodeId: candidateId});
    if (optResult.ids.length) {
      rebuildNavigationFromCurrent(ctx.routableIds(), candidateId);
    } else {
      ctx.state.navigation = result.navigation;
    }
    ctx.state.support = {open: false, editing: false, room: '', candidates: [], selectedCandidateId: null, error: ''};
    ctx.persistState();
    const roomLabel = candidate?.label ?? tr('notice.enteredRoomFallback');
    ctx.setNotice(
      tr(optResult.changed ? 'notice.arrivalOptimized' : 'notice.arrivalUpdated', {room: roomLabel}),
      false,
      4500
    );
    ctx.render();
  }

  function captureReturnSnapshot() {
    if (ctx.state.planMode === 'shared') return;
    ctx.state.returnPlanSnapshot = {
      planMode: ctx.state.planMode,
      routeId: ctx.state.routeId,
      minutes: ctx.state.minutes,
      customTimedIds: ctx.state.customTimedIds ? [...ctx.state.customTimedIds] : null,
      customTimedMinutes: ctx.state.customTimedMinutes,
      selected: ctx.state.selected,
      floor: ctx.state.floor
    };
  }

  function activateSharedPlan(shared) {
    if (!shared || !Array.isArray(shared.ids) || !shared.ids.length) return;
    const validIds = shared.ids.filter(id => ctx.byId[id]);
    if (!validIds.length) return;
    ctx.clearProgressNotice();
    captureReturnSnapshot();
    ctx.state.sharedPlan = {title: shared.title || '', ids: validIds};
    ctx.state.planMode = 'shared';
    ctx.state.hasChosenCourse = true;
    ctx.state.incomingSharedPlan = null;
    savePendingSharedPlan(null);
    const ids = ctx.routableIds();
    ctx.state.navigation = navigationStateFromRoute(ctx.navigationIndex, ids);
    ctx.state.selected = validIds[0] ?? null;
    ctx.state.floor = floorForCurrentLocation(-2);
    ctx.state.appPhase = 'main';
    ctx.state.tab = ids.length ? 'map' : 'plan';
    markPlanUpdatedForMapPickup({openNowIfMap: true});
    ctx.persistState();
    const label = ctx.state.sharedPlan.title || tr('share.defaultPlanTitle');
    ctx.setNotice(tr('share.openedNotice', {title: label}), false, 3600);
    ctx.render();
    window.scrollTo({top: 0});
  }

  function chooseSharedPlan({goMap = false} = {}) {
    if (!ctx.state.sharedPlan?.ids?.length) return;
    ctx.clearProgressNotice();
    captureReturnSnapshot();
    ctx.state.planMode = 'shared';
    ctx.state.hasChosenCourse = true;
    const ids = ctx.routableIds();
    ctx.state.navigation = navigationStateFromRoute(ctx.navigationIndex, ids);
    ctx.state.selected = ctx.state.sharedPlan.ids[0] ?? null;
    ctx.state.floor = floorForCurrentLocation(-2);
    ctx.state.appPhase = 'main';
    if (goMap && ids.length) ctx.state.tab = 'map';
    markPlanUpdatedForMapPickup({openNowIfMap: true});
    ctx.persistState();
    ctx.render();
    window.scrollTo({top: 0});
  }

  function returnToOwnPlan() {
    ctx.clearProgressNotice();
    const snap = ctx.state.returnPlanSnapshot;
    if (snap && (snap.planMode === 'myplan' || snap.planMode === 'preset')) {
      ctx.state.planMode = snap.planMode;
      if (snap.routeId) ctx.state.routeId = snap.routeId;
      if (snap.minutes) ctx.state.minutes = snap.minutes;
      ctx.state.customTimedIds = Array.isArray(snap.customTimedIds) && snap.customTimedIds.length ? [...snap.customTimedIds] : null;
      ctx.state.customTimedMinutes = ctx.state.customTimedIds ? (snap.customTimedMinutes || snap.minutes) : null;
    } else {
      ctx.state.planMode = ctx.state.myPlanIds.length ? 'myplan' : 'preset';
    }
    const ids = ctx.routableIds();
    ctx.state.navigation = navigationStateFromRoute(ctx.navigationIndex, ids);
    ctx.state.selected = (snap?.selected && ctx.byId[snap.selected]) ? snap.selected : (ids[0] ?? null);
    if (Number.isFinite(snap?.floor)) {
      ctx.state.floor = snap.floor;
    } else {
      ctx.state.floor = floorForCurrentLocation(-2);
    }
    ctx.persistState();
    ctx.setNotice(tr('share.returnedOwnNotice', {label: ctx.currentPlan().label}), false, 3200);
    ctx.render();
    window.scrollTo({top: 0});
  }

  function copySharedToMyPlan(shared) {
    const source = shared || ctx.state.sharedPlan;
    if (!source?.ids?.length) return;
    const validIds = source.ids.filter(id => ctx.byId[id]);
    const merged = [...new Set([...ctx.state.myPlanIds, ...validIds])];
    const addedCount = merged.length - ctx.state.myPlanIds.length;
    ctx.state.myPlanIds = merged;
    ctx.state.incomingSharedPlan = null;
    savePendingSharedPlan(null);
    syncMyPlanNavigation();
    markPlanUpdatedForMapPickup({openNowIfMap: false});
    ctx.persistState();
    ctx.setNotice(
      addedCount > 0
        ? tr('share.copiedToMyPlanNotice', {added: addedCount, total: merged.length})
        : tr('share.alreadyInMyPlanNotice'),
      false,
      3600
    );
    ctx.render();
  }

  return {
    setPreferElevator,
    handlePlanCompleted,
    openCourseSelectForContinue,
    startOptionalWorksRoute,
    choosePresetCourse,
    chooseTimedCourse,
    chooseMyPlan,
    activateSharedPlan,
    chooseSharedPlan,
    returnToOwnPlan,
    copySharedToMyPlan,
    handleOptimizeMyPlan,
    addWorkToActivePlan,
    addWorksToActivePlan,
    removeWorkFromActivePlan,
    addOptionalWorkToActivePlan,
    addOptionalWorksToActivePlan,
    removeOptionalWorkFromActivePlan,
    syncMyPlanNavigation,
    selectRouteWork,
    handleToggleMyPlan,
    handleMoveMyPlan,
    handleRemoveMyPlan,
    toggleViewed,
    stepMapRoute,
    handleRouteArrival,
    undoArrival,
    lookupRoom,
    confirmLocationCorrection
  };
}
