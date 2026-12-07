import {INITIAL_MAP_CAMERA_VIEW, getMapCameraView, setMapCameraView} from '../floor-map.js';
import {localizeWork, t} from '../i18n.js';
import {buildNavigationView, navigationStateForSelection, navigationStateFromRoute} from '../navigation.js';
import {planStopEstimates} from '../my-plan.js';
import {runWithRouteLoader} from '../app/route-loader.js';
import {closeIconSvg, creatorMeta, esc, thumbMarkup, workStatus} from '../app/ui-helpers.js';
import {planOnboardingCurioMotions} from '../curio/curio-animations.js';
import {curioSlotMarkup, destroyCurioInstances, mountCurioInstances, resetCurioTransitionMemory} from '../curio/curio-controller.js';

export const DEMO_WORK_IDS = Object.freeze(['mona', 'venus']);
export const DEMO_STEP_COUNT = 11;

const DEMO_FLOOR_M2_VIEW = Object.freeze({x: 340, y: 170, width: 520, height: 325});
const DEMO_FLOOR_M1_VIEW = Object.freeze({x: 340, y: 165, width: 520, height: 325});
const DEMO_FLOOR_0_TRANSFER_VIEW = Object.freeze({x: 340, y: 165, width: 520, height: 325});
const DEMO_FLOOR_1_VIEW = Object.freeze({x: 330, y: 185, width: 560, height: 350});
const DEMO_FLOOR_0_VIEW = Object.freeze({x: 400, y: 185, width: 560, height: 350});

let demoAdvanceTimer = null;
let demoTickTimer = null;
let demoAudioEl = null;
let positionCleanup = null;
let savedUserCamera = null;

function clearDemoTimers() {
  if (demoAdvanceTimer) {
    clearTimeout(demoAdvanceTimer);
    demoAdvanceTimer = null;
  }
  if (demoTickTimer) {
    clearInterval(demoTickTimer);
    demoTickTimer = null;
  }
}

function stopDemoAudio() {
  if (demoAudioEl) {
    try {
      demoAudioEl.pause();
      demoAudioEl.src = '';
    } catch { /* ignore */ }
    demoAudioEl = null;
  }
}

function clearPositionListeners() {
  if (positionCleanup) {
    positionCleanup();
    positionCleanup = null;
  }
}

export function cleanupOnboardingPositioning({resetTransition = false} = {}) {
  clearDemoTimers();
  stopDemoAudio();
  clearPositionListeners();
  if (typeof document !== 'undefined') {
    const overlay = document.querySelector('[data-tour-overlay]');
    if (overlay) destroyCurioInstances(overlay);
  }
  if (resetTransition) resetCurioTransitionMemory('tour');
}

function initialDemoNavigation(ctx) {
  if (ctx?.navigationIndex) {
    return navigationStateFromRoute(ctx.navigationIndex, [...DEMO_WORK_IDS]);
  }
  return {
    currentNodeId: 'entrance:pyramid:fm2',
    destinationNodeId: 'work:mona',
    routeWorkIds: [...DEMO_WORK_IDS],
    passedNodeIds: [],
    routeComplete: false,
    locationMethod: 'confirmed'
  };
}

function createDemoSession(ctx) {
  return {
    tab: 'map',
    floor: -2,
    viewed: [],
    selected: DEMO_WORK_IDS[0],
    navigation: initialDemoNavigation(ctx),
    facilityFilter: 'none',
    preferElevator: Boolean(ctx?.state?.preferElevator),
    playing: null,
    audioStarted: false,
    audioTime: 0,
    audioDuration: 60
  };
}

function createOnboardingState(ctx, {motionSeed = null} = {}) {
  const plan = planOnboardingCurioMotions({
    stepCount: DEMO_STEP_COUNT,
    audioSteps: [7],
    slowTurnCandidates: [0, 2, 4, 9, 10],
    seed: motionSeed
  });
  return {
    active: true,
    tour: 'demo',
    step: 0,
    stage: 'location',
    bounceMode: 'enter',
    motionSeed: plan.seed,
    motionPlan: plan.motions,
    demo: createDemoSession(ctx)
  };
}

export function ensureOnboardingDemoState(ctx) {
  if (!ctx?.state) return null;
  if (!ctx.state.onboarding?.active || !ctx.state.onboarding?.demo) {
    savedUserCamera = getMapCameraView();
    setMapCameraView(DEMO_FLOOR_M2_VIEW);
    ctx.state.onboarding = createOnboardingState(ctx);
  }
  return ctx.state.onboarding;
}

