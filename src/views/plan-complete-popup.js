import {formatWingLocalized, getFloorName, localizeWork, t} from '../i18n.js';
import {closeIconSvg, esc} from '../app/ui-helpers.js';
import {curioSlotMarkup, destroyCurioInstances, mountCurioInstances} from '../curio/curio-controller.js';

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
    <div class="plan-complete-hero">
      <div class="plan-complete-curio">
        ${curioSlotMarkup({pose: 'celebrateGrounded', facing: 'front', size: 'md', variant: 'celebration'})}
      </div>
      <div class="plan-complete-emblem" aria-hidden="true">
      <svg viewBox="0 0 72 72" fill="none">
        <defs>
          <linearGradient id="louvre-gold-medal" x1="10" y1="8" x2="62" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#f7e3a1"/>
            <stop offset="38%" stop-color="#d8a332"/>
            <stop offset="72%" stop-color="#b57d18"/>
            <stop offset="100%" stop-color="#e8c25e"/>
          </linearGradient>
          <linearGradient id="louvre-gold-inner" x1="18" y1="14" x2="54" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#fff8df"/>
            <stop offset="50%" stop-color="#efd07b"/>
            <stop offset="100%" stop-color="#c48b20"/>
          </linearGradient>
        </defs>
        <circle cx="36" cy="36" r="33" stroke="url(#louvre-gold-medal)" stroke-width="1.5" stroke-dasharray="2.5 3.5" opacity="0.72"/>
        <circle cx="36" cy="36" r="28" fill="url(#louvre-gold-inner)" fill-opacity="0.28" stroke="url(#louvre-gold-medal)" stroke-width="2"/>
        <circle cx="36" cy="36" r="23.5" stroke="url(#louvre-gold-medal)" stroke-width="1" opacity="0.65"/>
        <path d="M20.5 47.5C15 41.5 14.2 31.5 18.8 23.2M51.5 47.5C57 41.5 57.8 31.5 53.2 23.2" stroke="url(#louvre-gold-medal)" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M16.2 36.5l-3.2-1.8M17.2 30.5l-3-2.2M19.6 42.2l-3.4-.8M55.8 36.5l3.2-1.8M54.8 30.5l3-2.2M52.4 42.2l3.4-.8" stroke="url(#louvre-gold-medal)" stroke-width="1.7" stroke-linecap="round"/>
        <path d="M36 14.5l2.2 4.6 5.1.7-3.7 3.6.9 5.1-4.5-2.4-4.5 2.4.9-5.1-3.7-3.6 5.1-.7L36 14.5Z" fill="url(#louvre-gold-medal)"/>
        <path d="M27.5 40.2l5.8 5.8 11.7-12.4" stroke="#8f5d0c" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M27.5 39.4l5.8 5.8 11.7-12.4" stroke="url(#louvre-gold-medal)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <span class="plan-complete-sparkle is-left">✦</span>
      <span class="plan-complete-sparkle is-right">✦</span>
    </div>
    </div>
    <span class="first-stop-badge">${esc(tr('completePopup.badge', {total: completedCount}))}</span>
    <h2 class="plan-complete-title">${esc(tr('completePopup.title'))}</h2>
    <div class="plan-complete-ornament-rule" aria-hidden="true"><span></span><i>◆</i><span></span></div>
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
  const dialog = root.querySelector('.plan-complete-dialog');
  const mounted = dialog ? mountCurioInstances(dialog, {maxPerRoot: 1}) : [];
  const curio = mounted[0] || null;
  const close = () => {
    if (dialog) destroyCurioInstances(dialog);
    ctx.state.planCompletePopup = null;
    ctx.render({overlayOnly: true});
  };
  root.querySelectorAll('[data-complete-finish]').forEach(el => {
    el.addEventListener('click', close);
  });
  root.querySelector('[data-complete-next-route]')?.addEventListener('click', () => {
    if (dialog) destroyCurioInstances(dialog);
    ctx.planActions?.openCourseSelectForContinue?.({preferLastRoom: true});
  });
  root.querySelector('[data-complete-start-optional]')?.addEventListener('click', () => {
    if (dialog) destroyCurioInstances(dialog);
    ctx.planActions?.startOptionalWorksRoute?.();
  });
  root.querySelectorAll('[data-open-share-modal], [data-complete-share]').forEach(btn => {
    btn.addEventListener('pointerenter', () => curio?.setPose('wave'));
    btn.addEventListener('focus', () => curio?.setPose('wave'));
  });
}
