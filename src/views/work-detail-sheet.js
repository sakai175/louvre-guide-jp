import {localizeWork, t} from '../i18n.js';
import {wireSheetSwipeDismiss} from '../app/sheet-swipe.js';
import {isActivePlanCompleted} from '../app/plan-actions.js';
import {creatorMeta, esc, formatClock, lockIconSvg, pauseIconSvg, playIconSvg, priorityBadgeMarkup, skipBackIconSvg, skipForwardIconSvg, thumbMarkup} from '../app/ui-helpers.js';

export function openWorkDetail(ctx, workId, roomWorkIds = null) {
  const work = ctx.byId[workId];
  if (!work) return;
  ctx.state.detailWorkId = workId;
  const siblings = Array.isArray(roomWorkIds) && roomWorkIds.length
    ? roomWorkIds.filter(id => ctx.byId[id])
    : ctx.roomWorksFor(work).map(item => item.id);
  ctx.state.detailRoomWorks = siblings.length > 1 ? siblings : [];
  ctx.render({overlayOnly: true});
}

export function closeWorkDetail(ctx, {skipTransition = false} = {}) {
  if (!ctx.state.detailWorkId) return;
  ctx.state.detailWorkId = null;
  ctx.state.detailRoomWorks = [];
  ctx.render({skipTransition, overlayOnly: true});
}