export function startOnboardingTour(ctx) {
  cleanupOnboardingPositioning({resetTransition: true});
  ctx.state.detailWorkId = null;
  ctx.state.audioSettingsOpen = false;
  ctx.state.bulkSaveOpen = false;
  ctx.state.catalogAddWorkId = null;
  ctx.state.planEditOpen = false;
  ctx.state.planAddOpen = false;
  savedUserCamera = getMapCameraView();
  setMapCameraView(DEMO_FLOOR_M2_VIEW);
  ctx.state.onboarding = createOnboardingState(ctx);
  ctx.render({skipTransition: true});
}

function previewImagesForUserPlan(ctx) {
  if (!ctx?.appBase || !ctx?.artworkImages) return [];
  const plan = ctx.currentPlan?.();
  const ids = Array.isArray(plan?.ids) ? plan.ids : [];
  return [...new Set(ids)]
    .map(id => ctx.artworkImages?.[id]?.src)
    .filter(Boolean)
    .slice(0, 3)
    .map(src => new URL(src, ctx.appBase).href);
}

export function finishOnboardingTour(ctx, {withLoader = false, goToPlan = false, showFirstStop = true} = {}) {
  const {state} = ctx;
  const apply = () => {
    cleanupOnboardingPositioning({resetTransition: true});
    if (savedUserCamera) {
      setMapCameraView(savedUserCamera);
      savedUserCamera = null;
    }
    state.onboarding = {active: false, tour: 'demo', step: 0};
    state.hasSeenOnboarding = true;
    state.hasSeenPlanOnboarding = true;
    const firstId = ctx.currentPlan?.()?.ids?.[0] ?? null;
    if (goToPlan) {
      state.tab = 'plan';
      state.planEditOpen = false;
      state.planAddOpen = false;
      state.detailWorkId = null;
      state.audioSettingsOpen = false;
    }
    state.pendingFirstStopOnMap = false;
    state.firstStopPopupWorkId = showFirstStop && firstId && ctx.byId?.[firstId] ? firstId : null;
    ctx.persistState();

    const firstWork = firstId && ctx.byId?.[firstId] ? localizeWork(ctx.byId[firstId], state.lang) : null;
    if (!state.firstStopPopupWorkId && firstWork?.title && ctx.setNotice) {
      ctx.setNotice(t('tour.readyNotice', {title: firstWork.title}, state.lang), false, 5200);
    }
    ctx.render({skipTransition: true});
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo(0, 0);
    }
  };

  if (withLoader && typeof document !== 'undefined') {
    cleanupOnboardingPositioning();
    runWithRouteLoader({
      title: t('tour.demoLoadingPlan', null, state.lang),
      durationMs: 1450,
      previewImages: previewImagesForUserPlan(ctx)
    }, apply);
    return;
  }

  apply();
}

function advanceDemo(ctx, patch) {
  const onboarding = ensureOnboardingDemoState(ctx);
  if (!onboarding?.active) return;
  Object.assign(onboarding, patch, {bounceMode: 'step'});
  ctx.render({skipTransition: true});
}

function advanceToSecondWorkPlan(ctx) {
  const onboarding = ensureOnboardingDemoState(ctx);
  if (!onboarding?.active) return;
  const demo = onboarding.demo;
  clearDemoTimers();
  stopDemoAudio();
  demo.playing = null;
  demo.viewed = [DEMO_WORK_IDS[0]];
  demo.selected = DEMO_WORK_IDS[1];
  if (ctx.navigationIndex) {
    const base = navigationStateForSelection(ctx.navigationIndex, [...DEMO_WORK_IDS], DEMO_WORK_IDS[1], {
      preferElevator: demo.preferElevator,
      lang: ctx.state.lang
    });
    demo.navigation = {
      ...base,
      currentNodeId: `work:${DEMO_WORK_IDS[0]}`,
      destinationNodeId: `work:${DEMO_WORK_IDS[1]}`,
      routeComplete: false
    };
  } else {
    demo.navigation = {
      ...demo.navigation,
      currentNodeId: `work:${DEMO_WORK_IDS[0]}`,
      destinationNodeId: `work:${DEMO_WORK_IDS[1]}`,
      routeComplete: false
    };
  }
  demo.tab = 'plan';
  advanceDemo(ctx, {step: 9, stage: 'plan-updated'});
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo(0, 0);
  }
}

export function showSecondWorkRouteOnMap(ctx) {
  const onboarding = ensureOnboardingDemoState(ctx);
  if (!onboarding?.active) return;
  const demo = onboarding.demo;
  demo.tab = 'map';
  demo.floor = 0;
  setMapCameraView(DEMO_FLOOR_0_VIEW);
  advanceDemo(ctx, {step: 10, stage: 'complete'});
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo(0, 0);
  }
}

