import {catalogWorks, priorityTierFor} from '../catalog.js';
import {activePlanMeta} from '../my-plan.js';
import {localizeWork, t} from '../i18n.js';
import {wireSheetSwipeDismiss} from '../app/sheet-swipe.js';
import {isActivePlanCompleted} from '../app/plan-actions.js';
import {creatorMeta, esc, lockIconSvg, pauseIconSvg, playIconSvg, priorityBadgeMarkup, thumbMarkup, workStatus} from '../app/ui-helpers.js';
import {curioSlotMarkup, mountCurioInstances} from '../curio/curio-controller.js';

export function savedAudioWorkIds(downloaded = []) {
  const ids = new Set();
  for (const key of downloaded) {
    const match = String(key).match(/^(.*)-\d+$/);
    if (match?.[1]) ids.add(match[1]);
  }
  return ids;
}

function downloadCompleteIconMarkup(className = '') {
  return `<svg class="${esc(className)}" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 3.2v8.1m0 0 3-3m-3 3-3-3M4 13.2v2.4h12v-2.4"/><path d="m13.8 4.8 1 1 2-2"/></svg>`;
}

export function visibleAudioWorks(ctx) {
  const {works, state} = ctx;
  return catalogWorks(works, {
    query: state.audioQuery,
    sort: state.audioSort,
    filter: state.audioFilter,
    myPlanIds: state.myPlanIds,
    savedWorkIds: savedAudioWorkIds(state.downloaded),
    lang: state.lang
  });
}

export function audioRowsMarkup(ctx, items) {
  const {state} = ctx;
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  if (!items.length) {
    return `<div class="empty-catalog">${curioSlotMarkup({pose: 'turnAround', facing: 'front', size: 'sm', variant: 'empty'})}<p>${esc(tr('catalog.emptyMsg'))}</p><button type="button" class="secondary compact-btn" data-reset-audio-filter>${esc(tr('catalog.resetFilterBtn'))}</button></div>`;
  }
  const plan = ctx.currentPlan ? ctx.currentPlan() : {id: 'myplan', ids: state.myPlanIds || [], isShared: false};
  const activeRouteSet = new Set(plan.ids || []);
  const activeOptionalSet = new Set(
    plan.isShared
      ? []
      : (ctx.optionalIdsFor ? ctx.optionalIdsFor(plan) : (state.optionalWorkIds?.[plan.id] || []))
  );
  return items.map(rawWork => {
    const work = localizeWork(rawWork, lang);
    const length = ctx.preferredLengthFor(work);
    const saved = state.downloaded.has(`${work.id}-${length}`);
    const inActivePlan = activeRouteSet.has(work.id) || activeOptionalSet.has(work.id);
    const isPlaying = state.playing === work.id;
    const hasAudio = !ctx.hasAudioFor || ctx.hasAudioFor(work.id, lang);
    const canPlay = !ctx.billing || ctx.billing.canPlayAudio(work.id);
    const canCustomize = !ctx.billing || ctx.billing.canCustomizePlan();
    const isMapped = work.locationPrecision === 'room' || work.locationPrecision === 'area';
    const locClass = work.locationPrecision === 'off-view'
      ? 'off-view'
      : work.locationPrecision === 'loan'
        ? 'loan'
        : isMapped
          ? 'mapped'
          : '';
    return `<article class="audio-row ${state.selected === work.id ? 'selected' : ''} ${isPlaying ? 'is-playing' : ''} ${inActivePlan ? 'in-myplan' : ''}" id="audio-row-${esc(work.id)}">
      <div class="audio-row-main" data-open-detail="${esc(work.id)}" role="button" tabindex="0">
        ${thumbMarkup(ctx, work, 'thumb-sm')}
        <div class="audio-row-copy">
          <strong>${esc(work.title)}</strong>
          <small class="creator-sub">${esc(creatorMeta(work, lang))}</small>
          <div class="audio-row-meta">
            ${priorityBadgeMarkup(work, lang)}
            <span class="loc-tag ${locClass}">${esc(workStatus(work, lang))}</span>
            ${saved ? `<span class="download-state saved">${downloadCompleteIconMarkup('download-complete-icon')}<span>${esc(tr('catalog.savedBadge'))}</span></span>` : ''}
          </div>
        </div>
      </div>
      <div class="audio-row-controls">
        ${!canCustomize && inActivePlan
          ? `<span class="myplan-status-badge" role="status" aria-label="${esc(tr('catalog.inMyPlanShort'))}">
              <span class="btn-icon-slot" aria-hidden="true">✓</span>
              <span>${esc(tr('catalog.inMyPlanShort'))}</span>
            </span>`
          : `<button type="button" class="myplan-toggle-btn ${inActivePlan ? 'active' : ''} ${canCustomize ? '' : 'is-locked-feature'}" data-catalog-add-work="${esc(work.id)}" aria-label="${esc(inActivePlan ? tr('catalog.inMyPlanShort') : tr('catalog.addMyPlanShort'))}" aria-pressed="${inActivePlan}">
              <span class="btn-icon-slot" aria-hidden="true">${canCustomize ? (inActivePlan ? '★' : '＋') : lockIconSvg()}</span>
              <span>${esc(inActivePlan ? tr('catalog.inMyPlanShort') : tr('catalog.addMyPlanShort'))}</span>
            </button>`}
        ${!hasAudio
          ? `<button type="button" class="play-btn is-audio-preparing" disabled aria-label="${esc(tr('audio.preparingBtn'))}"><span>${esc(tr('audio.preparingBtn'))}</span></button>
        <button type="button" class="save-btn is-audio-preparing" disabled>${esc(tr('audio.preparingBtn'))}</button>`
          : `<button type="button" class="play-btn ${isPlaying ? 'active' : ''} ${canPlay ? '' : 'is-audio-locked'}" data-audio-play="${esc(work.id)}" aria-label="${esc(!canPlay ? tr('paywall.lockedAudioAria') : isPlaying ? tr('catalog.pauseAria') : tr('catalog.playAria'))}">${!canPlay ? `<span class="btn-icon-slot" aria-hidden="true">${lockIconSvg()}</span><span>${esc(tr('catalog.playAria'))}</span>` : isPlaying ? pauseIconSvg() : playIconSvg()}</button>
        <button type="button" class="save-btn ${canPlay || saved ? '' : 'is-audio-locked'}" data-audio-download="${esc(work.id)}" ${saved ? 'disabled' : ''}>${saved ? '✓' : !canPlay ? `<span class="btn-icon-slot" aria-hidden="true">${lockIconSvg()}</span><span>${esc(tr('catalog.saveBtn'))}</span>` : esc(tr('catalog.saveBtn'))}</button>`}
      </div>
    </article>`;
  }).join('');
}

