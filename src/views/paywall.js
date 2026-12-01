import {APP_NAME} from '../app-config.js';
import {SUPPORTED_LANGS, localizeWork, t} from '../i18n.js';
import {wireSheetSwipeDismiss} from '../app/sheet-swipe.js';
import {esc} from '../app/ui-helpers.js';

function paywallReasonMessage(ctx) {
  const {state, byId} = ctx;
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const modal = state.paywallModal || {};
  const reason = modal.reason || 'general';
  if (reason === 'audio') {
    const rawWork = modal.workId ? byId?.[modal.workId] : null;
    const workTitle = rawWork ? localizeWork(rawWork, lang).title : '';
    return workTitle
      ? tr('paywall.reasonAudioWork', {title: workTitle})
      : tr('paywall.reasonAudio');
  }
  if (reason === 'duration') return tr('paywall.reasonDuration');
  if (reason === 'customize') return tr('paywall.reasonCustomize');
  if (reason === 'myplan') return tr('paywall.reasonMyPlan');
  if (reason === 'theme') return tr('paywall.reasonTheme');
  return tr('paywall.reasonGeneral');
}

function compareTableMarkup(tr, {compact = false} = {}) {
  const rows = [
    {
      label: tr('paywall.row1Label'),
      free: {mark: '○', tone: 'ok', sub: tr('paywall.row1FreeSub')},
      paid: {mark: '○', tone: 'best', sub: tr('paywall.row1PaidSub')}
    },
    {
      label: tr('paywall.row2Label'),
      free: {mark: '×', tone: 'no', sub: ''},
      paid: {mark: '○', tone: 'best', sub: tr('paywall.row2PaidSub')}
    },
    {
      label: tr('paywall.row3Label'),
      free: {mark: '△', tone: 'part', sub: tr('paywall.row3FreeSub')},
      paid: {mark: '○', tone: 'best', sub: tr('paywall.row3PaidSub')}
    },
    {
      label: tr('paywall.row4Label'),
      free: {mark: '×', tone: 'no', sub: ''},
      paid: {mark: '○', tone: 'best', sub: tr('paywall.row4PaidSub')}
    }
  ];

  const cellHtml = cell => `<span class="compare-mark is-${cell.tone}">${esc(cell.mark)}</span>${cell.sub ? `<small class="compare-sub">${esc(cell.sub)}</small>` : ''}`;

  return `<div class="paywall-compare-wrap ${compact ? 'is-compact' : ''}">
    <table class="paywall-compare-table">
      <thead>
        <tr>
          <th scope="col" class="col-feature">${esc(tr('paywall.colFeature'))}</th>
          <th scope="col" class="col-free">${esc(tr('paywall.colFree'))}</th>
          <th scope="col" class="col-paid">${esc(tr('paywall.colPaid'))}</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map(row => `<tr>
          <th scope="row" class="col-feature">${esc(row.label)}</th>
          <td class="col-free">${cellHtml(row.free)}</td>
          <td class="col-paid">${cellHtml(row.paid)}</td>
        </tr>`).join('')}
      </tbody>
    </table>
  </div>`;
}

export function paywallView(ctx) {
  const {state, iconUrl} = ctx;
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);

  return `<main class="paywall-screen">
    <div class="paywall-top-bar">
      <button type="button" class="text-back-btn" data-paywall-back-lang>← ${esc(tr('app.splashLangLabel'))}</button>
      <div class="lang-switch-pills" role="group" aria-label="${esc(tr('app.language'))}">
        ${SUPPORTED_LANGS.map(item => `<button type="button" class="lang-pill ${lang === item.code ? 'active' : ''}" data-set-lang="${item.code}" aria-pressed="${lang === item.code}">${esc(item.shortLabel)}</button>`).join('')}
      </div>
    </div>

    <section class="paywall-card" aria-label="${esc(tr('paywall.screenAria'))}">
      <div class="paywall-hero">
        <div class="paywall-brand-row">
          <img class="course-brand-icon" src="${iconUrl}" alt="${esc(APP_NAME)}">
          <span class="paywall-plan-pill">${esc(tr('paywall.oneTimeBadge'))}</span>
        </div>
        <h1>${esc(tr('paywall.title'))}</h1>
        <p class="paywall-lead">${esc(tr('paywall.lead'))}</p>
      </div>

      ${compareTableMarkup(tr)}

      <div class="paywall-actions">
        <button type="button" class="primary paywall-buy-btn" data-uat-purchase>
          <span>${esc(tr('paywall.uatBuyBtn'))}</span>
          <small>${esc(tr('paywall.uatBuySub'))}</small>
        </button>
        <button type="button" class="paywall-free-btn" data-continue-free>
          ${esc(tr('paywall.continueFreeBtn'))}
        </button>
      </div>
    </section>
  </main>`;
}

