import {formatWingLocalized, getFloorName, localizeWork, t} from '../i18n.js';
import {closeIconSvg, esc} from '../app/ui-helpers.js';

export function formatCompletedRoomLabel(ctx, record) {
  if (!record) return '';
  const lang = ctx.state.lang;
  const parts = [];
  if (Number.isFinite(record.lastFloor)) parts.push(getFloorName(record.lastFloor, lang));
  if (record.lastWing) parts.push(formatWingLocalized(record.lastWing, lang));
  if (record.lastRoom) parts.push(t('location.room', {room: record.lastRoom}, lang));
  const loc = parts.join(' · ');
  const work = record.lastWorkId && ctx.byId?.[record.lastWorkId]
    ? localizeWork(ctx.byId[record.lastWorkId], lang)
    : null;
  if (loc && work?.title) return `${loc}（${work.title}）`;
  return loc || work?.title || '';
}

export function planCompletePopupMarkup(ctx) {
  const {state} = ctx;
  if (!state.planCompletePopup?.open || state.appPhase !== 'main' || state.onboarding?.active) return '';
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const plan = ctx.currentPlan();
  const optionalIds = ctx.optionalIdsFor
    ? ctx.optionalIdsFor(plan)
    : (state.optionalWorkIds?.[plan.id] || []).filter(id => ctx.byId?.[id]);
  const unviewedOptionalCount = optionalIds.filter(id => !state.viewed?.has(id)).length;
  const optionalCount = unviewedOptionalCount || optionalIds.length;
  const hasOptional = optionalCount > 0;
  const unviewedRoutableCount = (ctx.works || []).filter(
    w => w && w.locationPrecision === 'room' && ctx.navigationIndex?.nodes?.has(`work:${w.id}`) && !state.viewed?.has(w.id)
  ).length;
  const completedCount = state.planCompletePopup.completedCount || plan?.ids?.length || 0;
  const lastRoomLabel = formatCompletedRoomLabel(ctx, state.lastCompletedRoute);

  return `<div class="sheet-backdrop plan-complete-backdrop" data-complete-finish></div>
  <section class="plan-complete-dialog" role="dialog" aria-modal="true" aria-label="${esc(tr('completePopup.aria'))}">
    <button type="button" class="first-stop-close-btn" data-complete-finish aria-label="${esc(tr('app.close'))}">${closeIconSvg()}</button>
    <div class="plan-complete-emblem" aria-hidden="true">
      <svg viewBox="0 0 48 48" fill="none">
        <circle cx="24" cy="24" r="22" fill="currentColor" opacity="0.12"/>
        <path d="M12.5 32C8.5 27.5 8 20.5 11.2 14.5M35.5 32C39.5 27.5 40 20.5 36.8 14.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path d="M24 8.5l1.8 3.8 4.1.6-3 2.9.7 4.1-3.6-1.9-3.6 1.9.7-4.1-3-2.9 4.1-.6L24 8.5Z" fill="currentColor"/>
        <path d="M17.5 25.5l4.5 4.5 9-9.5" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </div>
    <span class="first-stop-badge">${esc(tr('completePopup.badge', {total: completedCount}))}</span>
    <h2 class="plan-complete-title">${esc(tr('completePopup.title'))}</h2>
    <p class="plan-complete-body">${esc(tr('completePopup.body', {total: completedCount}))}</p>
    ${lastRoomLabel ? `<div class="plan-complete-room"><span>${esc(tr('completePopup.lastRoomLabel'))}</span><strong>${esc(lastRoomLabel)}</strong></div>` : ''}
    <div class="plan-complete-actions">
      <button type="button" class="primary plan-complete-action-btn" data-complete-next-route${unviewedRoutableCount === 0 ? ' disabled' : ''}>
        <strong>${esc(tr('completePopup.nextRouteBtn'))}</strong>
        <small>${esc(unviewedRoutableCount > 0 ? tr('completePopup.nextRouteSub', {count: unviewedRoutableCount}) : tr('completePopup.noUnviewedSub'))}</small>
      </button>
      <button type="button" class="${hasOptional ? 'plan-complete-optional-btn' : 'secondary'} plan-complete-action-btn" data-complete-start-optional${hasOptional ? '' : ' disabled'}>
        <strong>${esc(tr('completePopup.optionalBtn'))}</strong>
        <small>${esc(hasOptional ? tr('completePopup.optionalSub', {count: optionalCount}) : tr('completePopup.optionalEmptySub'))}</small>
      </button>
      <button type="button" class="secondary plan-complete-finish-btn" data-complete-finish>${esc(tr('completePopup.finishBtn'))}</button>
    </div>
  </section>`;
}

export function wirePlanCompletePopup(ctx, root = document) {
  if (!ctx?.state?.planCompletePopup?.open || typeof document === 'undefined') return;
  const close = () => {
    ctx.state.planCompletePopup = null;
    ctx.render({overlayOnly: true});
  };
  root.querySelectorAll('[data-complete-finish]').forEach(el => {
    el.addEventListener('click', close);
  });
  root.querySelector('[data-complete-next-route]')?.addEventListener('click', () => {
    ctx.planActions?.openCourseSelectForContinue?.({preferLastRoom: true});
  });
  root.querySelector('[data-complete-start-optional]')?.addEventListener('click', () => {
    ctx.planActions?.startOptionalWorksRoute?.();
  });
}
