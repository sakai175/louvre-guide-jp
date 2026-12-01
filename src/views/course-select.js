import {countPaceZones, timeCourseBounds} from '../my-plan.js';
import {FREE_DEFAULT_MINUTES} from '../app/billing.js';
import {SUPPORTED_LANGS, localizeRoute, t} from '../i18n.js';
import {esc, lockIconSvg, proLockPillMarkup} from '../app/ui-helpers.js';

export function languageSelectView(ctx) {
  const lang = ctx.state.lang;
  const tr = key => t(key, null, lang);
  const ordered = ['en', 'fr', 'ja', ...SUPPORTED_LANGS.map(item => item.code).filter(code => !['en', 'fr', 'ja'].includes(code))]
    .map(code => SUPPORTED_LANGS.find(item => item.code === code));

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
    : `<button class="text-back-btn" type="button" data-back-language>← ${esc(tr('app.splashLangLabel'))}</button>`;
  const isThemeActive = state.hasChosenCourse && state.planMode === 'preset' && themeRoutes.some(r => r.id === state.routeId);
  const billing = ctx.billing;
  const isPaid = billing ? billing.isPaidUser() : Boolean(state.isPaidUser);
  const canUseDuration = minutes => (billing ? billing.canUseDuration(minutes) : (isPaid || Number(minutes) === FREE_DEFAULT_MINUTES));
  const canUseTheme = billing ? billing.canUseThemeCourse() : isPaid;
  const canCreateMyPlan = billing ? billing.canCreateCustomPlan() : isPaid;
  const selectedMinutes = canUseDuration(state.draftMinutes) ? state.draftMinutes : FREE_DEFAULT_MINUTES;
  const baseBounds = timeCourseBounds(selectedMinutes, maxRoutableCount);
  const bounds = billing ? billing.resolveDurationBounds(selectedMinutes, baseBounds) : baseBounds;
  const selectedCount = Math.max(bounds.min, Math.min(bounds.max, Math.round(state.draftCount || bounds.recommended)));
  const paceZones = countPaceZones(bounds);
  const zoneEndPct = key => {
    const zone = paceZones.find(item => item.key === key);
    return bounds.max > bounds.min && zone
      ? Math.min(100, ((zone.max + 0.5 - bounds.min) / (bounds.max - bounds.min)) * 100)
      : 100;
  };

  return `<main class="course-screen">
    ${returnButton}
    <h1>${esc(tr('course.title'))}</h1>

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
      ${!isPaid ? `<p class="course-tier-note">${esc(tr('course.freeLimitNote'))}</p>` : ''}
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
  const resolveBounds = minutes => {
    const base = timeCourseBounds(minutes, maxRoutableCount);
    return billing ? billing.resolveDurationBounds(minutes, base) : base;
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
  document.querySelector('[data-start-timed-route]')?.addEventListener('click', () => {
    const minutes = canUseDuration(state.draftMinutes) ? state.draftMinutes : FREE_DEFAULT_MINUTES;
    planActions.chooseTimedCourse(minutes, state.draftCount, {goMap: true});
  });
  document.querySelectorAll('[data-course-id]').forEach(btn => {
    btn.onclick = () => planActions.choosePresetCourse(btn.dataset.courseId, {goMap: true});
  });
  document.querySelectorAll('.course-route-switch').forEach(toggle => {
    toggle.onclick = () => planActions.setPreferElevator(!state.preferElevator);
  });
  document.querySelectorAll('[data-prefer-elevator]').forEach(btn => {
    if (btn.closest('.course-route-switch')) return;
    btn.onclick = () => planActions.setPreferElevator(!state.preferElevator);
  });
  document.querySelector('[data-choose-myplan]')?.addEventListener('click', () => planActions.chooseMyPlan({goMap: false}));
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