export function audioTabView(ctx, hasMini) {
  const {works, state} = ctx;
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const visible = visibleAudioWorks(ctx);
  const topCount = works.filter(w => priorityTierFor(w, lang).key === 'gold').length;
  const famousCount = works.filter(w => priorityTierFor(w, lang).key === 'silver').length;
  const masterpieceCount = works.filter(w => priorityTierFor(w, lang).key === 'bronze').length;
  const mappedCount = works.filter(w => w.locationPrecision === 'room').length;
  const unmappedCount = works.length - mappedCount;
  const savedIds = savedAudioWorkIds(state.downloaded);
  const savedCount = works.filter(w => savedIds.has(w.id)).length;
  const myPlanCount = state.myPlanIds.length;
  const myPlanSummary = myPlanCount > 0
    ? activePlanMeta({
        planMode: 'myplan',
        routes: ctx.routes,
        myPlanIds: state.myPlanIds,
        navigationIndex: ctx.navigationIndex,
        duration: state.duration,
        lang
      })
    : null;
  const hasDock = state.planMode === 'myplan' && myPlanCount > 0;
  return `<main class="tab-screen audio-screen ${hasMini ? 'has-mini-player' : ''} ${hasDock ? 'has-myplan-dock' : ''}">
    <section class="audio-header">
      <div class="audio-header-top">
        <div>
          <div class="eyebrow">${esc(tr('catalog.eyebrow'))}</div>
          <h1>${esc(tr('catalog.title', {total: works.length}))}</h1>
        </div>
      </div>
    </section>
    <section class="audio-catalog" aria-label="${esc(tr('catalog.listAria'))}">
      <div class="audio-search-bar">
        <input type="search" data-audio-search value="${esc(state.audioQuery)}" placeholder="${esc(tr('catalog.searchPlaceholder'))}" aria-label="${esc(tr('catalog.searchAria'))}">
        <button type="button" class="search-clear-btn ${state.audioQuery ? '' : 'hidden'}" data-clear-search aria-label="${esc(tr('catalog.clearSearchAria'))}">✕</button>
      </div>
      <div class="filter-chips" role="group" aria-label="${esc(tr('catalog.filterAria'))}">
        <button type="button" class="filter-chip ${state.audioFilter === 'all' ? 'active' : ''}" data-audio-filter="all">${esc(tr('catalog.filterAll', {count: works.length}))}</button>
        <button type="button" class="filter-chip chip-gold ${state.audioFilter === 'top' ? 'active' : ''}" data-audio-filter="top">${esc(tr('catalog.filterTop', {count: topCount}))}</button>
        <button type="button" class="filter-chip chip-silver ${state.audioFilter === 'famous' ? 'active' : ''}" data-audio-filter="famous">${esc(tr('catalog.filterFamous', {count: famousCount}))}</button>
        <button type="button" class="filter-chip chip-bronze ${state.audioFilter === 'masterpiece' ? 'active' : ''}" data-audio-filter="masterpiece">${esc(tr('catalog.filterMasterpiece', {count: masterpieceCount}))}</button>
        <button type="button" class="filter-chip ${state.audioFilter === 'mapped' ? 'active' : ''}" data-audio-filter="mapped">${esc(tr('catalog.filterMapped', {count: mappedCount}))}</button>
        <button type="button" class="filter-chip ${state.audioFilter === 'unmapped' ? 'active' : ''}" data-audio-filter="unmapped">${esc(tr('catalog.filterUnmapped', {count: unmappedCount}))}</button>
        <button type="button" class="filter-chip chip-saved ${state.audioFilter === 'saved' ? 'active' : ''}" data-audio-filter="saved">${downloadCompleteIconMarkup('filter-download-icon')}<span>${esc(tr('catalog.filterSaved', {count: savedCount}))}</span></button>
        <button type="button" class="filter-chip ${state.audioFilter === 'myplan' ? 'active' : ''}" data-audio-filter="myplan">${esc(tr('catalog.filterMyPlan', {count: state.myPlanIds.length}))}</button>
      </div>
      <div class="audio-sort-row">
        <span class="audio-count" aria-live="polite">${esc(tr('catalog.countLine', {visible: visible.length, total: works.length}))}</span>
        <label class="sort-select-wrap">
          <span>${esc(tr('catalog.sortLabel'))}</span>
          <select data-audio-sort>
            <option value="rank-asc" ${state.audioSort === 'rank-asc' ? 'selected' : ''}>${esc(tr('catalog.sortRank'))}</option>
            <option value="title-asc" ${state.audioSort === 'title-asc' ? 'selected' : ''}>${esc(tr('catalog.sortTitleAsc'))}</option>
            <option value="title-desc" ${state.audioSort === 'title-desc' ? 'selected' : ''}>${esc(tr('catalog.sortTitleDesc'))}</option>
            <option value="room-asc" ${state.audioSort === 'room-asc' ? 'selected' : ''}>${esc(tr('catalog.sortRoomAsc'))}</option>
            <option value="room-desc" ${state.audioSort === 'room-desc' ? 'selected' : ''}>${esc(tr('catalog.sortRoomDesc'))}</option>
          </select>
        </label>
      </div>
      <div class="audio-list">${audioRowsMarkup(ctx, visible)}</div>
    </section>
    ${hasDock ? `<aside class="myplan-dock ${hasMini ? 'with-mini-player' : ''}" aria-label="${esc(tr('catalog.myPlanDockAria'))}">
      <div class="myplan-dock-copy">
        <strong>${esc(tr('catalog.myPlanDockTitle', {count: myPlanCount}))}</strong>
        <small>${esc(tr('catalog.myPlanDockSub', {minutes: myPlanSummary.estimatedMinutes}))}</small>
      </div>
      <div class="myplan-dock-actions">
        <button type="button" class="secondary compact-btn" data-open-myplan-tab>${esc(tr('catalog.myPlanDockView'))}</button>
        <button type="button" class="primary compact-btn" data-start-myplan-map ${!myPlanSummary.routableIds.length ? 'disabled' : ''}>${esc(tr('catalog.myPlanDockStart'))}</button>
      </div>
    </aside>` : ''}
  </main>`;
}