export function workDetailSheetMarkup(ctx) {
  const {state, byId, navigationIndex, sources} = ctx;
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const player = ctx.audio.player;
  const rawWork = state.detailWorkId ? byId[state.detailWorkId] : null;
  if (!rawWork) return '';
  const work = localizeWork(rawWork, lang);
  const plan = ctx.currentPlan();
  const planIdx = plan.ids.indexOf(work.id);
  const length = ctx.preferredLengthFor(work);
  const inMyPlan = state.myPlanIds.includes(work.id);
  const myPlanOrder = inMyPlan ? state.myPlanIds.indexOf(work.id) + 1 : 0;
  const isCompleted = !plan.isShared && isActivePlanCompleted(state, plan);
  const optionalIds = plan.isShared ? [] : (ctx.optionalIdsFor ? ctx.optionalIdsFor(plan) : (state.optionalWorkIds?.[plan.id] || []));
  const inOptional = optionalIds.includes(work.id);
  const inActiveRoute = plan.ids.includes(work.id);
  const planBtnActive = isCompleted ? (inOptional || inActiveRoute) : inMyPlan;
  const planBtnDisabled = isCompleted && inActiveRoute && !inOptional;
  const planBtnLabel = isCompleted
    ? (inOptional ? tr('catalog.addedPill') : inActiveRoute ? tr('plan.completedOnlyOptionalBadge') : tr('plan.addOptionalChoice'))
    : (inMyPlan ? tr('detail.inMyPlanOrder', {order: myPlanOrder}) : tr('detail.addMyPlan'));
  const isViewed = state.viewed.has(work.id);
  const isPlaying = state.playing === work.id;
  const hasAudio = !ctx.hasAudioFor || ctx.hasAudioFor(work.id, lang);
  const canPlay = !ctx.billing || ctx.billing.canPlayAudio(work.id);
  const canCustomize = !ctx.billing || ctx.billing.canCustomizePlan();
  const isLoaded = state.audio === player
    && state.player.workId === work.id
    && player.dataset?.audioLength === String(length)
    && (!player.dataset?.audioLang || player.dataset.audioLang === lang);
  const savedPos = !isLoaded ? ctx.audio.getSavedPosition(work.id, length) : null;
  const knownDuration = ctx.audio.getKnownDuration?.(work.id, lang) || 0;
  const duration = isLoaded && Number.isFinite(player.duration) && player.duration > 0
    ? player.duration
    : (knownDuration || savedPos?.duration || length);
  const current = isLoaded && Number.isFinite(player.currentTime)
    ? player.currentTime
    : (savedPos?.time || 0);
  const hasMidPosition = current > 1.5 && duration > 0 && current < duration - 1.5;
  const ratio = duration > 0 ? Math.round((current / duration) * 1000) : 0;
  const pct = (ratio / 10).toFixed(1);
  const playBtnLabel = isPlaying
    ? tr('detail.pauseBtn')
    : hasMidPosition
      ? tr('detail.resumeFromBtn', {time: formatClock(current)})
      : tr('detail.playBtn');
  const hasMap = navigationIndex.nodes.has(`work:${work.id}`);
  const siblings = state.detailRoomWorks.length > 1
    ? state.detailRoomWorks.map(id => byId[id]).filter(Boolean)
    : ctx.roomWorksFor(rawWork);

  return `<div class="sheet-backdrop" data-close-detail></div>
  <section class="work-sheet ${state.largeText ? 'large-text' : ''}" role="dialog" aria-modal="true" aria-label="${esc(tr('detail.dialogAria', {title: work.title}))}">
    <div class="sheet-handle-bar">
      <span class="sheet-grabber" aria-hidden="true"></span>
      <button type="button" class="sheet-close-btn" data-close-detail aria-label="${esc(tr('app.close'))}">${esc(tr('app.closeBtn'))}</button>
    </div>

    ${siblings.length > 1 ? `<div class="room-siblings" aria-label="${esc(tr('detail.siblingsAria'))}">
      <span class="room-siblings-label">${esc(tr('detail.siblingsLabel', {room: work.room, count: siblings.length}))}</span>
      <div class="room-siblings-list">
        ${siblings.map(item => `<button type="button" class="sibling-chip ${item.id === work.id ? 'active' : ''}" data-switch-detail="${esc(item.id)}">${esc(localizeWork(item, lang).title)}</button>`).join('')}
      </div>
    </div>` : ''}

    <article class="work-detail-body">
      <div class="work-hero">
        ${thumbMarkup(ctx, work, 'thumb-hero')}
        <div class="work-hero-copy">
          <h2>${esc(work.title)}</h2>
          <p class="artist">${esc(creatorMeta(work, lang))}</p>
          <div class="hero-badges">
            ${priorityBadgeMarkup(work, lang)}
          </div>
        </div>
      </div>

      <div class="detail-quick-actions">
        <button type="button" class="action-pill action-pill-myplan ${planBtnActive ? 'active' : ''} ${canCustomize ? '' : 'is-locked-feature'}" data-toggle-myplan="${esc(work.id)}" aria-pressed="${planBtnActive}" ${planBtnDisabled ? 'disabled' : ''}>${canCustomize ? '' : lockIconSvg()}<span>${esc(planBtnLabel)}</span></button>
        <button type="button" class="action-pill action-pill-done ${isViewed ? 'done' : ''}" data-toggle-viewed="${esc(work.id)}" aria-pressed="${isViewed}">${esc(isViewed ? tr('detail.viewed') : tr('detail.markViewed'))}</button>
        ${hasMap ? `<button type="button" class="action-pill" data-show-map="${esc(work.id)}">${esc(tr('detail.showOnMap'))}</button>` : ''}
      </div>

      <div class="sheet-audio-box sticky-audio-box">
        <div class="sheet-audio-top">
          <h3>${esc(tr('detail.audioTitle'))}</h3>
        </div>
        ${!hasAudio ? `<p class="audio-lang-note">${esc(tr('audio.preparingNotice'))}</p>` : ''}
        <div class="sheet-seek-wrap">
          <input type="range" min="0" max="1000" value="${ratio}" style="--seek-pct:${pct}%" data-seek data-seek-work="${esc(work.id)}" aria-label="${esc(tr('detail.seekAria'))}" ${hasAudio ? '' : 'disabled'}>
          <div class="sheet-time-row">
            <span data-time-current data-time-work="${esc(work.id)}">${formatClock(current)}</span>
            <span data-time-total data-time-work="${esc(work.id)}">${hasAudio && duration > 0 ? formatClock(duration) : '--:--'}</span>
          </div>
        </div>
        <div class="sheet-player-controls ${planIdx >= 0 ? 'has-plan-nav' : ''}">
          ${planIdx >= 0 ? `<button type="button" class="secondary sheet-nav-btn" data-plan-step="${planIdx - 1}" ${planIdx <= 0 ? 'disabled' : ''}>${skipBackIconSvg('is-inline')}<span>${esc(tr('detail.prevWork'))}</span></button>` : ''}
          ${!hasAudio
            ? `<button type="button" class="primary sheet-play-main is-audio-preparing" disabled><span>${esc(tr('audio.preparingBtn'))}</span></button>`
            : `<button type="button" class="primary sheet-play-main ${canPlay ? '' : 'is-audio-locked'}" data-detail-play="${esc(work.id)}">${!canPlay ? lockIconSvg() : isPlaying ? pauseIconSvg('is-inline') : playIconSvg('is-inline')}<span>${esc(playBtnLabel)}</span></button>`}
          ${planIdx >= 0 ? `<button type="button" class="secondary sheet-nav-btn" data-plan-step="${planIdx + 1}" ${planIdx >= plan.ids.length - 1 ? 'disabled' : ''}><span>${esc(tr('detail.nextWork'))}</span>${skipForwardIconSvg('is-inline')}</button>` : ''}
        </div>
        ${state.audioError ? `<p class="audio-error" role="alert">${esc(state.audioError)}</p>` : ''}
      </div>

      <div class="detail-text-section">
        <h3>${esc(tr('detail.backgroundTitle'))}</h3>
        <p>${esc(work.background)}</p>
        ${work.look ? `<h3>${esc(tr('detail.lookTitle'))}</h3>
        <p>${esc(work.look)}</p>` : ''}
      </div>

      <p class="source">${esc(tr('detail.sourceLine'))}${esc(tr(String(work.source || '').includes('collections.louvre.fr') ? 'detail.sourceCollections' : 'detail.sourceOfficialSite'))}${esc(tr('detail.verifiedAt', {date: work.verifiedAt || sources.checkedAt}))}</p>
    </article>
  </section>`;
}

