import {destinationWorkId} from '../route-progress.js';
import {catalogWorks} from '../catalog.js';
import {localizeWork, t} from '../i18n.js';
import {wireSheetSwipeDismiss} from '../app/sheet-swipe.js';
import {isActivePlanCompleted} from '../app/plan-actions.js';
import {creatorMeta, esc, formatAudioLengthLabel, lockIconSvg, pauseIconSvg, playIconSvg, priorityBadgeMarkup, thumbMarkup, workStatus} from '../app/ui-helpers.js';

export function bulkSaveSheetMarkup(ctx, items = ctx.planWorks()) {
  if (!ctx.state.bulkSaveOpen) return '';
  const lang = ctx.state.lang;
  const tr = (key, params) => t(key, params, lang);
  return `<div class="sheet-backdrop" data-close-bulk-save></div>
    <section class="bulk-save-sheet" role="dialog" aria-modal="true" aria-labelledby="bulk-save-title">
      <div class="bulk-save-head">
        <span class="sheet-grabber" aria-hidden="true"></span>
        <h2 id="bulk-save-title">${esc(tr('plan.bulkSaveTitle'))}</h2>
        <button type="button" class="sheet-close-btn" data-close-bulk-save>${esc(tr('app.closeBtn'))}</button>
      </div>
      <p class="bulk-save-help">${esc(tr('plan.bulkSaveHelp'))}</p>
      <div class="bulk-save-list">
        ${items.map(rawWork => {
          const work = localizeWork(rawWork, lang);
          const length = ctx.preferredLengthFor(rawWork);
          const hasAudio = !ctx.hasAudioFor || ctx.hasAudioFor(work.id, lang);
          const saved = hasAudio && ctx.state.downloaded.has(`${work.id}-${length}`);
          return `<label class="bulk-save-item ${saved ? 'is-saved' : ''} ${hasAudio ? '' : 'is-audio-preparing'}">
            <input type="checkbox" data-bulk-save-work="${esc(work.id)}" ${saved || !hasAudio ? 'disabled' : ''} ${hasAudio && ctx.state.bulkSaveSelectedIds.has(work.id) ? 'checked' : ''}>
            ${thumbMarkup(ctx, work, 'thumb-xs')}
            <span><strong>${esc(work.title)}</strong><small>${esc(!hasAudio ? tr('audio.preparingBtn') : saved ? tr('plan.bulkSaveSaved') : formatAudioLengthLabel(length, lang))}</small></span>
          </label>`;
        }).join('')}
      </div>
      <button type="button" class="primary bulk-save-confirm" data-confirm-bulk-save ${ctx.state.bulkSaveSelectedIds.size ? '' : 'disabled'}>${esc(tr('plan.bulkSaveAction', {count: ctx.state.bulkSaveSelectedIds.size}))}</button>
    </section>`;
}

function planAddResultsMarkup(ctx) {
  const {state, works, navigationIndex} = ctx;
  const tr = key => t(key, null, state.lang);
  const plan = ctx.currentPlan();
  const included = new Set([...plan.ids, ...(state.optionalWorkIds[plan.id] || [])]);
  const selectedSet = new Set(state.planAddSelected || []);
  const routeMode = state.planAddMode === 'route';
  const candidates = catalogWorks(works, {query: state.planAddQuery, sort: 'rank-asc', filter: routeMode ? 'mapped' : 'all', lang: state.lang})
    .filter(work => (!routeMode || navigationIndex.nodes.has(`work:${work.id}`)) && !included.has(work.id));
  if (!candidates.length) return `<p class="plan-add-empty">${esc(tr('catalog.emptyMsg'))}</p>`;
  return candidates.map(rawWork => {
    const work = localizeWork(rawWork, state.lang);
    const isPicked = selectedSet.has(work.id);
    const modeAttr = routeMode ? `data-add-route-work="${esc(work.id)}"` : `data-add-optional-work="${esc(work.id)}"`;
    return `<div class="plan-add-item ${isPicked ? 'is-selected' : ''}" ${modeAttr} data-toggle-plan-add="${esc(work.id)}" role="button" tabindex="0" aria-pressed="${isPicked}">
      ${thumbMarkup(ctx, work, 'thumb-sm')}
      <div class="plan-add-copy"><strong>${esc(work.title)}</strong><small>${esc(workStatus(work, state.lang))}</small></div>
      <span class="plan-add-check" aria-hidden="true">${esc(isPicked ? tr('plan.batchSelectedBtn') : tr('plan.batchSelectBtn'))}</span>
    </div>`;
  }).join('');
}