export function wireAudioRows(ctx) {
  const {state, byId, audio, planActions} = ctx;
  const emptyEl = typeof document !== 'undefined' ? document.querySelector('.empty-catalog') : null;
  if (emptyEl) mountCurioInstances(emptyEl, {maxPerRoot: 1});

  document.querySelectorAll('[data-audio-play]').forEach(btn => {
    btn.onclick = event => {
      event.stopPropagation();
      const id = btn.dataset.audioPlay;
      audio.toggleAudio(id, ctx.preferredLengthFor(byId[id]));
    };
  });
  document.querySelectorAll('[data-audio-download]').forEach(btn => {
    btn.onclick = event => {
      event.stopPropagation();
      const id = btn.dataset.audioDownload;
      audio.saveAudioButton(btn, id, ctx.preferredLengthFor(byId[id]));
    };
  });
  document.querySelectorAll('.audio-list [data-catalog-add-work]').forEach(btn => {
    btn.onclick = event => {
      event.stopPropagation();
      const workId = btn.dataset.catalogAddWork;
      if (!workId || !byId[workId]) return;
      if (ctx.billing && !ctx.billing.canCustomizePlan()) {
        ctx.openPaywallModal?.({
          reason: 'customize',
          workId,
          onUnlocked: () => {
            state.catalogAddWorkId = workId;
            ctx.render({overlayOnly: true});
          }
        });
        return;
      }
      state.catalogAddWorkId = workId;
      ctx.render({overlayOnly: true});
    };
  });
  document.querySelectorAll('.audio-list [data-open-detail]').forEach(el => {
    const open = () => ctx.openWorkDetail(el.dataset.openDetail);
    el.onclick = open;
    el.onkeydown = event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
    };
  });
  document.querySelector('[data-reset-audio-filter]')?.addEventListener('click', () => {
    state.audioQuery = '';
    state.audioFilter = 'all';
    ctx.render();
  });
}

