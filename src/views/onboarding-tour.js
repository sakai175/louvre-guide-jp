import {t} from '../i18n.js';
import {esc} from '../app/ui-helpers.js';

export const ONBOARDING_STEPS = Object.freeze([
  {id: 'map', selector: '.map-frame', titleKey: 'tour.step1Title', bodyKey: 'tour.step1Body', pad: 4},
  {id: 'floors', selectors: ['.floor-tabs', '.map-subbar', '.floor-next-badge'], titleKey: 'tour.step2Title', bodyKey: 'tour.step2Body', pad: 6},
  {id: 'plan', selector: '[data-tab="plan"]', titleKey: 'tour.step3Title', bodyKey: 'tour.step3Body', pad: 4}
]);

export const PLAN_ONBOARDING_STEPS = Object.freeze([
  {id: 'plan-add', selector: '[data-open-plan-add]', titleKey: 'tour.planStep1Title', bodyKey: 'tour.planStep1Body', pad: 4},
  {id: 'plan-play', selector: '.plan-card [data-quick-play]', titleKey: 'tour.planStep2Title', bodyKey: 'tour.planStep2Body', pad: 4},
  {id: 'plan-done', selector: '.progress-next-actions [data-toggle-viewed]', titleKey: 'tour.planStep3Title', bodyKey: 'tour.planStep3Body', pad: 4}
]);

function getTourSteps(onboarding) {
  return onboarding?.tour === 'plan' ? PLAN_ONBOARDING_STEPS : ONBOARDING_STEPS;
}

function isTourVisibleForState(state) {
  if (!state.onboarding?.active || state.appPhase !== 'main') return false;
  if (state.incomingSharedPlan || state.shareModal?.open) return false;
  const tour = state.onboarding.tour === 'plan' ? 'plan' : 'map';
  if (tour === 'plan') {
    if (state.tab !== 'plan' || state.planAddOpen || state.bulkSaveOpen) return false;
  } else if (state.tab !== 'map') {
    return false;
  }
  return true;
}

let repositionCleanup = null;

export function cleanupOnboardingPositioning() {
  if (repositionCleanup) {
    repositionCleanup();
    repositionCleanup = null;
  }
}

export function startOnboardingTour(ctx, tour = 'map') {
  const {state} = ctx;
  const targetTour = tour === 'plan' ? 'plan' : 'map';
  state.tab = targetTour === 'plan' ? 'plan' : 'map';
  state.detailWorkId = null;
  state.audioSettingsOpen = false;
  state.onboarding = {active: true, tour: targetTour, step: 0, bounceMode: 'enter'};
  ctx.render();
  window.scrollTo({top: 0});
}

export function finishOnboardingTour(ctx) {
  const {state} = ctx;
  const finishedTour = state.onboarding?.tour === 'plan' ? 'plan' : 'map';
  cleanupOnboardingPositioning();
  state.onboarding = {active: false, tour: 'map', step: 0};
  if (finishedTour === 'plan') state.hasSeenPlanOnboarding = true;
  else state.hasSeenOnboarding = true;
  ctx.persistState();
  ctx.render();
}

export function onboardingTourMarkup(ctx) {
  const {state} = ctx;
  if (!isTourVisibleForState(state)) return '';

  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const steps = getTourSteps(state.onboarding);
  const idx = Math.max(0, Math.min(steps.length - 1, state.onboarding.step || 0));
  const step = steps[idx];
  const isFirst = idx === 0;
  const isLast = idx === steps.length - 1;

  return `<div class="tour-overlay" data-tour-overlay role="dialog" aria-modal="true" aria-label="${esc(tr('tour.dialogAria'))}">
    <div class="tour-backdrop" data-tour-backdrop></div>
    <div class="tour-spotlight" data-tour-spotlight aria-hidden="true"></div>
    <section class="tour-popover" data-tour-popover>
      <div class="tour-popover-head">
        <span class="tour-step-badge">${esc(tr('tour.stepCounter', {current: idx + 1, total: steps.length}))}</span>
        <button type="button" class="tour-skip-btn" data-tour-skip>${esc(tr('tour.skipBtn'))}</button>
      </div>
      <h2>${esc(tr(step.titleKey))}</h2>
      <p>${esc(tr(step.bodyKey))}</p>
      <div class="tour-dots" aria-hidden="true">
        ${steps.map((item, i) => `<span class="${i === idx ? 'active' : i < idx ? 'done' : ''}"></span>`).join('')}
      </div>
      <div class="tour-actions">
        ${!isFirst ? `<button type="button" class="secondary compact-btn" data-tour-prev>${esc(tr('tour.prevBtn'))}</button>` : '<span></span>'}
        <button type="button" class="primary compact-btn" data-tour-next>${esc(isLast ? tr('tour.doneBtn') : tr('tour.nextBtn'))}</button>
      </div>
    </section>
  </div>`;
}