function planAddBatchBarMarkup(ctx, hasMini) {
  const {state} = ctx;
  const pickedCount = (state.planAddSelected || []).length;
  if (!pickedCount) return '';
  const tr = (key, params) => t(key, params, state.lang);
  const isRouteMode = state.planAddMode === 'route';
  return `<aside class="plan-add-batch-bar ${hasMini ? 'with-mini-player' : ''}" data-plan-add-batch-bar>
    <span class="plan-add-batch-meta">${esc(tr('plan.batchCount', {count: pickedCount}))}</span>
    <div class="plan-add-batch-actions">
      <button type="button" class="secondary compact-btn" data-clear-plan-add>${esc(tr('plan.batchClearBtn'))}</button>
      <button type="button" class="primary compact-btn" data-confirm-plan-add>${esc(tr(isRouteMode ? 'plan.batchConfirmRoute' : 'plan.batchConfirmOptional', {count: pickedCount}))}</button>
    </div>
  </aside>`;
}

function optionalWorksMarkup(ctx, plan, destId = null) {
  const {state, byId, navigationIndex} = ctx;
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const optionalIds = (state.optionalWorkIds[plan.id] || []).filter(id => byId[id] && !plan.ids.includes(id));
  if (!optionalIds.length) return '';
  const canCustomize = !ctx.billing || ctx.billing.canCustomizePlan();
  const canPlay = id => !ctx.billing || ctx.billing.canPlayAudio(id);
  const isCompleted = isActivePlanCompleted(state, plan);
  const lastMainRoutableId = (plan?.routableIds || []).slice().reverse().find(id => navigationIndex?.nodes?.has(`work:${id}`))
    || (plan?.ids || []).at(-1)
    || state.lastCompletedRoute?.lastWorkId
    || null;
  const lastMainWork = lastMainRoutableId && byId[lastMainRoutableId]
    ? localizeWork(byId[lastMainRoutableId], lang)
    : null;
  return `<div class="plan-optional-divider" aria-hidden="true"><span>${esc(tr('plan.optionalDivider'))}</span></div>
  <section class="plan-optional-section" aria-label="${esc(tr('plan.optionalTitle'))}">
    <div class="plan-optional-heading">
      <h2>${esc(tr('plan.optionalTitle'))}</h2>
      <span class="plan-optional-count">${optionalIds.length}</span>
    </div>
    <p>${esc(tr('plan.optionalNote'))}</p>
    ${isCompleted ? `<div class="plan-optional-start-box">
      <button type="button" class="primary plan-optional-start-btn" data-start-optional-route>${esc(tr('plan.startOptionalBtn'))}</button>
      ${lastMainWork?.title ? `<p class="plan-optional-start-note">${esc(tr('plan.startOptionalFromLast', {title: lastMainWork.title}))}</p>` : ''}
    </div>` : ''}
    <ol class="plan-optional-list">${optionalIds.map((id, index) => {
      const work = localizeWork(byId[id], lang);
      const mapped = navigationIndex.nodes.has(`work:${id}`);
      const isViewed = state.viewed.has(id);
      const isDest = id === destId;
      const isPlaying = state.playing === id;
      const hasAudio = !ctx.hasAudioFor || ctx.hasAudioFor(id, lang);
      const audioAllowed = canPlay(id);
      return `<li class="plan-card is-optional ${isDest ? 'is-destination' : ''} ${isViewed ? 'is-viewed' : ''}">
        <div class="plan-card-main" data-open-detail="${esc(id)}" role="button" tabindex="0">
          <span class="plan-order is-optional ${isViewed ? 'is-done' : ''}">${isViewed ? '✓' : `+${index + 1}`}</span>
          ${thumbMarkup(ctx, work, 'thumb-md')}
          <div class="plan-card-copy">
            <div class="plan-card-badges">
              ${priorityBadgeMarkup(work, lang)}
              ${isDest ? `<span class="status-pill dest">${esc(tr('plan.statusDest'))}</span>` : isViewed ? `<span class="status-pill done">${esc(tr('plan.statusDone'))}</span>` : `<span class="status-pill">${esc(tr('plan.statusPlanned'))}</span>`}
              ${!mapped ? `<span class="status-pill warn">${esc(tr('plan.statusUnmapped'))}</span>` : ''}
            </div>
            <strong>${esc(work.title)}</strong>
            <small>${esc(creatorMeta(work, lang))}</small>
            <div class="plan-meta-chips">
              <small class="plan-loc-line">${esc(workStatus(work, lang))}</small>
            </div>
          </div>
        </div>
        <div class="plan-card-actions is-optional-actions">
          <div class="plan-card-action-row">
            ${!hasAudio
              ? `<button type="button" class="action-chip play-chip is-audio-preparing" disabled><span>${esc(tr('audio.preparingBtn'))}</span></button>`
              : `<button type="button" class="action-chip play-chip ${isPlaying ? 'active' : ''} ${audioAllowed ? '' : 'is-audio-locked'}" data-quick-play="${esc(id)}">${!audioAllowed ? lockIconSvg() : isPlaying ? pauseIconSvg('is-inline') : playIconSvg('is-inline')}<span>${esc(isPlaying ? tr('plan.stop') : tr('plan.play'))}</span></button>`}
            ${mapped ? `<button type="button" class="action-chip" data-show-map="${esc(id)}">${esc(tr('plan.mapBtn'))}</button>` : ''}
          </div>
          <div class="plan-card-action-row">
            ${mapped ? `<button type="button" class="action-chip ${canCustomize ? '' : 'is-locked-feature'}" data-promote-optional="${esc(id)}" ${isCompleted ? 'disabled' : ''}>${canCustomize ? '' : lockIconSvg()}<span>${esc(tr('plan.promoteOptional'))}</span></button>` : ''}
            <button type="button" class="action-chip ${canCustomize ? '' : 'is-locked-feature'}" data-remove-optional="${esc(id)}">${canCustomize ? '' : lockIconSvg()}<span>${esc(tr('plan.removeOptional'))}</span></button>
          </div>
        </div>
      </li>`;
    }).join('')}</ol>
  </section>`;
}

