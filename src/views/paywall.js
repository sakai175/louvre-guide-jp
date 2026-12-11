import {APP_NAME} from '../app-config.js';
import {DEFAULT_SELECTED_PLAN_ID} from '../billing-config.js';
import {SUPPORTED_LANGS, localizeWork, t} from '../i18n.js';
import {wireSheetSwipeDismiss} from '../app/sheet-swipe.js';
import {esc} from '../app/ui-helpers.js';
import {curioSlotMarkup, destroyCurioInstances, mountCurioInstances} from '../curio/curio-controller.js';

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

export function planLabelFor(planId, tr) {
  if (planId === 'day1') return tr('paywall.plan1DayTitle');
  if (planId === 'annual') return tr('paywall.planAnnualTitle');
  return tr('paywall.plan3DayTitle');
}

function planDurationLabelFor(planId, tr) {
  if (planId === 'day1') return tr('paywall.plan1DayDuration');
  if (planId === 'annual') return tr('paywall.planAnnualDuration');
  return tr('paywall.plan3DayDuration');
}

function selectedPlanIdFor(ctx) {
  const raw = ctx.state?.selectedBillingPlanId;
  return (raw === 'day1' || raw === 'day3' || raw === 'annual') ? raw : DEFAULT_SELECTED_PLAN_ID;
}

function planCatalogFor(ctx) {
  if (ctx.billing?.getPlanCatalog) return ctx.billing.getPlanCatalog();
  return [
    {id: 'day1', billingType: 'non_renewing', durationHours: 24, recommended: false, priceString: '¥1,000', isFallbackPrice: true},
    {id: 'day3', billingType: 'non_renewing', durationHours: 72, recommended: true, priceString: '¥1,800', isFallbackPrice: true},
    {id: 'annual', billingType: 'auto_renewing', durationHours: 8760, recommended: false, priceString: '¥2,800', isFallbackPrice: true}
  ];
}

function planSelectorMarkup(ctx, tr, {compact = false} = {}) {
  const catalog = planCatalogFor(ctx);
  const selectedId = selectedPlanIdFor(ctx);

  return `<div class="paywall-plan-grid ${compact ? 'is-compact' : ''}" role="radiogroup" aria-label="${esc(tr('paywall.planSelectAria'))}">
    ${catalog.map(plan => {
      const title = planLabelFor(plan.id, tr);
      const selected = plan.id === selectedId;
      return `<button type="button" class="paywall-plan-card ${selected ? 'is-selected' : ''} ${plan.recommended ? 'is-recommended' : ''}" role="radio" aria-checked="${selected}" data-select-billing-plan="${esc(plan.id)}">
        ${plan.recommended ? `<span class="paywall-plan-rec">${esc(tr('paywall.planRecommendedBadge'))}</span>` : ''}
        <strong class="paywall-plan-name">${esc(title)}</strong>
        <span class="paywall-plan-price">${esc(plan.priceString)}</span>
      </button>`;
    }).join('')}
  </div>`;
}

function storeBuyCopy(ctx, tr) {
  const selectedId = selectedPlanIdFor(ctx);
  const catalog = planCatalogFor(ctx);
  const activePlan = catalog.find(p => p.id === selectedId) || catalog[1] || catalog[0];
  const platform = ctx.billing?.getPlatform?.() || 'web';
  const planName = planLabelFor(activePlan.id, tr);

  return {
    platform,
    planId: activePlan.id,
    title: tr('paywall.storeBuyPlanBtn', {plan: planName, price: activePlan.priceString})
  };
}