function startDemoAudioPlayback(ctx) {
  const onboarding = ensureOnboardingDemoState(ctx);
  if (!onboarding?.active) return;
  const demo = onboarding.demo;
  clearDemoTimers();
  stopDemoAudio();

  demo.playing = DEMO_WORK_IDS[0];
  demo.audioStarted = true;
  demo.audioTime = Math.max(2, demo.audioTime || 2);
  demo.audioDuration = 60;

  if (typeof Audio !== 'undefined' && typeof ctx.audioSourceFor === 'function') {
    const src = ctx.audioSourceFor(DEMO_WORK_IDS[0], null, ctx.state.lang);
    if (src?.available && src.url) {
      try {
        demoAudioEl = new Audio(src.url);
        demoAudioEl.playsInline = true;
        demoAudioEl.playbackRate = ctx.state.playbackRate || 1;
        demoAudioEl.addEventListener('loadedmetadata', () => {
          if (Number.isFinite(demoAudioEl?.duration) && demoAudioEl.duration > 0) {
            demo.audioDuration = Math.round(demoAudioEl.duration);
          }
        });
        demoAudioEl.play().catch(() => { /* fallback to visual timer */ });
      } catch {
        demoAudioEl = null;
      }
    }
  }

  advanceDemo(ctx, {step: 7, stage: 'playing'});

  demoTickTimer = setInterval(() => {
    if (!ctx.state.onboarding?.active || !demo.playing) {
      clearInterval(demoTickTimer);
      demoTickTimer = null;
      return;
    }
    const nextTime = demoAudioEl && !demoAudioEl.paused && Number.isFinite(demoAudioEl.currentTime) && demoAudioEl.currentTime > 0
      ? demoAudioEl.currentTime
      : Math.min(demo.audioDuration, demo.audioTime + 0.5);
    demo.audioTime = nextTime;
    const ratio = demo.audioDuration > 0 ? Math.round((nextTime / demo.audioDuration) * 1000) : 0;
    if (typeof document !== 'undefined') {
      document.querySelectorAll('[data-seek]').forEach(input => {
        input.value = String(ratio);
        input.style.setProperty('--seek-pct', `${(ratio / 10).toFixed(1)}%`);
      });
    }
  }, 300);

  demoAdvanceTimer = setTimeout(() => {
    demoAdvanceTimer = null;
    if (ctx.state.onboarding?.active && ctx.state.onboarding.step === 7 && ctx.state.onboarding.stage === 'playing') {
      advanceDemo(ctx, {step: 8, stage: 'next-route'});
    }
  }, 1800);
}