export function refreshAudioList(ctx) {
  const visible = visibleAudioWorks(ctx);
  const list = document.querySelector('.audio-list');
  const count = document.querySelector('.audio-count');
  const clearBtn = document.querySelector('[data-clear-search]');
  if (list) list.innerHTML = audioRowsMarkup(ctx, visible);
  if (count) count.textContent = t('catalog.countLine', {visible: visible.length, total: ctx.works.length}, ctx.state.lang);
  if (clearBtn) clearBtn.classList.toggle('hidden', !ctx.state.audioQuery);
  wireAudioRows(ctx);
}

export function wireAudioTab(ctx) {
  const {state} = ctx;

  document.querySelector('[data-audio-search]')?.addEventListener('input', event => {
    state.audioQuery = event.target.value;
    refreshAudioList(ctx);
  });
  document.querySelector('[data-clear-search]')?.addEventListener('click', () => {
    state.audioQuery = '';
    const input = document.querySelector('[data-audio-search]');
    if (input) { input.value = ''; input.focus(); }
    refreshAudioList(ctx);
  });
  document.querySelector('[data-audio-sort]')?.addEventListener('change', event => {
    state.audioSort = event.target.value;
    refreshAudioList(ctx);
  });
  document.querySelectorAll('[data-audio-filter]').forEach(btn => {
    btn.onclick = () => {
      state.audioFilter = btn.dataset.audioFilter;
      ctx.render();
    };
  });
  wireAudioRows(ctx);
}