function devTestMarkup(tr, selectedPlanId, {isModal = false} = {}) {
  const mainAttr = isModal ? 'data-uat-purchase-modal' : 'data-uat-purchase';
  const selectedName = planLabelFor(selectedPlanId, tr);
  return `<div class="paywall-dev-box ${isModal ? 'is-compact' : ''}">
    <span class="paywall-dev-label">${esc(tr('paywall.devTestHeading'))}</span>
    <button type="button" class="secondary paywall-dev-btn" ${mainAttr} data-uat-plan="${esc(selectedPlanId)}">
      <span>${esc(tr('paywall.uatBuyBtn'))}（${esc(selectedName)}）</span>
      <small>${esc(tr('paywall.uatBuySub'))}</small>
    </button>
    <div class="paywall-dev-plan-chips" role="group" aria-label="${esc(tr('paywall.devTestHeading'))}">
      <button type="button" class="chip ${selectedPlanId === 'day1' ? 'active' : ''}" data-uat-quick-plan="day1">${esc(tr('paywall.plan1DayTitle'))}</button>
      <button type="button" class="chip ${selectedPlanId === 'day3' ? 'active' : ''}" data-uat-quick-plan="day3">${esc(tr('paywall.plan3DayTitle'))}</button>
      <button type="button" class="chip ${selectedPlanId === 'annual' ? 'active' : ''}" data-uat-quick-plan="annual">${esc(tr('paywall.planAnnualTitle'))}</button>
    </div>
  </div>`;
}

