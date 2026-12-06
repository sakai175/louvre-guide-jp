import {countPaceZones, timeCourseBounds} from '../my-plan.js';
import {FREE_DEFAULT_MINUTES} from '../app/billing.js';
import {findRoomCandidates} from '../location-support.js';
import {SUPPORTED_LANGS, localizeRoute, t} from '../i18n.js';
import {esc, lockIconSvg, proLockPillMarkup} from '../app/ui-helpers.js';
import {formatCompletedRoomLabel} from './plan-complete-popup.js';

export function languageSelectView(ctx) {
  const lang = ctx.state.lang;
  const tr = key => t(key, null, lang);
  const ordered = SUPPORTED_LANGS;

  return `<main class="course-screen language-screen">
    <h1>${esc(tr('app.splashLangLabel'))}</h1>
    <div class="home-language-list" role="group" aria-label="${esc(tr('app.splashLangLabel'))}">
      ${ordered.map(item => `<button type="button" class="home-language-option ${lang === item.code ? 'active' : ''}" data-set-lang="${item.code}" aria-pressed="${lang === item.code}">${esc(item.label)}</button>`).join('')}
    </div>
    <button type="button" class="primary language-next-btn" data-language-next>${esc(tr('language.next'))}</button>
  </main>`;
}

export function courseSelectView(ctx) {
  const {routes, state, maxRoutableCount} = ctx;
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const timeRoutes = routes.filter(item => item.kind !== 'theme');
  const themeRoutes = routes.filter(item => item.kind === 'theme').map(item => localizeRoute(item, lang));
  const returnButton = state.courseEntry === 'main'
    ? `<button class="text-back-btn" type="button" data-cancel-course>${esc(tr('course.backBtn'))}</button>`
    : (!state.hasChosenLang
        ? `<button class="text-back-btn" type="button" data-back-language>← ${esc(tr('app.splashLangLabel'))}</button>`
        : '');
  const isThemeActive = state.hasChosenCourse && state.planMode === 'preset' && themeRoutes.some(r => r.id === state.routeId);
  const billing = ctx.billing;
  const isPaid = billing ? billing.isPaidUser() : Boolean(state.isPaidUser);
  const canUseDuration = minutes => (billing ? billing.canUseDuration(minutes) : (isPaid || Number(minutes) === FREE_DEFAULT_MINUTES));
  const canUseTheme = billing ? billing.canUseThemeCourse() : isPaid;
  const canCreateMyPlan = billing ? billing.canCreateCustomPlan() : isPaid;
  const hasCompletedHistory = state.courseEntry === 'main' && Boolean(state.navigation?.routeComplete || state.lastCompletedRoute);
  const createMode = hasCompletedHistory && state.courseCreateMode === 'continue' ? 'continue' : 'new';
  const isContinueMode = createMode === 'continue';
  const lastCompleted = state.lastCompletedRoute;
  const hasLastRoomNode = Boolean(
    lastCompleted?.lastNodeId
    && lastCompleted.lastNodeId !== 'entrance:pyramid:fm2'
    && ctx.navigationIndex?.nodes?.has(lastCompleted.lastNodeId)
  );
  const lastRoomLabel = hasLastRoomNode ? formatCompletedRoomLabel(ctx, lastCompleted) : '';
  const startMode = state.courseStartMode === 'custom' && state.courseStartNodeId
    ? 'custom'
    : (state.courseStartMode === 'last-room' && hasLastRoomNode ? 'last-room' : 'entrance');
  const unviewedRoutableCount = (ctx.works || []).filter(
    w => w && w.locationPrecision === 'room' && ctx.navigationIndex?.nodes?.has(`work:${w.id}`) && !state.viewed?.has(w.id)
  ).length;
  const effectivePoolMax = isContinueMode ? Math.max(1, unviewedRoutableCount) : maxRoutableCount;
  const selectedMinutes = canUseDuration(state.draftMinutes) ? state.draftMinutes : FREE_DEFAULT_MINUTES;
  const baseBounds = timeCourseBounds(selectedMinutes, effectivePoolMax);
  const resolvedBounds = billing ? billing.resolveDurationBounds(selectedMinutes, baseBounds) : baseBounds;
  const bounds = isContinueMode && unviewedRoutableCount > 0 && unviewedRoutableCount < resolvedBounds.max
    ? {
        ...resolvedBounds,
        min: Math.min(resolvedBounds.min, unviewedRoutableCount),
        max: unviewedRoutableCount,
        recommended: Math.min(resolvedBounds.recommended, unviewedRoutableCount)
      }
    : resolvedBounds;
  const selectedCount = Math.max(bounds.min, Math.min(bounds.max, Math.round(state.draftCount || bounds.recommended)));
  const paceZones = countPaceZones(bounds);
  const zoneEndPct = key => {
    const zone = paceZones.find(item => item.key === key);
    return bounds.max > bounds.min && zone
      ? Math.min(100, ((zone.max + 0.5 - bounds.min) / (bounds.max - bounds.min)) * 100)
      : 100;
  };
  const modeSection = hasCompletedHistory ? `
    <section class="course-mode-section" aria-label="${esc(tr('course.modeAria'))}">
      <div class="course-mode-tabs" role="tablist">
        <button type="button" class="course-mode-tab ${!isContinueMode ? 'active' : ''}" data-course-create-mode="new" role="tab" aria-selected="${!isContinueMode}">
          <strong>${esc(tr('course.modeNewTitle'))}</strong>
          <small>${esc(tr('course.modeNewSub'))}</small>
        </button>
        <button type="button" class="course-mode-tab ${isContinueMode ? 'active' : ''}" data-course-create-mode="continue" role="tab" aria-selected="${isContinueMode}">
          <strong>${esc(tr('course.modeContinueTitle'))}</strong>
          <small>${esc(tr('course.modeContinueSub', {count: unviewedRoutableCount}))}</small>
        </button>
      </div>
    </section>` : '';

  const startPointSection = isContinueMode ? `
    <section class="step-block course-start-section" aria-label="${esc(tr('course.startAria'))}">
      <div class="step-head"><span class="step-num">${esc(tr('course.startStepBadge'))}</span><strong>${esc(tr('course.startTitle'))}</strong></div>
      <div class="course-start-grid">
        ${hasLastRoomNode ? `<button type="button" class="course-start-card ${startMode === 'last-room' ? 'active' : ''}" data-course-start-mode="last-room" aria-pressed="${startMode === 'last-room'}">
          <div class="course-start-card-head">
            <span class="course-start-rec-badge">${esc(tr('course.startRecBadge'))}</span>
            <strong>${esc(tr('course.startLastRoomTitle'))}</strong>
          </div>
          <small>${esc(lastRoomLabel)}</small>
        </button>` : ''}
        <button type="button" class="course-start-card ${startMode === 'entrance' ? 'active' : ''}" data-course-start-mode="entrance" aria-pressed="${startMode === 'entrance'}">
          <div class="course-start-card-head">
            <span class="course-start-rec-badge">${esc(tr('course.startRecBadge'))}</span>
            <strong>${esc(tr('course.startEntranceTitle'))}</strong>
          </div>
          <small>${esc(tr('course.startEntranceSub'))}</small>
        </button>
      </div>
      <div class="course-start-custom-box">
        <label class="course-start-custom-label" for="course-start-room-input">${esc(tr('course.startCustomLabel'))}</label>
        <div class="course-start-custom-row">
          <input id="course-start-room-input" type="text" inputmode="numeric" value="${esc(state.courseStartRoomQuery || '')}" placeholder="${esc(tr('course.startCustomPlaceholder'))}" data-course-start-room-input>
          <button type="button" class="secondary compact-btn" data-course-start-room-search>${esc(tr('course.startCustomSearchBtn'))}</button>
        </div>
        ${state.courseStartRoomError ? `<p class="course-start-error" role="alert">${esc(state.courseStartRoomError)}</p>` : ''}
        ${startMode === 'custom' && state.courseStartCustomLabel ? `<p class="course-start-selected-note">${esc(tr('course.startCustomSelected', {room: state.courseStartCustomLabel}))}</p>` : ''}
        ${Array.isArray(state.courseStartRoomCandidates) && state.courseStartRoomCandidates.length ? `
          <div class="course-start-candidates">
            ${state.courseStartRoomCandidates.map(cand => `<button type="button" class="course-start-cand-btn ${startMode === 'custom' && state.courseStartNodeId === cand.nodeId ? 'active' : ''}" data-pick-start-candidate="${esc(cand.nodeId)}" data-pick-start-label="${esc(cand.label)}">${esc(cand.label)}</button>`).join('')}
          </div>` : ''}
      </div>
    </section>` : '';

  return `<main class="course-screen">
    ${returnButton}
    <h1>${esc(tr('course.title'))}</h1>
    ${modeSection}
    ${startPointSection}

    <section class="step-block" aria-label="${esc(tr('course.step1Aria'))}">
      <div class="step-head"><span class="step-num">STEP 1</span><strong>${esc(tr('course.step1Title'))}</strong></div>
      <div class="time-pick-grid">
        ${timeRoutes.map(item => {
          const allowed = canUseDuration(item.minutes);
          const isPicked = allowed && selectedMinutes === item.minutes;
          return `<button class="time-pick-card ${isPicked ? 'active' : ''} ${allowed ? '' : 'is-locked-dark'}" type="button" data-pick-minutes="${item.minutes}" data-locked-duration="${allowed ? '0' : '1'}" aria-pressed="${isPicked}">
            <strong>${item.minutes}<small>${esc(tr('course.minUnit'))}</small></strong>
            ${allowed ? '' : `<span class="time-lock-badge pro-lock-pill is-dark is-compact" aria-label="${esc(tr('course.paidOnlyBadge'))}">${lockIconSvg()}<span>${esc(tr('course.paidOnlyBadge'))}</span></span>`}
          </button>`;
        }).join('')}
      </div>
    </section>

    <section class="step-block" aria-label="${esc(tr('course.step2Aria'))}">
      <div class="step-head"><span class="step-num">STEP 2</span><strong>${esc(tr('course.step2Title', {minutes: bounds.minutes}))}</strong></div>
      <div class="count-picker-card">
        <div class="count-controls-row">
          <div class="count-slider-col">
            <input class="count-slider" type="range" min="${bounds.min}" max="${bounds.max}" step="1" value="${selectedCount}" style="--easy-end:${zoneEndPct('easy')}%;--standard-end:${zoneEndPct('standard')}%" data-count-slider aria-label="${esc(tr('course.sliderAria'))}" aria-describedby="count-pace-legend">
            <div class="count-pace-legend" id="count-pace-legend">
              ${paceZones.map(zone => `<span class="count-pace-zone ${zone.key}"><i aria-hidden="true"></i>${esc(tr('course.paceZone.' + zone.key))} <small>${zone.min === zone.max ? zone.min : `${zone.min}–${zone.max}`}</small></span>`).join('')}
            </div>
          </div>
          <label class="count-number-box">
            <input type="number" min="${bounds.min}" max="${bounds.max}" inputmode="numeric" value="${selectedCount}" data-count-input aria-label="${esc(tr('course.numberAria'))}">
            <span>${esc(tr('course.worksUnit'))}</span>
          </label>
        </div>
        <div class="course-route-switch" role="group" aria-label="${esc(tr('course.routePrefAria'))}">
          <button type="button" class="${state.preferElevator ? 'active' : ''}" data-prefer-elevator="true" aria-pressed="${state.preferElevator}">${esc(tr('course.elevatorShort'))}</button>
          <button type="button" class="${!state.preferElevator ? 'active' : ''}" data-prefer-elevator="false" aria-pressed="${!state.preferElevator}">${esc(tr('course.shortest'))}</button>
        </div>

        <button type="button" class="primary start-timed-route-btn" data-start-timed-route>
          ${esc(tr('course.startCtaPrefix', {minutes: bounds.minutes}))}<span data-cta-count>${selectedCount}</span>${esc(tr('course.startCtaSuffix'))}
        </button>
      </div>
    </section>

    ${themeRoutes.length ? `<details class="theme-courses-disclosure" data-locked-disclosure="${canUseTheme ? '0' : '1'}" ${isThemeActive ? 'open' : ''}>
      <summary>
        <div class="theme-summary-copy">
          <span class="theme-summary-title">${esc(tr('course.themeSummary', {count: themeRoutes.length}))}</span>
          <small>${esc(tr('course.themeSub'))}</small>
        </div>
        ${canUseTheme ? '' : proLockPillMarkup(tr('course.paidOnlyBadge'), {tone: 'dark', compact: true})}
      </summary>
      <div class="theme-course-list">
        ${themeRoutes.map(item => {
          const isCurrent = state.hasChosenCourse && state.planMode === 'preset' && state.routeId === item.id;
          return `<button class="theme-course-card ${isCurrent ? 'active' : ''} ${canUseTheme ? '' : 'is-locked-feature'}" type="button" data-course-id="${esc(item.id)}">
            <div>
              <strong>${esc(item.label)}</strong>
              <small>${esc(item.subtitle)}</small>
            </div>
            ${canUseTheme
              ? `<span class="course-badge">${esc(tr('course.approxMin', {minutes: item.minutes}))}</span>`
              : proLockPillMarkup(tr('course.paidOnlyBadge'), {tone: 'dark', compact: true})}
          </button>`;
        }).join('')}
      </div>
    </details>` : ''}
    <button class="theme-course-card course-custom-card ${state.hasChosenCourse && state.planMode === 'myplan' ? 'active' : ''} ${canCreateMyPlan ? '' : 'is-locked-feature'}" type="button" data-choose-myplan>
      <strong>${esc(tr('routes.myplan.label'))}</strong>
      ${canCreateMyPlan
        ? (state.myPlanIds.length ? `<small>${esc(tr('course.worksCount', {count: state.myPlanIds.length}))}</small>` : '')
        : proLockPillMarkup(tr('course.paidOnlyBadge'), {tone: 'dark', compact: true})}
      <span class="arrow" aria-hidden="true">›</span>
    </button>
    ${state.sharedPlan?.ids?.length ? `<button class="theme-course-card course-custom-card ${state.planMode === 'shared' ? 'active' : ''}" type="button" data-choose-shared>
      <strong>${esc(state.sharedPlan.title || tr('share.defaultPlanTitle'))}</strong>
      <small>${esc(tr('course.worksCount', {count: state.sharedPlan.ids.length}))}</small>
      <span class="arrow" aria-hidden="true">›</span>
    </button>` : ''}
  </main>`;
}