export function planTabView(ctx, hasMini) {
  const {state, works, navigationIndex} = ctx;
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  if (state.planAddOpen && !state.planAddMode) {
    const activePlan = ctx.currentPlan();
    const isCompleted = isActivePlanCompleted(state, activePlan);
    return `<main class="tab-screen plan-add-screen ${hasMini ? 'has-mini-player' : ''}">
      <button type="button" class="text-back-btn" data-plan-add-back>← ${esc(tr('app.close'))}</button>
      <h1>${esc(tr('plan.addMethodTitle'))}</h1>
      <p class="plan-add-intro">${esc(isCompleted ? tr('plan.completedOnlyOptionalNotice') : tr('plan.addMethodIntro'))}</p>
      <div class="plan-add-choices">
        <button type="button" class="plan-add-choice" data-plan-add-mode="route" ${isCompleted ? 'disabled' : ''}>
          <div class="catalog-add-choice-head">
            <strong>${esc(tr('plan.addRouteChoice'))}</strong>
            ${isCompleted ? `<span class="status-pill done">${esc(tr('plan.completedOnlyOptionalBadge'))}</span>` : ''}
          </div>
          <span>${esc(isCompleted ? tr('plan.completedOnlyOptionalNotice') : tr('plan.addRouteDescription'))}</span>
        </button>
        <button type="button" class="plan-add-choice" data-plan-add-mode="optional">
          <strong>${esc(tr('plan.addOptionalChoice'))}</strong><span>${esc(tr('plan.addOptionalDescription'))}</span>
        </button>
      </div>
    </main>`;
  }
  if (state.planAddOpen) {
    const pickedCount = (state.planAddSelected || []).length;
    const isRouteMode = state.planAddMode === 'route';
    return `<main class="tab-screen plan-add-screen ${hasMini ? 'has-mini-player' : ''} ${pickedCount > 0 ? 'has-batch-bar' : ''}" data-plan-add-screen data-has-mini="${hasMini ? '1' : '0'}">
      <button type="button" class="text-back-btn" data-plan-add-back>← ${esc(tr('plan.addMethodBack'))}</button>
      <h1>${esc(tr(isRouteMode ? 'plan.addRouteTitle' : 'plan.addOptionalTitle'))}</h1>
      <p class="plan-add-intro">${esc(tr(isRouteMode ? 'plan.addRouteDescription' : 'plan.addOptionalDescription'))}</p>
      <input type="search" class="plan-add-search" data-plan-add-search value="${esc(state.planAddQuery)}" placeholder="${esc(tr('catalog.searchPlaceholder'))}" aria-label="${esc(tr('catalog.searchAria'))}">
      <div class="plan-add-results" data-plan-add-results>${planAddResultsMarkup(ctx)}</div>
      <div data-plan-add-batch-host>${planAddBatchBarMarkup(ctx, hasMini)}</div>
    </main>`;
  }
  const plan = ctx.currentPlan();
  const items = ctx.planWorks();
  const estimates = ctx.currentEstimates();
  const destId = destinationWorkId(navigationIndex, state.navigation);
  const viewedInPlan = items.filter(w => state.viewed.has(w.id)).length;
  const remainingCount = Math.max(0, items.length - viewedInPlan);
  const pct = items.length ? Math.round((viewedInPlan / items.length) * 100) : 0;
  const estRemainingMinutes = items.length > 0 && remainingCount > 0
    ? Math.max(5, Math.round((plan.estimatedMinutes * remainingCount) / items.length))
    : 0;
  const optionalIds = (state.optionalWorkIds[plan.id] || []).filter(id => ctx.byId[id] && !plan.ids.includes(id));
  const optionalItems = optionalIds.map(id => ctx.byId[id]).filter(Boolean);
  const isMainDone = items.length > 0 && viewedInPlan === items.length;
  const nextRawWork = isMainDone
    ? null
    : ((destId && !state.viewed.has(destId) ? items.find(w => w.id === destId) : null)
      || items.find(w => !state.viewed.has(w.id))
      || null);
  const nextWork = nextRawWork ? localizeWork(nextRawWork, lang) : null;
  const isAllDone = isMainDone;
  const availableAudioItems = items.filter(w => !ctx.hasAudioFor || ctx.hasAudioFor(w.id, lang));
  const hasAnyAudio = availableAudioItems.length > 0;
  const allSaved = hasAnyAudio && availableAudioItems.every(w => state.downloaded.has(`${w.id}-${ctx.preferredLengthFor(w)}`));
  const routableIds = ctx.routableIds();
  const currentRouteIndex = state.navigation?.routeComplete
    ? routableIds.length
    : routableIds.indexOf(destId);
  const canStepPrev = currentRouteIndex > 0;
  const canCustomize = !ctx.billing || ctx.billing.canCustomizePlan();
  const canPlay = id => !ctx.billing || ctx.billing.canPlayAudio(id);
  const saveBtnText = state.bulkDownload.active
    ? tr('plan.savingBulk', {done: state.bulkDownload.done, total: state.bulkDownload.total})
    : !hasAnyAudio
      ? tr('audio.preparingBtn')
      : allSaved
        ? tr('plan.allSaved')
        : tr('plan.saveCourseBtn');

  if (state.planEditOpen) {
    const isCurrentPlanCompleted = isActivePlanCompleted(state, plan);
    const isPlanCompleted = Boolean(isAllDone || state.navigation?.routeComplete || state.lastCompletedRoute);
    const unviewedRoutableCount = isPlanCompleted
      ? (works || []).filter(w => w && w.locationPrecision === 'room' && navigationIndex?.nodes?.has(`work:${w.id}`) && !state.viewed.has(w.id)).length
      : 0;
    return `<main class="tab-screen plan-edit-screen ${hasMini ? 'has-mini-player' : ''}">
      <button type="button" class="text-back-btn" data-plan-edit-back>← ${esc(tr('app.close'))}</button>
      <h1>${esc(tr('plan.editBtn'))}</h1>
      <p class="plan-edit-subtitle">${esc(plan.label)}</p>
      <div class="plan-edit-list">
        ${isPlanCompleted ? `<button type="button" class="plan-edit-card is-route-action" data-plan-edit-continue-route ${unviewedRoutableCount === 0 ? 'disabled' : ''}><span class="plan-edit-card-copy"><strong>${esc(tr('course.modeContinueTitle'))}</strong><small>${esc(unviewedRoutableCount > 0 ? tr('course.modeContinueSub', {count: unviewedRoutableCount}) : tr('completePopup.noUnviewedSub'))}</small></span><span class="plan-edit-card-arrow" aria-hidden="true">›</span></button>` : ''}
        ${isPlanCompleted ? `<button type="button" class="plan-edit-card is-route-action" data-plan-edit-new-route><span class="plan-edit-card-copy"><strong>${esc(tr('course.modeNewTitle'))}</strong><small>${esc(tr('course.modeNewSub'))}</small></span><span class="plan-edit-card-arrow" aria-hidden="true">›</span></button>` : ''}
        ${items.length && plan.isCustom && plan.routableIds.length >= 2 ? `<button type="button" class="plan-edit-card ${canCustomize ? '' : 'is-locked-feature'}" data-optimize-myplan><span class="plan-edit-card-label">${canCustomize ? '' : lockIconSvg()}<span>${esc(tr('plan.optimizeBtn'))}</span></span><span class="plan-edit-card-arrow" aria-hidden="true">›</span></button>` : ''}
        ${!plan.isShared && !isCurrentPlanCompleted ? `<button type="button" class="plan-edit-card ${canCustomize ? '' : 'is-locked-feature'}" data-open-plan-add><span class="plan-edit-card-label">${canCustomize ? '' : lockIconSvg()}<span>${esc(tr('plan.addWorkBtn'))}</span></span><span class="plan-edit-card-arrow" aria-hidden="true">›</span></button>` : ''}
        <button type="button" class="plan-edit-card" data-open-share-modal="${items.length ? 'export' : 'import'}"><span class="plan-edit-card-label"><span>${esc(tr('share.shareBtn'))}</span></span><span class="plan-edit-card-arrow" aria-hidden="true">›</span></button>
        ${plan.isShared ? `<button type="button" class="plan-edit-card" data-copy-active-shared><span class="plan-edit-card-label"><span>${esc(tr('share.copyToMyPlanBtn'))}</span></span><span class="plan-edit-card-arrow" aria-hidden="true">›</span></button>` : ''}
        ${items.length ? `<button type="button" class="plan-edit-card ${hasAnyAudio ? '' : 'is-audio-preparing'}" data-bulk-download ${state.bulkDownload.active || allSaved || !hasAnyAudio ? 'disabled' : ''}><span class="plan-edit-card-label"><span>${esc(saveBtnText)}</span></span><span class="plan-edit-card-arrow" aria-hidden="true">›</span></button>` : ''}
      </div>
    </main>`;
  }
  return `<main class="tab-screen plan-screen ${hasMini ? 'has-mini-player' : ''}">
    <section class="plan-summary-card ${isAllDone ? 'is-complete' : ''}">
      <div class="plan-summary-top">
        <span class="eyebrow">${esc(plan.isShared ? tr('plan.eyebrowShared') : plan.isCustom ? tr('plan.eyebrowCustom') : plan.kind === 'theme' ? tr('plan.eyebrowTheme') : tr('plan.eyebrowRec'))}</span>
        <div class="plan-progress-badge">${esc(tr('plan.progressBadge', {viewed: viewedInPlan, total: items.length}))}${items.length ? ` (${pct}%)` : ''}${optionalIds.length ? `<span class="plan-optional-summary-pill">${esc(tr('plan.optionalSummaryPill', {count: optionalIds.length}))}</span>` : ''}</div>
      </div>
      <div class="plan-summary-heading-row">
        <div class="plan-summary-heading-copy">
          <h1 class="plan-summary-title">${esc(plan.label)}</h1>
          ${items.length
            ? isAllDone
              ? `<span class="progress-complete-banner">${esc(tr('plan.completeBanner', {total: items.length}))}</span>`
              : `<span class="progress-remaining-text">${esc(tr('plan.remainingSummary', {count: remainingCount, minutes: estRemainingMinutes}))}</span>`
            : ''}
        </div>
        <button type="button" class="plan-edit-trigger" data-open-plan-edit>${esc(tr('plan.editBtn'))}<span aria-hidden="true">›</span></button>
      </div>
      ${items.length ? `<div class="plan-progress-panel">
        ${!isAllDone && nextWork ? `<div class="progress-next-strip">
          <button type="button" class="progress-next-info" data-open-detail="${esc(nextWork.id)}">
            ${thumbMarkup(ctx, nextWork, 'thumb-sm')}
            <span>
              <small>${esc(tr('plan.nextStopLabel'))}</small>
              <strong>${esc(nextWork.title)}</strong>
              <em>${esc(workStatus(nextWork, lang))}</em>
            </span>
          </button>
          <div class="progress-next-actions">
            <button type="button" class="action-chip route-back-cta" data-plan-step-route="-1" ${canStepPrev ? '' : 'disabled'}>${esc(tr('plan.prevRouteCta'))}</button>
            <button type="button" class="done-quick-cta" data-toggle-viewed="${esc(nextWork.id)}">${esc(tr('plan.markDoneCta'))}</button>
          </div>
        </div>` : ''}
      </div>` : ''}
    </section>

    ${!items.length ? `<section class="empty-plan-box">
      <h2>${esc(tr('plan.emptyTitle'))}</h2>
      <p>${tr('plan.emptyBody', {total: works.length})}</p>
      <button type="button" class="primary ${canCustomize ? '' : 'is-locked-feature'}" data-open-plan-add>${canCustomize ? '' : lockIconSvg()}<span>${esc(tr('plan.addWorkBtn'))}</span></button>
    </section>` : `<ol class="plan-list">
      ${items.map((rawWork, index) => {
        const work = localizeWork(rawWork, lang);
        const isViewed = state.viewed.has(work.id);
        const isDest = work.id === destId;
        const isPlaying = state.playing === work.id;
        const hasAudio = !ctx.hasAudioFor || ctx.hasAudioFor(work.id, lang);
        const audioAllowed = canPlay(work.id);
        const hasMap = navigationIndex.nodes.has(`work:${work.id}`);
        const est = estimates[work.id];
        return `<li class="plan-card ${isDest ? 'is-destination' : ''} ${isViewed ? 'is-viewed' : ''}">
          <div class="plan-card-main" data-open-detail="${esc(work.id)}" role="button" tabindex="0">
            <span class="plan-order ${isViewed ? 'is-done' : ''}">${isViewed ? '✓' : index + 1}</span>
            ${thumbMarkup(ctx, work, 'thumb-md')}
            <div class="plan-card-copy">
              <div class="plan-card-badges">
                ${priorityBadgeMarkup(work, lang)}
                ${isDest ? `<span class="status-pill dest">${esc(tr('plan.statusDest'))}</span>` : isViewed ? `<span class="status-pill done">${esc(tr('plan.statusDone'))}</span>` : `<span class="status-pill">${esc(tr('plan.statusPlanned'))}</span>`}
                ${!hasMap ? `<span class="status-pill warn">${esc(tr('plan.statusUnmapped'))}</span>` : ''}
              </div>
              <strong>${esc(work.title)}</strong>
              <small>${esc(creatorMeta(work, lang))}</small>
              <div class="plan-meta-chips">
                <small class="plan-loc-line">${esc(workStatus(work, lang))}</small>
                ${est ? `<span class="elapsed-pill">${esc(est.elapsedLabel)}</span>` : ''}
              </div>
            </div>
          </div>
          <div class="plan-card-actions">
            <div class="plan-card-action-row">
              ${!hasAudio
                ? `<button type="button" class="action-chip play-chip is-audio-preparing" disabled><span>${esc(tr('audio.preparingBtn'))}</span></button>`
                : `<button type="button" class="action-chip play-chip ${isPlaying ? 'active' : ''} ${audioAllowed ? '' : 'is-audio-locked'}" data-quick-play="${esc(work.id)}">${!audioAllowed ? lockIconSvg() : isPlaying ? pauseIconSvg('is-inline') : playIconSvg('is-inline')}<span>${esc(isPlaying ? tr('plan.stop') : tr('plan.play'))}</span></button>`}
              ${hasMap ? `<button type="button" class="action-chip" data-show-map="${esc(work.id)}">${esc(tr('plan.mapBtn'))}</button>` : ''}
              ${!plan.isShared ? `<button type="button" class="action-chip danger ${canCustomize ? '' : 'is-locked-feature'}" data-remove-plan-work="${esc(work.id)}" aria-label="${esc(tr('plan.removeAria'))}">${canCustomize ? '' : lockIconSvg()}<span>${esc(tr('plan.removeBtn'))}</span></button>` : ''}
            </div>
            ${plan.isCustom ? `<div class="plan-card-action-row">
              <button type="button" class="icon-chip ${canCustomize ? '' : 'is-locked-feature'}" data-move-myplan="${esc(work.id)}" data-delta="-1" ${index === 0 ? 'disabled' : ''} aria-label="${esc(tr('plan.moveUpAria'))}">↑</button>
              <button type="button" class="icon-chip ${canCustomize ? '' : 'is-locked-feature'}" data-move-myplan="${esc(work.id)}" data-delta="1" ${index === items.length - 1 ? 'disabled' : ''} aria-label="${esc(tr('plan.moveDownAria'))}">↓</button>
            </div>` : ''}
          </div>
        </li>`;
      }).join('')}
    </ol>`}
    ${optionalWorksMarkup(ctx, plan, destId)}
  </main>`;
}