export function createOnboardingDemoContext(ctx) {
  const onboarding = ensureOnboardingDemoState(ctx);
  const demo = onboarding.demo;
  const lang = ctx.state.lang;
  const tr = (key, params) => t(key, params, lang);
  const demoWorkIds = DEMO_WORK_IDS.filter(id => Boolean(ctx.byId?.[id]));
  const ids = demoWorkIds.length ? demoWorkIds : [...DEMO_WORK_IDS];
  const routable = ctx.navigationIndex
    ? ids.filter(id => ctx.navigationIndex.nodes.has(`work:${id}`))
    : ids;

  const demoPlan = {
    id: 'onboarding-demo',
    kind: 'preset',
    isCustom: false,
    isShared: false,
    minutes: 30,
    estimatedMinutes: 20,
    label: tr('tour.demoPlanLabel'),
    ids,
    routableIds: routable
  };

  const demoState = {
    ...ctx.state,
    tab: demo.tab,
    floor: demo.floor,
    viewed: new Set(demo.viewed),
    selected: demo.selected,
    navigation: demo.navigation,
    facilityFilter: demo.facilityFilter,
    preferElevator: demo.preferElevator,
    highlightVerticalAccess: onboarding.step <= 6,
    playing: demo.playing,
    player: {workId: demo.audioStarted || demo.playing ? DEMO_WORK_IDS[0] : null},
    audio: demoAudioEl,
    planEditOpen: false,
    planAddOpen: false,
    planAddMode: null,
    bulkSaveOpen: false,
    bulkDownload: {active: false, done: 0, total: 0},
    optionalWorkIds: {},
    support: {open: false, editing: false, room: '', error: '', candidates: [], selectedCandidateId: null},
    detailWorkId: null,
    audioSettingsOpen: false,
    catalogAddWorkId: null,
    sharedPlan: null,
    notice: null
  };

  const demoNavOptions = () => ({preferElevator: demo.preferElevator, lang});
  const demoPlanWorks = () => demoPlan.ids.map(id => ctx.byId?.[id]).filter(Boolean);
  const demoNavigationView = () => (ctx.navigationIndex
    ? buildNavigationView(ctx.navigationIndex, demo.navigation, demoNavOptions())
    : {available: false, complete: false, transitions: [], activeRouteFloors: []});
  const demoEstimates = () => (ctx.navigationIndex
    ? planStopEstimates(demoPlan, ctx.navigationIndex, demoNavOptions())
    : {});

  const demoAudio = {
    player: demoAudioEl || {currentTime: demo.audioTime, duration: demo.audioDuration, paused: !demo.playing},
    miniPlayerContext: () => {
      if (!demo.audioStarted && !demo.playing) return null;
      const work = ctx.byId?.[DEMO_WORK_IDS[0]];
      if (!work) return null;
      return {
        work,
        source: 'plan',
        ids: demoPlan.ids,
        index: 0,
        prevId: null,
        nextId: demoPlan.ids[1] || null,
        isLastInPlan: false
      };
    },
    getSavedPosition: () => ({time: demo.audioTime || 0, duration: demo.audioDuration || 60}),
    syncSeekBars: () => {},
    toggleAudio: id => {
      if (id !== DEMO_WORK_IDS[0]) return;
      if (onboarding.step === 7 && onboarding.stage !== 'playing') {
        startDemoAudioPlayback(ctx);
      } else if (demo.playing) {
        stopDemoAudio();
        demo.playing = null;
        ctx.render({skipTransition: true});
      } else {
        startDemoAudioPlayback(ctx);
      }
    }
  };

  const demoBilling = {
    ...(ctx.billing || {}),
    isPaidUser: () => true,
    canCustomizePlan: () => true,
    canPlayAudio: () => true
  };

  const demoPlanActions = {
    toggleViewed: workId => {
      if (workId === DEMO_WORK_IDS[0] && onboarding.step >= 7 && onboarding.step <= 8) {
        advanceToSecondWorkPlan(ctx);
      }
    },
    stepMapRoute: delta => {
      if (delta > 0 && onboarding.step === 8) {
        advanceToSecondWorkPlan(ctx);
      }
    },
    lookupRoom: () => {},
    confirmLocationCorrection: () => {},
    setPreferElevator: () => {},
    selectRouteWork: () => {},
    handleToggleMyPlan: () => {},
    handleOptimizeMyPlan: () => {},
    handleMoveMyPlan: () => {},
    removeWorkFromActivePlan: () => {},
    addWorkToActivePlan: () => {},
    removeOptionalWorkFromActivePlan: () => {},
    copySharedToMyPlan: () => {}
  };

  const demoRender = () => {
    const prevFloor = demo.floor;
    demo.floor = demoState.floor;
    demo.facilityFilter = demoState.facilityFilter;
    if (onboarding.step === 1 && demo.floor === -1 && prevFloor !== -1) {
      setMapCameraView(DEMO_FLOOR_M1_VIEW);
      advanceDemo(ctx, {step: 2, stage: 'map-m1'});
      return;
    }
    if (onboarding.step === 3 && demo.floor === 0 && prevFloor !== 0) {
      setMapCameraView(DEMO_FLOOR_0_TRANSFER_VIEW);
      advanceDemo(ctx, {step: 4, stage: 'map-0'});
      return;
    }
    if (onboarding.step === 5 && demo.floor === 1 && prevFloor !== 1) {
      setMapCameraView(DEMO_FLOOR_1_VIEW);
      advanceDemo(ctx, {step: 6, stage: 'open-plan'});
      return;
    }
    ctx.render({skipTransition: true});
  };

  return {
    ...ctx,
    state: demoState,
    audio: demoAudio,
    billing: demoBilling,
    planActions: demoPlanActions,
    currentPlan: () => demoPlan,
    planWorks: demoPlanWorks,
    optionalIdsFor: () => [],
    optionalRoutableIds: () => [],
    routableIds: () => [...demoPlan.routableIds],
    currentEstimates: demoEstimates,
    navigationView: demoNavigationView,
    hasAudioFor: () => true,
    persistState: () => {},
    openWorkDetail: () => {},
    render: demoRender
  };
}