function compareTableMarkup(tr, {compact = false} = {}) {
  // 無料版：館内マップ（○）、ルートは45分コースのみ（△）、マイプラン不可（×）、音声・事前保存は固定3作品のみ（△）
  const rows = [
    {
      label: tr('paywall.row1Label'),
      free: {mark: '○', tone: 'ok', sub: tr('paywall.row1FreeSub')},
      paid: {mark: '○', tone: 'best', sub: tr('paywall.row1PaidSub')}
    },
    {
      label: tr('paywall.row2Label'),
      free: {mark: '△', tone: 'part', sub: tr('paywall.row2FreeSub')},
      paid: {mark: '○', tone: 'best', sub: tr('paywall.row2PaidSub')}
    },
    {
      label: tr('paywall.row3Label'),
      free: {mark: '×', tone: 'no', sub: tr('paywall.row3FreeSub')},
      paid: {mark: '○', tone: 'best', sub: tr('paywall.row3PaidSub')}
    },
    {
      label: tr('paywall.row4Label'),
      free: {mark: '△', tone: 'part', sub: tr('paywall.row4FreeSub')},
      paid: {mark: '○', tone: 'best', sub: tr('paywall.row4PaidSub')}
    },
    {
      label: tr('paywall.row5Label'),
      free: {mark: '△', tone: 'part', sub: tr('paywall.row5FreeSub')},
      paid: {mark: '○', tone: 'best', sub: tr('paywall.row5PaidSub')}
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

function activationNoticeMarkup(tr, {compact = false} = {}) {
  const bodyId = compact ? 'paywall-modal-activation-body' : 'paywall-activation-body';
  return `<div class="paywall-activation-notice ${compact ? 'is-compact' : ''}" role="note">
    <button type="button" class="paywall-activation-summary" data-toggle-activation-notice aria-expanded="false" aria-controls="${bodyId}">
      <strong>${esc(tr('paywall.activationDeadlineNotice'))}</strong>
      <span class="paywall-activation-chevron" aria-hidden="true">⌄</span>
    </button>
    <div id="${bodyId}" class="paywall-activation-details" inert>
      <div class="paywall-activation-copy">
        <p class="paywall-activation-body">${esc(tr('paywall.activationRuleSub'))}</p>
        <button type="button" class="paywall-activation-help" data-open-activation-example aria-haspopup="dialog">
          <span class="paywall-help-badge" aria-hidden="true">?</span>
          ${esc(tr('paywall.activationHelpAria'))}
        </button>
      </div>
    </div>
  </div>`;
}

function wireActivationNotice(root) {
  root?.querySelectorAll('[data-toggle-activation-notice]').forEach(button => {
    button.addEventListener('click', () => {
      const expanded = button.getAttribute('aria-expanded') !== 'true';
      const details = button.nextElementSibling;
      button.setAttribute('aria-expanded', String(expanded));
      details.inert = !expanded;
      details.classList.toggle('is-open', expanded);
    });
  });
}

export function activationExamplePopupMarkup(ctx) {
  const {state} = ctx;
  if (!state?.activationExampleOpen) return '';
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);

  return `<div class="sheet-backdrop paywall-example-backdrop" data-close-activation-example></div>
  <section class="paywall-example-dialog" role="dialog" aria-modal="true" aria-labelledby="paywall-example-title">
    <div class="paywall-example-head">
      <h2 id="paywall-example-title" class="paywall-example-dialog-title">${esc(tr('paywall.activationExampleTitle'))}</h2>
      <button type="button" class="sheet-close-btn" data-close-activation-example aria-label="${esc(tr('app.close'))}">${esc(tr('app.closeBtn'))}</button>
    </div>
    <div class="paywall-example-body">
      <ol class="paywall-example-steps">
        <li>${esc(tr('paywall.activationExampleStep1'))}</li>
        <li>${esc(tr('paywall.activationExampleStep2'))}</li>
        <li>${esc(tr('paywall.activationExampleStep3'))}</li>
      </ol>
      <p class="paywall-example-free-note">${esc(tr('paywall.activationExampleFreeAudio'))}</p>
    </div>
    <div class="paywall-example-actions">
      <button type="button" class="primary paywall-example-close-btn" data-close-activation-example>${esc(tr('app.closeBtn'))}</button>
    </div>
  </section>`;
}

export function wireActivationExamplePopup(ctx, root = document) {
  if (!ctx?.state?.activationExampleOpen) return;
  root.querySelectorAll('[data-close-activation-example]').forEach(el => {
    el.addEventListener('click', () => ctx.closeActivationExample?.());
  });
}

export function passActivateConfirmPopupMarkup(ctx) {
  const {state, byId} = ctx;
  const dialog = state?.passActivateConfirm;
  if (!dialog?.open) return '';
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const planId = dialog.planId || ctx.billing?.getMyPassSummary?.()?.unusedPass?.planId || DEFAULT_SELECTED_PLAN_ID;
  const plan = planLabelFor(planId, tr);
  const duration = planDurationLabelFor(planId, tr);
  const rawWork = dialog.workId ? byId?.[dialog.workId] : null;
  const workTitle = rawWork ? localizeWork(rawWork, lang).title : '';

  return `<div class="sheet-backdrop pass-activate-confirm-backdrop" data-cancel-pass-activate></div>
  <section class="pass-activate-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="pass-activate-confirm-title" aria-label="${esc(tr('paywall.activateConfirmAria'))}">
    <div class="paywall-example-head">
      <h2 id="pass-activate-confirm-title" class="paywall-example-dialog-title">${esc(tr('paywall.activateConfirmTitle'))}</h2>
      <button type="button" class="sheet-close-btn" data-cancel-pass-activate aria-label="${esc(tr('app.close'))}">${esc(tr('app.closeBtn'))}</button>
    </div>
    <div class="pass-activate-confirm-body">
      <div class="paywall-curio-stage is-activate">
        ${curioSlotMarkup({pose: 'celebrateGrounded', facing: 'front', size: 'sm', variant: 'paywall'})}
      </div>
      <p class="pass-activate-confirm-lead">${esc(tr('paywall.activateConfirmBody', {plan, duration}))}</p>
      ${workTitle ? `<p class="pass-activate-confirm-work">${esc(tr('paywall.activateConfirmWork', {title: workTitle}))}</p>` : ''}
      <p class="pass-activate-confirm-hint">${esc(tr('paywall.activateConfirmHint'))}</p>
    </div>
    <div class="pass-activate-confirm-actions">
      <button type="button" class="primary" data-confirm-pass-activate>${esc(tr('paywall.activateConfirmStartBtn'))}</button>
      <button type="button" class="secondary" data-cancel-pass-activate>${esc(tr('paywall.activateConfirmCancelBtn'))}</button>
    </div>
  </section>`;
}

export function wirePassActivateConfirmPopup(ctx, root = document) {
  if (!ctx?.state?.passActivateConfirm?.open) return;
  const dialog = root.querySelector('.pass-activate-confirm-dialog');
  if (dialog) mountCurioInstances(dialog, {maxPerRoot: 1});
  root.querySelector('[data-confirm-pass-activate]')?.addEventListener('click', () => {
    if (dialog) destroyCurioInstances(dialog);
    ctx.resolvePassActivateConfirm?.(true);
  });
  root.querySelectorAll('[data-cancel-pass-activate]').forEach(el => {
    el.addEventListener('click', () => {
      if (dialog) destroyCurioInstances(dialog);
      ctx.resolvePassActivateConfirm?.(false);
    });
  });
}

export function devCodePopupMarkup(ctx) {
  const {state} = ctx;
  const dialog = state?.devCodeModal;
  if (!dialog?.open) return '';
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const planId = selectedPlanIdFor(ctx);
  const plan = planLabelFor(planId, tr);
  const errorText = dialog.error ? tr(dialog.error) : '';

  return `<div class="sheet-backdrop dev-code-backdrop" data-close-dev-code></div>
  <section class="dev-code-dialog" role="dialog" aria-modal="true" aria-labelledby="dev-code-dialog-title">
    <div class="paywall-example-head">
      <h2 id="dev-code-dialog-title" class="paywall-example-dialog-title">${esc(tr('paywall.devCodeTitle'))}</h2>
      <button type="button" class="sheet-close-btn" data-close-dev-code aria-label="${esc(tr('app.close'))}">${esc(tr('app.closeBtn'))}</button>
    </div>
    <form class="dev-code-form" data-dev-code-form>
      <p class="dev-code-desc">${esc(tr('paywall.devCodeDesc', {plan}))}</p>
      <input
        type="text"
        class="dev-code-input"
        data-dev-code-input
        value="${esc(dialog.value || '')}"
        placeholder="${esc(tr('paywall.devCodePlaceholder'))}"
        aria-label="${esc(tr('paywall.devCodeInputAria'))}"
        autocomplete="off"
        autocapitalize="characters"
        spellcheck="false"
      >
      ${errorText ? `<div class="dev-code-error-row">
        ${curioSlotMarkup({pose: 'surprised', facing: 'front', size: 'sm', variant: 'error'})}
        <p class="dev-code-error" role="alert">${esc(errorText)}</p>
      </div>` : ''}
      <div class="paywall-example-actions">
        <button type="submit" class="primary" data-submit-dev-code>${esc(tr('paywall.devCodeSubmitBtn'))}</button>
        <button type="button" class="secondary" data-close-dev-code>${esc(tr('app.closeBtn'))}</button>
      </div>
    </form>
  </section>`;
}

export function wireDevCodePopup(ctx, root = document) {
  if (!ctx?.state?.devCodeModal?.open) return;
  const dialog = root.querySelector('.dev-code-dialog');
  if (dialog) mountCurioInstances(dialog, {maxPerRoot: 1});
  root.querySelectorAll('[data-close-dev-code]').forEach(el => {
    el.addEventListener('click', () => {
      if (dialog) destroyCurioInstances(dialog);
      ctx.closeDevCodeModal?.();
    });
  });
  const input = root.querySelector('[data-dev-code-input]');
  if (input && typeof input.focus === 'function') {
    setTimeout(() => {
      if (input.isConnected) input.focus();
    }, 0);
  }
  root.querySelector('[data-dev-code-form]')?.addEventListener('submit', event => {
    event.preventDefault();
    const code = input ? input.value : '';
    ctx.submitDeveloperCode?.({
      code,
      planId: selectedPlanIdFor(ctx),
      fromPhase: ctx.state.devCodeModal?.fromPhase || null,
      fromModal: Boolean(ctx.state.devCodeModal?.fromModal)
    });
  });
}

export function paywallView(ctx) {
  const {state, iconUrl} = ctx;
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const storeBuy = storeBuyCopy(ctx, tr);
  const devTestEnabled = ctx.billing ? ctx.billing.isDevTestControlsEnabled() : true;
  const devCodeEnabled = ctx.billing?.isDeveloperCodeEnabled ? ctx.billing.isDeveloperCodeEnabled() : true;

  return `<main class="paywall-screen">
    <div class="paywall-top-bar">
      ${!state.hasChosenLang ? `<button type="button" class="text-back-btn" data-paywall-back-lang>← ${esc(tr('app.splashLangLabel'))}</button>` : '<span></span>'}
      <div class="lang-switch-pills" role="group" aria-label="${esc(tr('app.language'))}">
        ${SUPPORTED_LANGS.map(item => `<button type="button" class="lang-pill ${lang === item.code ? 'active' : ''}" data-set-lang="${item.code}" aria-pressed="${lang === item.code}">${esc(item.shortLabel)}</button>`).join('')}
      </div>
    </div>

    <section class="paywall-card" aria-label="${esc(tr('paywall.screenAria'))}">
      <div class="paywall-hero">
        <div class="paywall-brand-row">
          <img class="course-brand-icon" src="${iconUrl}" alt="${esc(APP_NAME)}">
          <span class="paywall-plan-pill">${esc(tr('paywall.threeTierBadge'))}</span>
        </div>
        <div class="paywall-curio-stage">
          ${curioSlotMarkup({pose: 'listenGrounded', facing: 'quarter-right', size: 'md', variant: 'paywall'})}
        </div>
      </div>

      ${compareTableMarkup(tr)}
      ${planSelectorMarkup(ctx, tr)}
      ${activationNoticeMarkup(tr, {compact: false})}

      <div class="paywall-actions">
        <button type="button" class="primary paywall-buy-btn" data-store-purchase data-billing-platform="${esc(storeBuy.platform)}" data-billing-plan="${esc(storeBuy.planId)}">
          <span>${esc(storeBuy.title)}</span>
        </button>
        <button type="button" class="paywall-free-btn" data-continue-free>
          ${esc(tr('paywall.continueFreeBtn'))}
        </button>
        <div class="paywall-footer">
          <div class="paywall-sub-actions">
            <button type="button" class="paywall-restore-btn" data-restore-purchase>
              ${esc(tr('paywall.restoreBtn'))}
            </button>
            ${devCodeEnabled ? `<span class="paywall-sub-divider" aria-hidden="true">・</span>
            <button type="button" class="paywall-restore-btn paywall-dev-code-btn" data-open-dev-code="paywall">
              ${esc(tr('paywall.devCodeBtn'))}
            </button>` : ''}
          </div>
          <p class="unofficial-guide-note" role="note">${esc(tr('settings.infoServiceBody'))}</p>
          <nav class="legal-links-inline paywall-legal-links" aria-label="${esc(tr('settings.legalLinksLabel'))}">
            <a target="_blank" rel="noopener noreferrer" href="./terms.html#${lang === 'en' || lang === 'fr' ? lang : 'ja'}">${esc(tr('settings.termsLink'))}</a>
            <a target="_blank" rel="noopener noreferrer" href="./privacy.html#${lang === 'en' || lang === 'fr' ? lang : 'ja'}">${esc(tr('settings.privacyLink'))}</a>
            <a target="_blank" rel="noopener noreferrer" href="./tokushoho.html">${esc(tr('settings.tokushohoLink'))}</a>
          </nav>
        </div>
        ${devTestEnabled ? devTestMarkup(tr, storeBuy.planId, {isModal: false}) : ''}
      </div>
    </section>
  </main>`;
}

export function wirePaywallView(ctx) {
  const screen = typeof document !== 'undefined' ? document.querySelector('.paywall-screen') : null;
  wireActivationNotice(screen);
  const mounted = screen ? mountCurioInstances(screen, {maxPerRoot: 1}) : [];
  const curio = mounted[0] || null;

  document.querySelector('[data-paywall-back-lang]')?.addEventListener('click', () => {
    ctx.state.appPhase = 'select_language';
    ctx.render();
    window.scrollTo({top: 0});
  });

  document.querySelectorAll('.paywall-screen [data-select-billing-plan]').forEach(btn => {
    btn.addEventListener('click', () => {
      ctx.selectBillingPlan?.(btn.dataset.selectBillingPlan);
    });
  });

  document.querySelectorAll('.paywall-screen [data-open-activation-example]').forEach(btn => {
    btn.addEventListener('click', () => {
      ctx.openActivationExample?.();
    });
  });

  document.querySelector('[data-store-purchase]')?.addEventListener('click', async event => {
    const btn = event.currentTarget;
    const planId = btn?.dataset?.billingPlan || selectedPlanIdFor(ctx);
    if (btn) btn.disabled = true;
    const ok = await ctx.completeStorePurchase({fromPhase: 'paywall', planId});
    if (!ok) {
      curio?.setPose('surprised');
      if (btn && btn.isConnected) btn.disabled = false;
    }
  });

  document.querySelector('[data-restore-purchase]')?.addEventListener('click', async event => {
    const btn = event.currentTarget;
    if (btn) btn.disabled = true;
    const ok = await ctx.restoreStorePurchases({fromPhase: 'paywall'});
    if (!ok) {
      curio?.setPose('surprised');
      if (btn && btn.isConnected) btn.disabled = false;
    }
  });

  document.querySelector('.paywall-screen [data-open-dev-code]')?.addEventListener('click', () => {
    ctx.openDevCodeModal?.({fromPhase: 'paywall', fromModal: false});
  });

  document.querySelector('[data-uat-purchase]')?.addEventListener('click', async event => {
    const btn = event.currentTarget;
    const planId = btn?.dataset?.uatPlan || selectedPlanIdFor(ctx);
    if (btn) btn.disabled = true;
    const ok = await ctx.completeUatPurchase({fromPhase: 'paywall', planId});
    if (!ok && btn && btn.isConnected) btn.disabled = false;
  });

  document.querySelectorAll('.paywall-screen [data-uat-quick-plan]').forEach(btn => {
    btn.addEventListener('click', async event => {
      const target = event.currentTarget;
      const planId = target?.dataset?.uatQuickPlan || DEFAULT_SELECTED_PLAN_ID;
      if (target) target.disabled = true;
      const ok = await ctx.completeUatPurchase({fromPhase: 'paywall', planId});
      if (!ok && target && target.isConnected) target.disabled = false;
    });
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
  const storeBuy = storeBuyCopy(ctx, tr);
  const devTestEnabled = ctx.billing ? ctx.billing.isDevTestControlsEnabled() : true;
  const devCodeEnabled = ctx.billing?.isDeveloperCodeEnabled ? ctx.billing.isDeveloperCodeEnabled() : true;

  return `<div class="sheet-backdrop" data-close-paywall-modal></div>
  <section class="paywall-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="paywall-modal-title">
    <div class="sheet-handle-bar">
      <span class="sheet-grabber" aria-hidden="true"></span>
      <h2 id="paywall-modal-title">${esc(tr('paywall.modalTitle'))}</h2>
      <button type="button" class="sheet-close-btn" data-close-paywall-modal aria-label="${esc(tr('app.close'))}">${esc(tr('app.closeBtn'))}</button>
    </div>

    <div class="paywall-modal-body">
      <div class="paywall-modal-curio-head">
        <div class="paywall-curio-stage is-modal">
          ${curioSlotMarkup({pose: 'listenGrounded', facing: 'quarter-right', size: 'sm', variant: 'paywall'})}
        </div>
        <div class="paywall-modal-curio-copy">
          <span class="paywall-plan-pill">${esc(tr('paywall.threeTierBadge'))}</span>
          <p class="paywall-modal-reason">${esc(reasonText)}</p>
        </div>
      </div>
      ${compareTableMarkup(tr, {compact: true})}
      ${planSelectorMarkup(ctx, tr, {compact: true})}
      ${activationNoticeMarkup(tr, {compact: true})}
      <div class="paywall-modal-actions">
        <button type="button" class="primary paywall-buy-btn" data-store-purchase-modal data-billing-platform="${esc(storeBuy.platform)}" data-billing-plan="${esc(storeBuy.planId)}">
          <span>${esc(storeBuy.title)}</span>
        </button>
        <button type="button" class="secondary paywall-modal-cancel-btn" data-close-paywall-modal>
          ${esc(tr('app.closeBtn'))}
        </button>
      </div>
      <div class="paywall-footer">
        <div class="paywall-modal-utility-row">
          <button type="button" class="paywall-restore-btn" data-restore-purchase-modal>
            ${esc(tr('paywall.restoreBtn'))}
          </button>
          ${devCodeEnabled ? `<span class="paywall-sub-divider" aria-hidden="true">・</span>
          <button type="button" class="paywall-restore-btn paywall-dev-code-btn" data-open-dev-code="modal">
            ${esc(tr('paywall.devCodeBtn'))}
          </button>` : ''}
        </div>
        <p class="unofficial-guide-note is-compact" role="note">${esc(tr('settings.infoServiceBody'))}</p>
        <nav class="legal-links-inline paywall-legal-links is-compact" aria-label="${esc(tr('settings.legalLinksLabel'))}">
          <a target="_blank" rel="noopener noreferrer" href="./terms.html#${lang === 'en' || lang === 'fr' ? lang : 'ja'}">${esc(tr('settings.termsLink'))}</a>
          <a target="_blank" rel="noopener noreferrer" href="./privacy.html#${lang === 'en' || lang === 'fr' ? lang : 'ja'}">${esc(tr('settings.privacyLink'))}</a>
          <a target="_blank" rel="noopener noreferrer" href="./tokushoho.html">${esc(tr('settings.tokushohoLink'))}</a>
        </nav>
      </div>
      ${devTestEnabled ? devTestMarkup(tr, storeBuy.planId, {isModal: true}) : ''}
    </div>
  </section>`;
}

export function wirePaywallModal(ctx, root = document) {
  const sheet = root.querySelector('.paywall-modal-sheet');
  wireActivationNotice(sheet);
  const mounted = sheet ? mountCurioInstances(sheet, {maxPerRoot: 1}) : [];
  const curio = mounted[0] || null;
  root.querySelectorAll('[data-close-paywall-modal]').forEach(el => {
    el.addEventListener('click', () => {
      if (sheet) destroyCurioInstances(sheet);
      ctx.closePaywallModal();
    });
  });
  wireSheetSwipeDismiss({
    sheet,
    backdrop: root.querySelector('.sheet-backdrop[data-close-paywall-modal]'),
    onDismiss: () => {
      if (sheet) destroyCurioInstances(sheet);
      ctx.closePaywallModal({skipTransition: true});
    }
  });
  root.querySelectorAll('.paywall-modal-sheet [data-select-billing-plan]').forEach(btn => {
    btn.addEventListener('click', () => {
      ctx.selectBillingPlan?.(btn.dataset.selectBillingPlan, {overlayOnly: true});
    });
  });
  root.querySelectorAll('.paywall-modal-sheet [data-open-activation-example]').forEach(btn => {
    btn.addEventListener('click', () => {
      ctx.openActivationExample?.();
    });
  });
  root.querySelector('[data-store-purchase-modal]')?.addEventListener('click', async event => {
    const btn = event.currentTarget;
    const planId = btn?.dataset?.billingPlan || selectedPlanIdFor(ctx);
    if (btn) btn.disabled = true;
    const ok = await ctx.completeStorePurchase({fromModal: true, planId});
    if (!ok) {
      curio?.setPose('surprised');
      if (btn && btn.isConnected) btn.disabled = false;
    }
  });
  root.querySelector('[data-restore-purchase-modal]')?.addEventListener('click', async event => {
    const btn = event.currentTarget;
    if (btn) btn.disabled = true;
    const ok = await ctx.restoreStorePurchases({fromModal: true});
    if (!ok) {
      curio?.setPose('surprised');
      if (btn && btn.isConnected) btn.disabled = false;
    }
  });
  root.querySelector('.paywall-modal-sheet [data-open-dev-code]')?.addEventListener('click', () => {
    ctx.openDevCodeModal?.({fromPhase: null, fromModal: true});
  });
  root.querySelector('[data-uat-purchase-modal]')?.addEventListener('click', async event => {
    const btn = event.currentTarget;
    const planId = btn?.dataset?.uatPlan || selectedPlanIdFor(ctx);
    if (btn) btn.disabled = true;
    const ok = await ctx.completeUatPurchase({fromModal: true, planId});
    if (!ok && btn && btn.isConnected) btn.disabled = false;
  });
  root.querySelectorAll('.paywall-modal-sheet [data-uat-quick-plan]').forEach(btn => {
    btn.addEventListener('click', async event => {
      const target = event.currentTarget;
      const planId = target?.dataset?.uatQuickPlan || DEFAULT_SELECTED_PLAN_ID;
      if (target) target.disabled = true;
      const ok = await ctx.completeUatPurchase({fromModal: true, planId});
      if (!ok && target && target.isConnected) target.disabled = false;
    });
  });
}

export function uatBarMarkup(ctx, {hasBottomNav = false, hasMini = false} = {}) {
  const {state} = ctx;
  if (ctx.billing && !ctx.billing.isDevTestControlsEnabled()) return '';
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const summary = ctx.billing?.getMyPassSummary?.();
  const isPaid = ctx.billing ? ctx.billing.isPaidUser() : Boolean(state.isPaidUser);
  const activePlanId = ctx.billing?.getActivePlanId?.() || null;
  const passStateText = summary?.status === 'unused'
    ? tr('myPass.statusUnused')
    : summary?.status === 'active'
      ? tr('myPass.statusActive')
      : tr('uat.statusPaid');
  const statusLabel = isPaid
    ? (activePlanId ? `${passStateText} · ${planLabelFor(activePlanId, tr)}` : passStateText)
    : tr('uat.statusFree');

  return `<aside class="uat-debug-bar ${isPaid ? 'is-paid' : 'is-free'} ${hasBottomNav ? 'has-bottom-nav' : ''} ${hasMini ? 'has-mini-player' : ''}" role="region" aria-label="${esc(tr('uat.barAria'))}">
    <span class="uat-status-badge ${isPaid ? 'is-paid' : 'is-free'}">
      <i aria-hidden="true"></i>${esc(statusLabel)}
    </span>
    ${!isPaid ? `<button type="button" class="uat-unlock-btn" data-uat-quick-unlock>${esc(tr('uat.quickUnlockBtn'))}</button>` : ''}
    ${summary?.status === 'unused' && summary?.unusedPass?.id ? `<button type="button" class="uat-unlock-btn" data-uat-activate-pass="${esc(summary.unusedPass.id)}">${esc(tr('myPass.activateBtn'))}</button>` : ''}
    <button type="button" class="uat-reset-btn" data-uat-reset>${esc(tr('uat.resetBtn'))}</button>
  </aside>`;
}

export function wireUatBar(ctx, root = document) {
  root.querySelectorAll('[data-uat-quick-unlock]').forEach(btn => {
    btn.onclick = async () => {
      btn.disabled = true;
      await ctx.completeUatPurchase({fromBar: true, planId: selectedPlanIdFor(ctx)});
    };
  });
  root.querySelectorAll('[data-uat-activate-pass]').forEach(btn => {
    btn.onclick = async () => {
      btn.disabled = true;
      await ctx.activateMyPass?.(btn.dataset.uatActivatePass);
    };
  });
  root.querySelectorAll('[data-uat-reset]').forEach(btn => {
    btn.onclick = () => ctx.resetUatBilling();
  });
}