const SPOTLIGHT_BORDER_PX = 2;

function getTargetElements(step) {
  const rawEls = Array.isArray(step.selectors)
    ? step.selectors.flatMap(sel => [...document.querySelectorAll(sel)])
    : [document.querySelector(step.selector)].filter(Boolean);
  return rawEls.filter(el => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

function getTargetUnionRect(step) {
  const els = getTargetElements(step);
  if (!els.length) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.left < left) left = r.left;
    if (r.top < top) top = r.top;
    if (r.right > right) right = r.right;
    if (r.bottom > bottom) bottom = r.bottom;
  }
  return {left, top, right, bottom, width: right - left, height: bottom - top, first: els[0], count: els.length, elements: els};
}

function computeSpotlightRadius(rect, outset) {
  if (!rect?.first) return `${12 + outset}px`;
  if (rect.count > 1) return '16px';
  const cs = typeof window !== 'undefined' ? window.getComputedStyle(rect.first) : null;
  const raw = cs?.borderTopLeftRadius || cs?.borderRadius || '';
  const parsed = parseFloat(raw);
  const halfShort = Math.min(rect.width, rect.height) / 2;
  if (!Number.isFinite(parsed) || parsed <= 0) return `${Math.max(8, outset)}px`;
  if ((raw.includes('%') && parsed >= 50) || parsed >= halfShort - 1) {
    return '9999px';
  }
  const outer = Math.round(parsed + outset);
  if (outer >= (Math.min(rect.width, rect.height) + outset * 2) / 2 - 2) {
    return '9999px';
  }
  return `${outer}px`;
}

function positionSpotlightAndPopover(step, {bounceMode = 'none', onReveal = null} = {}) {
  const spotlight = document.querySelector('[data-tour-spotlight]');
  const popover = document.querySelector('[data-tour-popover]');
  const backdrop = document.querySelector('[data-tour-backdrop]');
  if (!spotlight || !popover) return;

  const rect = getTargetUnionRect(step);
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const reveal = () => {
    if (popover.classList.contains('is-positioned')) return;
    void popover.offsetWidth;
    popover.classList.add('is-positioned');
    if (bounceMode === 'enter') {
      popover.classList.add('is-pop-bounce');
      spotlight.classList.add('is-spotlight-pop');
      backdrop?.classList.add('is-backdrop-fade');
    } else if (bounceMode === 'step') {
      popover.classList.add('is-step-bounce');
    }
    onReveal?.();
  };

  if (!rect) {
    spotlight.style.display = 'none';
    if (backdrop) backdrop.style.display = 'block';
    popover.style.left = `${Math.max(12, Math.round((vw - popover.offsetWidth) / 2))}px`;
    popover.style.top = `${Math.max(16, Math.round((vh - popover.offsetHeight) / 2))}px`;
    reveal();
    return;
  }

  const pad = step.pad ?? 4;
  const outset = pad + SPOTLIGHT_BORDER_PX;
  const rawLeft = rect.left - outset;
  const rawTop = rect.top - outset;
  const rawRight = rect.right + outset;
  const rawBottom = rect.bottom + outset;
  const left = Math.max(2, Math.round(rawLeft * 2) / 2);
  const top = Math.max(2, Math.round(rawTop * 2) / 2);
  const right = Math.min(vw - 2, Math.round(rawRight * 2) / 2);
  const bottom = Math.min(vh - 2, Math.round(rawBottom * 2) / 2);
  const width = Math.max(24, right - left);
  const height = Math.max(24, bottom - top);

  if (backdrop) backdrop.style.display = 'none';
  spotlight.style.display = 'block';
  spotlight.style.left = `${left}px`;
  spotlight.style.top = `${top}px`;
  spotlight.style.width = `${width}px`;
  spotlight.style.height = `${height}px`;
  spotlight.style.borderRadius = computeSpotlightRadius(rect, outset);

  const popW = popover.offsetWidth || Math.min(340, vw - 24);
  const popH = popover.offsetHeight || 190;
  const centerX = left + width / 2;
  const popLeft = Math.max(12, Math.min(vw - popW - 12, Math.round(centerX - popW / 2)));

  const spaceBelow = vh - (top + height);
  const spaceAbove = top;
  let popTop;
  if (spaceBelow >= popH + 16) {
    popTop = Math.round(top + height + 12);
  } else if (spaceAbove >= popH + 16) {
    popTop = Math.round(top - popH - 12);
  } else {
    popTop = Math.max(12, Math.min(vh - popH - 12, Math.round((vh - popH) / 2)));
  }

  popover.style.left = `${popLeft}px`;
  popover.style.top = `${popTop}px`;
  reveal();
}