export function wireOnboardingDemoShell(ctx, demoCtx) {
  const onboarding = ctx.state.onboarding;
  if (!onboarding?.active) return;
  const demo = onboarding.demo;

  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.onclick = event => {
      event.preventDefault();
      const nextTab = btn.dataset.tab;
      if (onboarding.step === 6 && nextTab === 'plan') {
        demo.tab = 'plan';
        advanceDemo(ctx, {step: 7, stage: 'play'});
        if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
          window.scrollTo(0, 0);
        }
      } else if (onboarding.step === 9 && nextTab === 'map') {
        showSecondWorkRouteOnMap(ctx);
      }
    };
  });

  document.querySelectorAll('[data-toggle-viewed]').forEach(btn => {
    btn.onclick = event => {
      event.stopPropagation();
      demoCtx.planActions.toggleViewed(btn.dataset.toggleViewed);
    };
  });

  document.querySelectorAll('[data-mini-play]').forEach(btn => {
    btn.onclick = event => {
      event.stopPropagation();
      demoCtx.audio.toggleAudio(btn.dataset.miniPlay);
    };
  });

  document.querySelectorAll('[data-change-course], [data-open-audio-settings], [data-show-map], [data-open-detail], [data-remove-plan-work], [data-open-plan-edit], [data-open-plan-add], [data-open-share-modal], [data-bulk-download]').forEach(el => {
    el.onclick = event => {
      event.preventDefault();
      event.stopPropagation();
    };
  });
}

function stepSpec(onboarding, tr) {
  const step = Math.max(0, Math.min(DEMO_STEP_COUNT - 1, Number(onboarding.step) || 0));
  if (step === 0) {
    return {
      step,
      selector: '.map-frame',
      allowDockBottom: true,
      title: tr('tour.demoStep1Title'),
      body: tr('tour.demoStep1Body'),
      action: 'confirm-map',
      actionLabel: tr('tour.demoConfirmLocation')
    };
  }
  if (step === 1) {
    return {
      step,
      selector: '.floor-tabs button[data-floor="-1"]',
      title: tr('tour.demoStepFloorM1Title'),
      body: tr('tour.demoStepFloorM1Body')
    };
  }
  if (step === 2) {
    return {
      step,
      selector: '.map-frame',
      allowDockBottom: true,
      title: tr('tour.demoStepMapM1Title'),
      body: tr('tour.demoStepMapM1Body'),
      action: 'confirm-map-m1',
      actionLabel: tr('tour.demoConfirmLocation')
    };
  }
  if (step === 3) {
    return {
      step,
      selector: '.floor-tabs button[data-floor="0"]',
      title: tr('tour.demoStepFloor0Title'),
      body: tr('tour.demoStepFloor0Body')
    };
  }
  if (step === 4) {
    return {
      step,
      selector: '.map-frame',
      allowDockBottom: true,
      title: tr('tour.demoStepMap0Title'),
      body: tr('tour.demoStepMap0Body'),
      action: 'confirm-map-0',
      actionLabel: tr('tour.demoConfirmLocation')
    };
  }
  if (step === 5) {
    return {
      step,
      selector: '.floor-tabs button[data-floor="1"]',
      title: tr('tour.demoStep2Title'),
      body: tr('tour.demoStep2Body')
    };
  }
  if (step === 6) {
    return {
      step,
      selector: '.bottom-tabs button[data-tab="plan"]',
      title: tr('tour.demoStep3Title'),
      body: tr('tour.demoStep3Body')
    };
  }
  if (step === 7 && onboarding.stage === 'playing') {
    return {
      step,
      selector: '.mini-player',
      title: tr('tour.demoPlayingTitle'),
      body: tr('tour.demoPlayingBody'),
      action: 'to-next-route',
      actionLabel: tr('tour.nextBtn')
    };
  }
  if (step === 7) {
    return {
      step,
      selector: '[data-quick-play="mona"]',
      title: tr('tour.demoStep3PlayTitle'),
      body: tr('tour.demoStep3PlayBody')
    };
  }
  if (step === 8) {
    return {
      step,
      selector: '.done-quick-cta[data-toggle-viewed="mona"]',
      title: tr('tour.demoStep4Title'),
      body: tr('tour.demoStep4Body')
    };
  }
  if (step === 9) {
    return {
      step,
      selector: '.progress-next-strip',
      title: tr('tour.demoStep4PlanTitle'),
      body: tr('tour.demoStep4PlanBody'),
      action: 'show-second-route',
      actionLabel: tr('tour.demoShowSecondRouteBtn')
    };
  }
  return {
    step,
    selector: '.map-frame',
    allowDockBottom: true,
    title: tr('tour.demoStep5Title'),
    body: tr('tour.demoStep5Body'),
    action: 'complete',
    actionLabel: tr('tour.demoCompleteBtn')
  };
}