export function wireBulkSaveSheet(ctx, root = document) {
  const {audio, state} = ctx;
  root.querySelectorAll('[data-close-bulk-save]').forEach(el => {
    el.addEventListener('click', () => {
      state.bulkSaveOpen = false;
      state.bulkSaveSelectedIds = new Set();
      ctx.render({overlayOnly: true});
    });
  });
  wireSheetSwipeDismiss({
    sheet: root.querySelector('.bulk-save-sheet'),
    backdrop: root.querySelector('.sheet-backdrop[data-close-bulk-save]'),
    onDismiss: () => {
      state.bulkSaveOpen = false;
      state.bulkSaveSelectedIds = new Set();
      ctx.render({skipTransition: true, overlayOnly: true});
    }
  });
  root.querySelectorAll('[data-bulk-save-work]').forEach(input => {
    input.addEventListener('change', () => {
      if (input.checked) state.bulkSaveSelectedIds.add(input.dataset.bulkSaveWork);
      else state.bulkSaveSelectedIds.delete(input.dataset.bulkSaveWork);
      const confirm = root.querySelector('[data-confirm-bulk-save]');
      if (confirm) {
        confirm.disabled = state.bulkSaveSelectedIds.size === 0;
        confirm.textContent = t('plan.bulkSaveAction', {count: state.bulkSaveSelectedIds.size}, state.lang);
      }
    });
  });
  root.querySelector('[data-confirm-bulk-save]')?.addEventListener('click', () => {
    const ids = [...state.bulkSaveSelectedIds];
    if (!ids.length) return;
    state.bulkSaveOpen = false;
    state.bulkSaveSelectedIds = new Set();
    void audio.downloadCurrentPlanAudio(ids);
  });
}