export function wireOnboardingTour(ctx) {
  cleanupOnboardingPositioning();
  const {state} = ctx;
  if (!isTourVisibleForState(state)) return;

  const steps = getTourSteps(state.onboarding);
  const idx = Math.max(0, Math.min(steps.length - 1, state.onboarding.step || 0));
  const step = steps[idx];
  const bounceMode = state.onboarding.bounceMode ?? 'enter';

  document.querySelector('[data-tour-skip]')?.addEventListener('click', () => finishOnboardingTour(ctx));
  document.querySelector('[data-tour-prev]')?.addEventListener('click', () => {
    state.onboarding.step = Math.max(0, idx - 1);
    state.onboarding.bounceMode = 'step';
    ctx.render();
  });
  document.querySelector('[data-tour-next]')?.addEventListener('click', () => {
    if (idx >= steps.length - 1) {
      finishOnboardingTour(ctx);
    } else {
      state.onboarding.step = idx + 1;
      state.onboarding.bounceMode = 'step';
      ctx.render();
    }
  });

  const initialRect = getTargetUnionRect(step);
  if (initialRect && (initialRect.top < 56 || initialRect.bottom > window.innerHeight - 64)) {
    initialRect.first.scrollIntoView({block: 'center', behavior: 'auto'});
  }

  let active = true;
  let syncRafId = 0;
  let trackRafId = 0;
  const sync = () => {
    if (!active) return;
    positionSpotlightAndPopover(step);
  };
  const scheduleSync = () => {
    if (!active || syncRafId) return;
    syncRafId = requestAnimationFrame(() => {
      syncRafId = 0;
      sync();
    });
  };

  // Track layout settlement across screen slide-in transitions (~300ms) so the spotlight never lags behind.
  const startedAt = performance.now();
  const trackEntrance = () => {
    if (!active) return;
    sync();
    if (performance.now() - startedAt < 400) {
      trackRafId = requestAnimationFrame(trackEntrance);
    }
  };

  const rafId = requestAnimationFrame(() => {
    if (!active) return;
    positionSpotlightAndPopover(step, {
      bounceMode,
      onReveal: () => {
        if (state.onboarding) state.onboarding.bounceMode = 'none';
      }
    });
    trackRafId = requestAnimationFrame(trackEntrance);
  });

  const screenEl = document.querySelector('.tab-screen');
  screenEl?.addEventListener('animationend', scheduleSync, {passive: true});
  screenEl?.addEventListener('transitionend', scheduleSync, {passive: true});
  window.addEventListener('resize', scheduleSync, {passive: true});
  window.addEventListener('scroll', scheduleSync, {passive: true, capture: true});
  window.visualViewport?.addEventListener('resize', scheduleSync, {passive: true});
  window.visualViewport?.addEventListener('scroll', scheduleSync, {passive: true});

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(scheduleSync);
    if (document.body) resizeObserver.observe(document.body);
    for (const el of getTargetElements(step)) {
      resizeObserver.observe(el);
    }
  }
  document.fonts?.ready?.then(scheduleSync).catch(() => {});

  repositionCleanup = () => {
    active = false;
    cancelAnimationFrame(rafId);
    cancelAnimationFrame(syncRafId);
    cancelAnimationFrame(trackRafId);
    screenEl?.removeEventListener('animationend', scheduleSync);
    screenEl?.removeEventListener('transitionend', scheduleSync);
    window.removeEventListener('resize', scheduleSync);
    window.removeEventListener('scroll', scheduleSync, true);
    window.visualViewport?.removeEventListener('resize', scheduleSync);
    window.visualViewport?.removeEventListener('scroll', scheduleSync);
    resizeObserver?.disconnect();
  };
}