export function onboardingDemoBannerMarkup(ctx) {
  const {state} = ctx;
  if (!state.onboarding?.active || state.appPhase !== 'main') return '';
  const tr = (key, params) => t(key, params, state.lang);
  return `<aside class="tour-demo-banner" role="status" aria-live="polite">
    <div class="tour-demo-banner-copy">
      <span class="tour-demo-banner-badge">${esc(tr('tour.demoBadge'))}</span>
      <span>${esc(tr('tour.demoBannerText'))}</span>
    </div>
    <button type="button" class="tour-skip-btn" data-tour-skip>${esc(tr('tour.skipBtn'))}</button>
  </aside>`;
}

export function firstStopPopupMarkup(ctx) {
  const {state} = ctx;
  const workId = state.firstStopPopupWorkId;
  if (!workId || state.appPhase !== 'main' || state.onboarding?.active) return '';
  const rawWork = ctx.byId?.[workId];
  if (!rawWork) return '';
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const work = localizeWork(rawWork, lang);
  const locationText = workStatus(work, lang);
  const nav = typeof ctx.navigationView === 'function' ? ctx.navigationView() : null;
  const firstStepHint = nav?.available && !nav?.complete
    ? (nav.transitions?.[0]?.message || nav.nextAction || '')
    : '';

  return `<div class="sheet-backdrop first-stop-backdrop" data-first-stop-close></div>
  <section class="first-stop-dialog" role="dialog" aria-modal="true" aria-label="${esc(tr('tour.firstStopAria'))}">
    <button type="button" class="first-stop-close-btn" data-first-stop-close aria-label="${esc(tr('app.close'))}">${closeIconSvg()}</button>
    <span class="first-stop-badge">${esc(tr('tour.firstStopBadge'))}</span>
    <div class="first-stop-media">
      ${thumbMarkup(ctx, work, 'thumb-first-stop')}
    </div>
    <h2 class="first-stop-title">${esc(work.title)}</h2>
    ${creatorMeta(work, lang) ? `<p class="first-stop-creator">${esc(creatorMeta(work, lang))}</p>` : ''}
    <div class="first-stop-dest">
      <span class="first-stop-dest-label">${esc(tr('tour.firstStopWhereLabel'))}</span>
      <strong>${esc(locationText)}</strong>
      ${firstStepHint ? `<small>${esc(firstStepHint)}</small>` : ''}
    </div>
    <div class="first-stop-actions">
      <button type="button" class="primary first-stop-map-btn" data-first-stop-map="${esc(work.id)}">${esc(tr('tour.firstStopMapBtn'))}</button>
      <button type="button" class="secondary first-stop-plan-btn" data-first-stop-plan>${esc(tr('tour.firstStopPlanBtn'))}</button>
    </div>
  </section>`;
}

export function wireFirstStopPopup(ctx, root = document) {
  if (!ctx?.state?.firstStopPopupWorkId || typeof document === 'undefined') return;
  const close = () => {
    ctx.state.firstStopPopupWorkId = null;
    ctx.render({overlayOnly: true});
  };
  root.querySelectorAll('[data-first-stop-close]').forEach(el => {
    el.addEventListener('click', close);
  });
  root.querySelector('[data-first-stop-plan]')?.addEventListener('click', () => {
    ctx.state.firstStopPopupWorkId = null;
    ctx.state.tab = 'plan';
    ctx.state.planEditOpen = false;
    ctx.state.planAddOpen = false;
    ctx.persistState?.();
    ctx.render();
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo(0, 0);
    }
  });
  root.querySelector('[data-first-stop-map]')?.addEventListener('click', () => {
    const workId = ctx.state.firstStopPopupWorkId;
    ctx.state.firstStopPopupWorkId = null;
    if (workId) ctx.planActions?.selectRouteWork?.(workId, {focusFloor: false});
    ctx.state.tab = 'map';
    ctx.persistState?.();
    ctx.render();
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo(0, 0);
    }
  });
}

function ensureOnboardingMotionPlan(onboarding) {
  if (!onboarding) return null;
  if (!Array.isArray(onboarding.motionPlan) || onboarding.motionPlan.length < DEMO_STEP_COUNT) {
    const plan = planOnboardingCurioMotions({
      stepCount: DEMO_STEP_COUNT,
      audioSteps: [7],
      slowTurnCandidates: [0, 2, 4, 9, 10],
      seed: onboarding.motionSeed ?? null
    });
    onboarding.motionSeed = plan.seed;
    onboarding.motionPlan = plan.motions;
  }
  return onboarding.motionPlan;
}

function onboardingCurioPose(onboarding, step) {
  const motions = ensureOnboardingMotionPlan(onboarding);
  const idx = Math.max(0, Math.min(DEMO_STEP_COUNT - 1, Number(step) || 0));
  const pose = (onboarding?.stage === 'playing' && idx === 7)
    ? 'listenToMusic'
    : (motions?.[idx] || 'groundedIdle');
  const facing = idx === 1 || idx === 3 || idx === 5
    ? 'quarter-right'
    : idx === 7
      ? 'quarter-left'
      : 'front';
  return {pose, facing};
}