export function wireWorkDetailSheet(ctx) {
  const {state, byId, audio, planActions} = ctx;

  const sheet = document.querySelector('.work-sheet');
  const backdrop = document.querySelector('.sheet-backdrop[data-close-detail]');
  if (sheet && backdrop) {
    const workId = state.detailWorkId;
    wireSheetSwipeDismiss({
      sheet,
      backdrop,
      onDismiss: () => {
        if (state.detailWorkId === workId) closeWorkDetail(ctx, {skipTransition: true});
      }
    });
  }

  document.querySelectorAll('[data-close-detail]').forEach(el => {
    el.onclick = () => closeWorkDetail(ctx);
  });
  document.querySelectorAll('[data-switch-detail]').forEach(btn => {
    btn.onclick = () => {
      state.detailWorkId = btn.dataset.switchDetail;
      ctx.render();
    };
  });
  document.querySelectorAll('[data-detail-play]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.detailPlay;
      audio.toggleAudio(id, ctx.preferredLengthFor(byId[id]));
    };
  });
  document.querySelectorAll('[data-plan-step]').forEach(btn => {
    btn.onclick = () => {
      const nextIndex = Number(btn.dataset.planStep);
      const ids = ctx.currentPlan().ids;
      if (nextIndex < 0 || nextIndex >= ids.length) return;
      const nextId = ids[nextIndex];
      planActions.selectRouteWork(nextId, {focusFloor: false});
      state.detailWorkId = nextId;
      state.detailRoomWorks = [];
      ctx.render();
    };
  });
}