export function wireCourseSelect(ctx) {
  const {state, maxRoutableCount, planActions, billing} = ctx;
  const canUseDuration = minutes => (billing ? billing.canUseDuration(minutes) : (Boolean(state.isPaidUser) || Number(minutes) === FREE_DEFAULT_MINUTES));
  const hasCompletedHistory = state.courseEntry === 'main' && Boolean(state.navigation?.routeComplete || state.lastCompletedRoute);
  const isContinueMode = () => hasCompletedHistory && state.courseCreateMode === 'continue';
  const unviewedRoutableCount = (ctx.works || []).filter(
    w => w && w.locationPrecision === 'room' && ctx.navigationIndex?.nodes?.has(`work:${w.id}`) && !state.viewed?.has(w.id)
  ).length;
  const selectedStartNodeId = () => {
    if (!isContinueMode()) return 'entrance:pyramid:fm2';
    if (state.courseStartMode === 'custom' && state.courseStartNodeId && ctx.navigationIndex?.nodes?.has(state.courseStartNodeId)) {
      return state.courseStartNodeId;
    }
    if (state.courseStartMode === 'last-room' && state.lastCompletedRoute?.lastNodeId && ctx.navigationIndex?.nodes?.has(state.lastCompletedRoute.lastNodeId)) {
      return state.lastCompletedRoute.lastNodeId;
    }
    return 'entrance:pyramid:fm2';
  };
  const resolveBounds = minutes => {
    const effectiveMax = isContinueMode() ? Math.max(1, unviewedRoutableCount) : maxRoutableCount;
    const base = timeCourseBounds(minutes, effectiveMax);
    const resolved = billing ? billing.resolveDurationBounds(minutes, base) : base;
    if (isContinueMode() && unviewedRoutableCount > 0 && unviewedRoutableCount < resolved.max) {
      return {
        ...resolved,
        min: Math.min(resolved.min, unviewedRoutableCount),
        max: unviewedRoutableCount,
        recommended: Math.min(resolved.recommended, unviewedRoutableCount)
      };
    }
    return resolved;
  };
  const syncCountUI = rawValue => {
    const minutes = canUseDuration(state.draftMinutes) ? state.draftMinutes : FREE_DEFAULT_MINUTES;
    const bounds = resolveBounds(minutes);
    const parsed = Math.round(Number(rawValue));
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(bounds.min, Math.min(bounds.max, parsed));
    state.draftCount = clamped;
    const slider = document.querySelector('[data-count-slider]');
    const numInput = document.querySelector('[data-count-input]');
    const ctaCount = document.querySelector('[data-cta-count]');
    if (slider && slider.value !== String(clamped)) slider.value = String(clamped);
    if (numInput && document.activeElement !== numInput) numInput.value = String(clamped);
    if (ctaCount) ctaCount.textContent = String(clamped);
  };

  document.querySelectorAll('[data-pick-minutes]').forEach(btn => {
    btn.onclick = () => {
      const m = Number(btn.dataset.pickMinutes);
      if (!canUseDuration(m)) {
        ctx.openPaywallModal?.({
          reason: 'duration',
          onUnlocked: () => {
            const bounds = timeCourseBounds(m, maxRoutableCount);
            state.draftMinutes = bounds.minutes;
            state.draftCount = bounds.recommended;
            ctx.render();
          }
        });
        return;
      }
      const bounds = resolveBounds(m);
      state.draftMinutes = bounds.minutes;
      state.draftCount = bounds.recommended;
      ctx.render();
    };
  });
  document.querySelector('[data-count-slider]')?.addEventListener('input', event => {
    syncCountUI(event.target.value);
    const numInput = document.querySelector('[data-count-input]');
    if (numInput) numInput.value = String(state.draftCount);
  });
  const countInput = document.querySelector('[data-count-input]');
  countInput?.addEventListener('input', event => {
    if (event.target.value === '') return;
    syncCountUI(event.target.value);
  });
  countInput?.addEventListener('change', event => {
    syncCountUI(event.target.value);
    event.target.value = String(state.draftCount);
  });
  document.querySelectorAll('[data-course-create-mode]').forEach(btn => {
    btn.onclick = () => {
      const mode = btn.dataset.courseCreateMode === 'continue' ? 'continue' : 'new';
      state.courseCreateMode = mode;
      if (mode === 'continue') {
        const hasLast = Boolean(
          state.lastCompletedRoute?.lastNodeId
          && state.lastCompletedRoute.lastNodeId !== 'entrance:pyramid:fm2'
          && ctx.navigationIndex?.nodes?.has(state.lastCompletedRoute.lastNodeId)
        );
        if (!state.courseStartMode || (state.courseStartMode === 'last-room' && !hasLast)) {
          state.courseStartMode = hasLast ? 'last-room' : 'entrance';
        }
        if (state.courseStartMode === 'last-room' && hasLast) {
          state.courseStartNodeId = state.lastCompletedRoute.lastNodeId;
        } else if (state.courseStartMode === 'entrance') {
          state.courseStartNodeId = 'entrance:pyramid:fm2';
        }
      } else {
        state.courseStartMode = 'entrance';
        state.courseStartNodeId = 'entrance:pyramid:fm2';
        state.courseStartRoomError = '';
      }
      const minutes = canUseDuration(state.draftMinutes) ? state.draftMinutes : FREE_DEFAULT_MINUTES;
      const bounds = resolveBounds(minutes);
      state.draftMinutes = bounds.minutes;
      state.draftCount = Math.max(bounds.min, Math.min(bounds.max, state.draftCount || bounds.recommended));
      ctx.render();
    };
  });

  document.querySelectorAll('[data-course-start-mode]').forEach(btn => {
    btn.onclick = () => {
      const mode = btn.dataset.courseStartMode;
      state.courseStartMode = mode === 'last-room' ? 'last-room' : 'entrance';
      state.courseStartNodeId = state.courseStartMode === 'last-room'
        ? (state.lastCompletedRoute?.lastNodeId || 'entrance:pyramid:fm2')
        : 'entrance:pyramid:fm2';
      state.courseStartRoomError = '';
      ctx.render();
    };
  });

  const runStartRoomSearch = () => {
    const input = document.querySelector('[data-course-start-room-input]');
    const query = input ? input.value : (state.courseStartRoomQuery || '');
    state.courseStartRoomQuery = query;
    const candidates = ctx.navigationIndex
      ? findRoomCandidates(ctx.navigationIndex, ctx.works || [], query, state.lang)
      : [];
    state.courseStartRoomCandidates = candidates;
    if (candidates.length === 1) {
      state.courseStartMode = 'custom';
      state.courseStartNodeId = candidates[0].nodeId;
      state.courseStartCustomLabel = candidates[0].label;
      state.courseStartRoomError = '';
    } else if (candidates.length > 1) {
      state.courseStartRoomError = '';
    } else {
      state.courseStartRoomError = t('map.errCheckRoom', null, state.lang);
    }
    ctx.render();
  };

  document.querySelector('[data-course-start-room-search]')?.addEventListener('click', runStartRoomSearch);
  document.querySelector('[data-course-start-room-input]')?.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      runStartRoomSearch();
    }
  });
  document.querySelectorAll('[data-pick-start-candidate]').forEach(btn => {
    btn.onclick = () => {
      state.courseStartMode = 'custom';
      state.courseStartNodeId = btn.dataset.pickStartCandidate;
      state.courseStartCustomLabel = btn.dataset.pickStartLabel || '';
      state.courseStartRoomError = '';
      ctx.render();
    };
  });

  document.querySelector('[data-start-timed-route]')?.addEventListener('click', () => {
    const minutes = canUseDuration(state.draftMinutes) ? state.draftMinutes : FREE_DEFAULT_MINUTES;
    const resetViewed = hasCompletedHistory && !isContinueMode();
    planActions.chooseTimedCourse(minutes, state.draftCount, {
      goMap: true,
      excludeViewed: isContinueMode(),
      resetViewed,
      startNodeId: selectedStartNodeId()
    });
  });
  document.querySelectorAll('[data-course-id]').forEach(btn => {
    btn.onclick = () => {
      const resetViewed = hasCompletedHistory && !isContinueMode();
      planActions.choosePresetCourse(btn.dataset.courseId, {
        goMap: true,
        excludeViewed: isContinueMode(),
        resetViewed,
        startNodeId: selectedStartNodeId()
      });
    };
  });
  document.querySelectorAll('.course-route-switch').forEach(toggle => {
    toggle.onclick = () => planActions.setPreferElevator(!state.preferElevator);
  });
  document.querySelectorAll('[data-prefer-elevator]').forEach(btn => {
    if (btn.closest('.course-route-switch')) return;
    btn.onclick = () => planActions.setPreferElevator(!state.preferElevator);
  });
  document.querySelector('[data-choose-myplan]')?.addEventListener('click', () => {
    const resetViewed = hasCompletedHistory && !isContinueMode();
    planActions.chooseMyPlan({
      goMap: false,
      resetViewed,
      startNodeId: isContinueMode() ? selectedStartNodeId() : null
    });
  });
  document.querySelector('[data-choose-shared]')?.addEventListener('click', () => planActions.chooseSharedPlan({goMap: false}));
  document.querySelector('[data-cancel-course]')?.addEventListener('click', () => {
    state.appPhase = 'main';
    ctx.render();
  });
  document.querySelector('[data-back-language]')?.addEventListener('click', () => {
    state.appPhase = 'select_language';
    ctx.render();
  });
}