export function onboardingTourMarkup(ctx) {
  const {state} = ctx;
  if (!state.onboarding?.active || state.appPhase !== 'main') return '';
  const tr = (key, params) => t(key, params, state.lang);
  const onboarding = state.onboarding;
  const spec = stepSpec(onboarding, tr);
  const bounceCls = onboarding.bounceMode === 'enter' ? 'is-pop-bounce' : 'is-step-bounce';
  const curio = onboardingCurioPose(onboarding, spec.step);

  return `<div class="tour-overlay tour-live-overlay" data-tour-overlay data-tour-step="${spec.step}" data-tour-target="${esc(spec.selector)}" role="dialog" aria-modal="false" aria-label="${esc(tr('tour.dialogAria'))}">
    <div class="tour-mask tour-mask-top" data-tour-mask="top" aria-hidden="true"></div>
    <div class="tour-mask tour-mask-right" data-tour-mask="right" aria-hidden="true"></div>
    <div class="tour-mask tour-mask-bottom" data-tour-mask="bottom" aria-hidden="true"></div>
    <div class="tour-mask tour-mask-left" data-tour-mask="left" aria-hidden="true"></div>
    <div class="tour-spotlight is-spotlight-pop" data-tour-spotlight aria-hidden="true"></div>
    <section class="tour-popover tour-popover-with-curio ${bounceCls}" data-tour-popover>
      <div class="tour-popover-layout">
        <div class="tour-popover-content">
          <div class="tour-popover-head">
            <span class="tour-step-badge">${esc(tr('tour.stepCounter', {current: spec.step + 1, total: DEMO_STEP_COUNT}))}</span>
            <button type="button" class="tour-skip-btn" data-tour-skip>${esc(tr('tour.skipBtn'))}</button>
          </div>
          <h2>${esc(spec.title)}</h2>
          <p>${esc(spec.body)}</p>
          <div class="tour-dots" aria-hidden="true">${Array.from({length: DEMO_STEP_COUNT}, (_, i) => `<span class="${i === spec.step ? 'active' : i < spec.step ? 'done' : ''}"></span>`).join('')}</div>
          ${spec.action ? `<div class="tour-actions"><button type="button" class="primary compact-btn tour-demo-confirm" data-demo-action="${esc(spec.action)}">${esc(spec.actionLabel)}</button></div>` : ''}
        </div>
        <div class="tour-curio-companion">
          ${curioSlotMarkup({pose: curio.pose, facing: curio.facing, size: 'sm', variant: 'tour'})}
        </div>
      </div>
    </section>
  </div>`;
}