export function catalogAddSheetMarkup(ctx) {
  const {state, byId, navigationIndex} = ctx;
  const workId = state.catalogAddWorkId;
  if (!workId || !byId[workId]) return '';
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const work = localizeWork(byId[workId], lang);
  const plan = ctx.currentPlan();
  const mapped = navigationIndex.nodes.has(`work:${workId}`);
  const inRoute = plan.ids.includes(workId);
  const isCompleted = isActivePlanCompleted(state, plan);
  const optionalIds = plan.isShared ? [] : (ctx.optionalIdsFor ? ctx.optionalIdsFor(plan) : (state.optionalWorkIds?.[plan.id] || []));
  const inOptional = !inRoute && optionalIds.includes(workId);
  return `<div class="sheet-backdrop" data-close-catalog-add></div>
  <section class="catalog-add-sheet" role="dialog" aria-modal="true" aria-label="${esc(tr('plan.addMethodTitle'))}">
    <div class="sheet-handle-bar">
      <span class="sheet-grabber" aria-hidden="true"></span>
      <h2>${esc(tr('plan.addMethodTitle'))}</h2>
      <button type="button" class="sheet-close-btn" data-close-catalog-add aria-label="${esc(tr('app.close'))}">${esc(tr('app.closeBtn'))}</button>
    </div>
    <div class="catalog-add-target">
      ${thumbMarkup(ctx, work, 'thumb-sm')}
      <div class="catalog-add-target-copy">
        <span class="catalog-add-course-pill">${esc(plan.label)}</span>
        <strong>${esc(work.title)}</strong>
        <small>${esc(workStatus(work, lang))}</small>
      </div>
    </div>
    ${plan.isShared ? `<div class="catalog-add-shared-note">
      <p>${esc(tr('share.copyToMyPlanBtn'))}</p>
      <button type="button" class="primary compact-btn" data-copy-active-shared>${esc(tr('share.copyToMyPlanBtn'))}</button>
    </div>` : `<p class="catalog-add-intro">${esc(isCompleted ? tr('plan.completedOnlyOptionalNotice') : tr('plan.addMethodIntro'))}</p>
    <div class="plan-add-choices">
      <button type="button" class="plan-add-choice" data-catalog-add-mode="route" ${!mapped || inRoute || isCompleted ? 'disabled' : ''}>
        <div class="catalog-add-choice-head">
          <strong>${esc(tr('plan.addRouteChoice'))}</strong>
          ${inRoute ? `<span class="status-pill done">${esc(tr('catalog.addedPill'))}</span>` : isCompleted ? `<span class="status-pill done">${esc(tr('plan.completedOnlyOptionalBadge'))}</span>` : !mapped ? `<span class="status-pill warn">${esc(tr('plan.statusUnmapped'))}</span>` : ''}
        </div>
        <span>${esc(isCompleted && !inRoute ? tr('plan.completedOnlyOptionalNotice') : tr('plan.addRouteDescription'))}</span>
      </button>
      <button type="button" class="plan-add-choice" data-catalog-add-mode="optional" ${inRoute || inOptional ? 'disabled' : ''}>
        <div class="catalog-add-choice-head">
          <strong>${esc(tr('plan.addOptionalChoice'))}</strong>
          ${inOptional ? `<span class="status-pill optional">${esc(tr('catalog.addedPill'))}</span>` : ''}
        </div>
        <span>${esc(tr('plan.addOptionalDescription'))}</span>
      </button>
    </div>
    ${inRoute || inOptional ? `<div class="catalog-add-footer">
      <button type="button" class="action-chip danger catalog-add-remove-btn" data-catalog-remove-work="${esc(workId)}">${esc(inOptional ? tr('plan.removeOptional') : tr('plan.removeBtn'))}</button>
    </div>` : ''}`}
  </section>`;
}

export function wireCatalogAddSheet(ctx, root = document) {
  const {state, planActions} = ctx;
  const dismiss = ({skipTransition = false} = {}) => {
    state.catalogAddWorkId = null;
    ctx.render({skipTransition, overlayOnly: true});
  };
  wireSheetSwipeDismiss({
    sheet: root.querySelector('.catalog-add-sheet'),
    backdrop: root.querySelector('.sheet-backdrop[data-close-catalog-add]'),
    onDismiss: () => dismiss({skipTransition: true})
  });
  root.querySelectorAll('[data-close-catalog-add]').forEach(el => {
    el.onclick = () => dismiss();
  });
  root.querySelectorAll('[data-catalog-add-mode]').forEach(btn => {
    btn.onclick = () => {
      const workId = state.catalogAddWorkId;
      const mode = btn.dataset.catalogAddMode;
      if (!workId) return;
      if (mode === 'route' && isActivePlanCompleted(state, ctx.currentPlan())) return;
      state.catalogAddWorkId = null;
      if (mode === 'route') {
        planActions.addWorkToActivePlan(workId);
      } else {
        planActions.addOptionalWorkToActivePlan(workId);
      }
    };
  });
  root.querySelector('[data-catalog-remove-work]')?.addEventListener('click', event => {
    const workId = event.currentTarget.dataset.catalogRemoveWork;
    if (!workId) return;
    const plan = ctx.currentPlan();
    const inRoute = plan.ids.includes(workId);
    state.catalogAddWorkId = null;
    if (inRoute) planActions.removeWorkFromActivePlan(workId);
    else planActions.removeOptionalWorkFromActivePlan(workId);
  });
}