export function wirePlanTab(ctx) {
  const {byId, planActions, audio, state} = ctx;

  document.querySelector('[data-open-plan-edit]')?.addEventListener('click', () => {
    state.bulkSaveOpen = false;
    state.planEditOpen = true;
    ctx.render();
    window.scrollTo({top: 0});
  });
  document.querySelector('[data-plan-edit-back]')?.addEventListener('click', () => {
    state.planEditOpen = false;
    ctx.render();
    window.scrollTo({top: 0});
  });
  document.querySelector('[data-plan-edit-continue-route]')?.addEventListener('click', () => {
    planActions.openCourseSelectForContinue({preferLastRoom: true, mode: 'continue'});
  });
  document.querySelector('[data-plan-edit-new-route]')?.addEventListener('click', () => {
    planActions.openCourseSelectForContinue({preferLastRoom: false, mode: 'new'});
  });

  document.querySelectorAll('[data-plan-step-route]').forEach(btn => {
    btn.addEventListener('click', () => planActions.stepMapRoute(Number(btn.dataset.planStepRoute)));
  });

  document.querySelectorAll('[data-open-plan-add]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (ctx.currentPlan().isShared) return;
      const openAdd = () => {
        state.bulkSaveOpen = false;
        state.planAddOpen = true;
        state.planAddMode = null;
        state.planAddQuery = '';
        state.planAddSelected = [];
        ctx.render();
        window.scrollTo({top: 0});
      };
      if (ctx.billing && !ctx.billing.canCustomizePlan()) {
        ctx.openPaywallModal?.({reason: 'customize', onUnlocked: openAdd});
        return;
      }
      openAdd();
    });
  });
  document.querySelector('[data-plan-add-back]')?.addEventListener('click', () => {
    if (state.planAddMode) state.planAddMode = null;
    else state.planAddOpen = false;
    state.planAddQuery = '';
    state.planAddSelected = [];
    ctx.render();
  });
  document.querySelectorAll('[data-plan-add-mode]').forEach(btn => {
    btn.onclick = () => {
      if (btn.dataset.planAddMode === 'route' && isActivePlanCompleted(state, ctx.currentPlan())) return;
      state.planAddMode = btn.dataset.planAddMode;
      state.planAddQuery = '';
      state.planAddSelected = [];
      ctx.render();
    };
  });
  const results = document.querySelector('[data-plan-add-results]');
  const batchHost = document.querySelector('[data-plan-add-batch-host]');
  const screenEl = document.querySelector('[data-plan-add-screen]');
  const hasMini = screenEl?.dataset.hasMini === '1';

  const wireBatchBar = () => {
    document.querySelector('[data-clear-plan-add]')?.addEventListener('click', () => {
      state.planAddSelected = [];
      results?.querySelectorAll('[data-toggle-plan-add].is-selected').forEach(el => {
        el.classList.remove('is-selected');
        el.setAttribute('aria-pressed', 'false');
        const badge = el.querySelector('.plan-add-check');
        if (badge) badge.textContent = t('plan.batchSelectBtn', null, state.lang);
      });
      if (batchHost) batchHost.innerHTML = '';
      screenEl?.classList.remove('has-batch-bar');
    });
    document.querySelector('[data-confirm-plan-add]')?.addEventListener('click', () => {
      const picked = Array.isArray(state.planAddSelected) ? [...state.planAddSelected] : [];
      if (!picked.length) return;
      const ok = state.planAddMode === 'route'
        ? planActions.addWorksToActivePlan(picked)
        : planActions.addOptionalWorksToActivePlan(picked);
      if (!ok) {
        state.planAddSelected = [];
        ctx.setNotice(t('share.alreadyInMyPlanNotice', null, state.lang), false, 3000);
        ctx.render();
      }
    });
  };

  const syncBatchBar = () => {
    if (!batchHost) return;
    const count = (state.planAddSelected || []).length;
    batchHost.innerHTML = planAddBatchBarMarkup(ctx, hasMini);
    screenEl?.classList.toggle('has-batch-bar', count > 0);
    wireBatchBar();
  };

  const wireAddResults = () => results?.querySelectorAll('[data-toggle-plan-add]').forEach(el => {
    const toggle = () => {
      const id = el.dataset.togglePlanAdd;
      if (!id) return;
      const cur = Array.isArray(state.planAddSelected) ? [...state.planAddSelected] : [];
      const idx = cur.indexOf(id);
      const nextPicked = idx < 0;
      if (nextPicked) cur.push(id);
      else cur.splice(idx, 1);
      state.planAddSelected = cur;
      el.classList.toggle('is-selected', nextPicked);
      el.setAttribute('aria-pressed', String(nextPicked));
      const badge = el.querySelector('.plan-add-check');
      if (badge) badge.textContent = t(nextPicked ? 'plan.batchSelectedBtn' : 'plan.batchSelectBtn', null, state.lang);
      syncBatchBar();
    };
    el.onclick = toggle;
    el.onkeydown = event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); }
    };
  });
  wireAddResults();
  wireBatchBar();
  document.querySelector('[data-plan-add-search]')?.addEventListener('input', event => {
    state.planAddQuery = event.target.value;
    if (results) {
      results.innerHTML = planAddResultsMarkup(ctx);
      wireAddResults();
    }
  });

  document.querySelector('[data-copy-active-shared]')?.addEventListener('click', () => {
    state.planEditOpen = false;
    planActions.copySharedToMyPlan();
  });
  document.querySelector('[data-optimize-myplan]')?.addEventListener('click', () => {
    state.planEditOpen = false;
    planActions.handleOptimizeMyPlan();
  });
  document.querySelector('[data-start-optional-route]')?.addEventListener('click', () => {
    planActions.startOptionalWorksRoute();
  });
  document.querySelectorAll('[data-promote-optional]').forEach(btn => {
    btn.onclick = () => planActions.addWorkToActivePlan(btn.dataset.promoteOptional);
  });
  document.querySelectorAll('[data-remove-optional]').forEach(btn => {
    btn.onclick = () => planActions.removeOptionalWorkFromActivePlan(btn.dataset.removeOptional);
  });
  document.querySelectorAll('[data-quick-play]').forEach(btn => {
    btn.onclick = event => {
      event.stopPropagation();
      const id = btn.dataset.quickPlay;
      audio.toggleAudio(id, ctx.preferredLengthFor(byId[id]));
    };
  });
  document.querySelectorAll('[data-move-myplan]').forEach(btn => {
    btn.onclick = event => {
      event.stopPropagation();
      planActions.handleMoveMyPlan(btn.dataset.moveMyplan, Number(btn.dataset.delta));
    };
  });
  document.querySelectorAll('[data-remove-plan-work]').forEach(btn => {
    btn.onclick = event => {
      event.stopPropagation();
      planActions.removeWorkFromActivePlan(btn.dataset.removePlanWork);
    };
  });
  document.querySelectorAll('[data-remove-myplan]').forEach(btn => {
    btn.onclick = event => {
      event.stopPropagation();
      planActions.handleRemoveMyPlan(btn.dataset.removeMyplan);
    };
  });
}