function positionSpotlightAndPopover(overlay, spec) {
  if (!overlay || typeof window === 'undefined') return;
  const spotlight = overlay.querySelector('[data-tour-spotlight]');
  const popover = overlay.querySelector('[data-tour-popover]');
  const masks = {
    top: overlay.querySelector('[data-tour-mask="top"]'),
    right: overlay.querySelector('[data-tour-mask="right"]'),
    bottom: overlay.querySelector('[data-tour-mask="bottom"]'),
    left: overlay.querySelector('[data-tour-mask="left"]')
  };
  if (!spotlight || !popover) return;

  const vw = window.innerWidth || 390;
  const vh = window.innerHeight || 800;
  const target = spec.selector ? document.querySelector(spec.selector) : null;

  if (!target) {
    Object.values(masks).forEach(m => { if (m) m.style.display = 'none'; });
    spotlight.style.display = 'none';
    const popW = Math.min(340, vw - 24);
    popover.style.left = `${Math.max(12, Math.round((vw - popW) / 2))}px`;
    popover.style.top = `${Math.max(16, Math.round(vh - (popover.offsetHeight || 190) - 20))}px`;
    popover.classList.add('is-positioned');
    return;
  }

  const rect = target.getBoundingClientRect();
  const pad = spec.allowDockBottom ? 4 : 6;
  const x0 = Math.max(0, Math.floor(rect.left - pad));
  const y0 = Math.max(0, Math.floor(rect.top - pad));
  const x1 = Math.min(vw, Math.ceil(rect.right + pad));
  const y1 = Math.min(vh, Math.ceil(rect.bottom + pad));
  const w = Math.max(0, x1 - x0);
  const h = Math.max(0, y1 - y0);

  spotlight.style.display = 'block';
  spotlight.style.left = `${x0}px`;
  spotlight.style.top = `${y0}px`;
  spotlight.style.width = `${w}px`;
  spotlight.style.height = `${h}px`;

  if (masks.top) {
    masks.top.style.display = 'block';
    masks.top.style.top = '0px';
    masks.top.style.left = '0px';
    masks.top.style.width = `${vw}px`;
    masks.top.style.height = `${y0}px`;
  }
  if (masks.bottom) {
    masks.bottom.style.display = 'block';
    masks.bottom.style.top = `${y1}px`;
    masks.bottom.style.left = '0px';
    masks.bottom.style.width = `${vw}px`;
    masks.bottom.style.height = `${Math.max(0, vh - y1)}px`;
  }
  if (masks.left) {
    masks.left.style.display = 'block';
    masks.left.style.top = `${y0}px`;
    masks.left.style.left = '0px';
    masks.left.style.width = `${x0}px`;
    masks.left.style.height = `${h}px`;
  }
  if (masks.right) {
    masks.right.style.display = 'block';
    masks.right.style.top = `${y0}px`;
    masks.right.style.left = `${x1}px`;
    masks.right.style.width = `${Math.max(0, vw - x1)}px`;
    masks.right.style.height = `${h}px`;
  }

  const popW = popover.offsetWidth || Math.min(340, vw - 24);
  const popH = popover.offsetHeight || 170;
  const margin = 12;
  const centerX = x0 + w / 2 - popW / 2;
  const left = Math.max(margin, Math.min(vw - popW - margin, Math.round(centerX)));

  let top;
  if (spec.allowDockBottom) {
    const belowSpace = vh - y1 - margin;
    top = belowSpace >= popH + 8
      ? Math.round(y1 + 10)
      : Math.max(margin, Math.round(vh - popH - margin));
  } else if (vh - y1 >= popH + margin + 10) {
    top = Math.round(y1 + 10);
  } else if (y0 >= popH + margin + 10) {
    top = Math.round(y0 - popH - 10);
  } else {
    top = Math.max(margin, Math.round(vh - popH - margin));
  }

  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
  popover.classList.add('is-positioned');
}

export function wireOnboardingTour(ctx) {
  clearPositionListeners();
  const onboarding = ctx.state.onboarding;
  if (!onboarding?.active || ctx.state.appPhase !== 'main' || typeof document === 'undefined') return;

  const tr = (key, params) => t(key, params, ctx.state.lang);
  const spec = stepSpec(onboarding, tr);

  document.querySelectorAll('[data-tour-skip]').forEach(btn => {
    btn.addEventListener('click', () => finishOnboardingTour(ctx, {withLoader: false, goToPlan: false, showFirstStop: true}));
  });

  document.querySelectorAll('[data-demo-action]').forEach(button => {
    button.addEventListener('click', () => {
      const action = button.dataset.demoAction;
      if (action === 'confirm-map') {
        advanceDemo(ctx, {step: 1, stage: 'floor-to-m1'});
      } else if (action === 'confirm-map-m1') {
        advanceDemo(ctx, {step: 3, stage: 'floor-to-0'});
      } else if (action === 'confirm-map-0') {
        advanceDemo(ctx, {step: 5, stage: 'floor-to-1'});
      } else if (action === 'to-next-route') {
        clearDemoTimers();
        advanceDemo(ctx, {step: 8, stage: 'next-route'});
      } else if (action === 'show-second-route') {
        showSecondWorkRouteOnMap(ctx);
      } else if (action === 'complete') {
        finishOnboardingTour(ctx, {withLoader: true, goToPlan: true, showFirstStop: true});
      }
    });
  });

  const overlay = document.querySelector('[data-tour-overlay]');
  if (!overlay) return;
  mountCurioInstances(overlay, {maxPerRoot: 1});

  const target = spec.selector ? document.querySelector(spec.selector) : null;
  if (target && !spec.allowDockBottom && typeof target.scrollIntoView === 'function') {
    const rect = target.getBoundingClientRect();
    const vh = window.innerHeight || 800;
    if (rect.top < 72 || rect.bottom > vh - 24) {
      target.scrollIntoView({block: 'center', inline: 'nearest', behavior: 'auto'});
    }
  }

  const update = () => positionSpotlightAndPopover(overlay, spec);
  update();
  const raf1 = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(update) : null;
  const settleTimer = setTimeout(update, 180);

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', update, {passive: true});
    window.addEventListener('scroll', update, {passive: true});
    window.addEventListener('orientationchange', update, {passive: true});
    positionCleanup = () => {
      if (raf1 && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf1);
      clearTimeout(settleTimer);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update);
      window.removeEventListener('orientationchange', update);
    };
  }
}