export function wirePaywallView(ctx) {
  document.querySelector('[data-paywall-back-lang]')?.addEventListener('click', () => {
    ctx.state.appPhase = 'select_language';
    ctx.render();
    window.scrollTo({top: 0});
  });

  document.querySelector('[data-uat-purchase]')?.addEventListener('click', async event => {
    const btn = event.currentTarget;
    if (btn) btn.disabled = true;
    await ctx.completeUatPurchase({fromPhase: 'paywall'});
  });

  document.querySelector('[data-continue-free]')?.addEventListener('click', () => {
    ctx.state.hasSeenPaywall = true;
    ctx.state.courseEntry = 'language';
    ctx.state.appPhase = ctx.resolvePostPaywallPhase();
    ctx.persistState();
    ctx.render();
    window.scrollTo({top: 0});
  });
}

export function paywallModalMarkup(ctx) {
  const {state} = ctx;
  if (!state.paywallModal?.open) return '';
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const reasonText = paywallReasonMessage(ctx);

  return `<div class="sheet-backdrop" data-close-paywall-modal></div>
  <section class="paywall-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="paywall-modal-title">
    <div class="sheet-handle-bar">
      <span class="sheet-grabber" aria-hidden="true"></span>
      <h2 id="paywall-modal-title">${esc(tr('paywall.modalTitle'))}</h2>
      <button type="button" class="sheet-close-btn" data-close-paywall-modal aria-label="${esc(tr('app.close'))}">${esc(tr('app.closeBtn'))}</button>
    </div>

    <div class="paywall-modal-body">
      <span class="paywall-plan-pill">${esc(tr('paywall.oneTimeBadge'))}</span>
      <p class="paywall-modal-reason">${esc(reasonText)}</p>
      ${compareTableMarkup(tr, {compact: true})}
      <div class="paywall-modal-actions">
        <button type="button" class="primary paywall-buy-btn" data-uat-purchase-modal>
          <span>${esc(tr('paywall.uatBuyBtn'))}</span>
          <small>${esc(tr('paywall.uatBuySub'))}</small>
        </button>
        <button type="button" class="secondary paywall-modal-cancel-btn" data-close-paywall-modal>
          ${esc(tr('app.closeBtn'))}
        </button>
      </div>
    </div>
  </section>`;
}

export function wirePaywallModal(ctx, root = document) {
  root.querySelectorAll('[data-close-paywall-modal]').forEach(el => {
    el.addEventListener('click', () => ctx.closePaywallModal());
  });
  wireSheetSwipeDismiss({
    sheet: root.querySelector('.paywall-modal-sheet'),
    backdrop: root.querySelector('.sheet-backdrop[data-close-paywall-modal]'),
    onDismiss: () => ctx.closePaywallModal({skipTransition: true})
  });
  root.querySelector('[data-uat-purchase-modal]')?.addEventListener('click', async event => {
    const btn = event.currentTarget;
    if (btn) btn.disabled = true;
    await ctx.completeUatPurchase({fromModal: true});
  });
}

export function uatBarMarkup(ctx, {hasBottomNav = false, hasMini = false} = {}) {
  const {state} = ctx;
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const isPaid = ctx.billing ? ctx.billing.isPaidUser() : Boolean(state.isPaidUser);
  const statusLabel = isPaid ? tr('uat.statusPaid') : tr('uat.statusFree');

  return `<aside class="uat-debug-bar ${isPaid ? 'is-paid' : 'is-free'} ${hasBottomNav ? 'has-bottom-nav' : ''} ${hasMini ? 'has-mini-player' : ''}" role="region" aria-label="${esc(tr('uat.barAria'))}">
    <span class="uat-status-badge ${isPaid ? 'is-paid' : 'is-free'}">
      <i aria-hidden="true"></i>${esc(statusLabel)}
    </span>
    <button type="button" class="uat-reset-btn" data-uat-reset>${esc(tr('uat.resetBtn'))}</button>
  </aside>`;
}

export function wireUatBar(ctx, root = document) {
  root.querySelectorAll('[data-uat-reset]').forEach(btn => {
    btn.onclick = () => ctx.resetUatBilling();
  });
}
