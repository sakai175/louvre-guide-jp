import {PLAYBACK_RATES} from '../app-config.js';
import {navigationStateFromRoute} from '../navigation.js';
import {SUPPORTED_LANGS, t} from '../i18n.js';
import {esc, formatRate} from '../app/ui-helpers.js';
import {curioSlotMarkup, mountCurioInstances} from '../curio/curio-controller.js';
import {startOnboardingTour} from './onboarding-tour.js';

function settingsIconSvg(kind) {
  const paths = {
    audio: '<path d="M5 10v4h3l4 3V7l-4 3z"/><path d="M15 9.2c1.5 1.5 1.5 4.1 0 5.6M17.8 6.7c2.9 2.9 2.9 7.7 0 10.6"/>',
    billing: '<rect x="4" y="6" width="16" height="12" rx="2"/><path d="M4 10h16M8 15h3"/>',
    account: '<circle cx="12" cy="8" r="3.2"/><path d="M5.5 19c.7-3.4 3-5.2 6.5-5.2s5.8 1.8 6.5 5.2"/>',
    appearance: '<circle cx="12" cy="12" r="3.5"/><path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M18.5 5.5l-1.4 1.4M6.9 17.1l-1.4 1.4"/>',
    offline: '<path d="M12 3v11m0 0 4-4m-4 4-4-4"/><path d="M5 17.5v2h14v-2"/>',
    support: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 3.3 2.4c-.9.4-1.2 1-1.2 1.8M12 17h.01"/>',
    info: '<path d="M4 5.5h6.5A3.5 3.5 0 0 1 14 9v10a3.5 3.5 0 0 0-3.5-3.5H4z"/><path d="M20 5.5h-6.5A3.5 3.5 0 0 0 10 9v10a3.5 3.5 0 0 1 3.5-3.5H20z"/>'
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[kind] || paths.info}</svg>`;
}

function settingsDisclosure({id, title, summary, body, kind = 'info', className = ''}) {
  return `<section class="settings-disclosure ${className}" data-settings-disclosure>
    <button type="button" class="settings-disclosure-toggle" data-settings-toggle aria-expanded="false" aria-controls="${id}">
      <span class="settings-disclosure-icon">${settingsIconSvg(kind)}</span>
      <span class="settings-disclosure-copy">
        <strong>${esc(title)}</strong>
        ${summary ? `<small>${esc(summary)}</small>` : ''}
      </span>
      <svg class="settings-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7.5 5 5 5-5"/></svg>
    </button>
    <div class="settings-disclosure-panel" id="${id}" aria-hidden="true" inert>
      <div class="settings-disclosure-panel-inner">${body}</div>
    </div>
  </section>`;
}

function formatPassDate(iso, lang = 'ja') {
  if (!iso || !Number.isFinite(Date.parse(iso))) return '—';
  const d = new Date(iso);
  if (lang === 'ja') {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}/${m}/${day}`;
  }
  try {
    return new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    }).format(d);
  } catch {
    return iso.slice(0, 10);
  }
}

function formatRemainingTime(ms, tr) {
  const safeMs = Math.max(0, Number(ms) || 0);
  const hours = Math.max(1, Math.ceil(safeMs / (3600 * 1000)));
  if (hours >= 48) {
    return tr('myPass.remainingDays', {days: Math.ceil(hours / 24)});
  }
  return tr('myPass.remainingHours', {hours});
}

function planNameFor(planId, tr) {
  if (planId === 'day1') return tr('paywall.plan1DayTitle');
  if (planId === 'annual') return tr('paywall.planAnnualTitle');
  if (planId === 'day3') return tr('paywall.plan3DayTitle');
  return '';
}

export function settingsTabView(ctx, hasMini) {
  const {state, sources, imageCredits} = ctx;
  const lang = state.lang;
  const tr = (key, params) => t(key, params, lang);
  const plan = ctx.currentPlan();
  const items = ctx.planWorks();
  const allSaved = items.length > 0 && items.every(w => state.downloaded.has(`${w.id}-${ctx.preferredLengthFor(w)}`));
  const saveBtnText = state.bulkDownload.active
    ? tr('plan.savingBulk', {done: state.bulkDownload.done, total: state.bulkDownload.total})
    : allSaved
      ? tr('settings.allSaved')
      : tr('settings.bulkSaveBtn', {label: plan.label, count: items.length});

  const auth = state.auth;
  const authStatusText = auth.status === 'syncing'
    ? tr('auth.syncSyncing')
    : auth.status === 'error'
      ? tr('auth.syncError')
      : auth.pending
        ? tr('auth.syncPending')
        : tr('auth.syncIdle');
  const accountBody = `<div class="account-sync-card" aria-label="${esc(tr('auth.sectionTitle'))}">
      ${!auth.configured
        ? `<p class="account-status-muted">${esc(tr('auth.notConfigured'))}</p>`
        : auth.user
          ? `<div class="setting-row">
              <div>
                <strong>${esc(tr('auth.signedInAs', {email: auth.user.email || auth.user.id}))}</strong>
                <small>${esc(authStatusText)}</small>
              </div>
              <div class="setting-actions">
                <button type="button" class="primary compact-btn" data-sync-now ${auth.status === 'syncing' || state.offline ? 'disabled' : ''}>${esc(tr('auth.syncNowBtn'))}</button>
                <button type="button" class="secondary compact-btn" data-sign-out>${esc(tr('auth.signOutBtn'))}</button>
              </div>
            </div>`
          : `<div class="account-login-box">
              <button type="button" class="primary compact-btn" data-signin-google>${esc(tr('auth.googleBtn'))}</button>
              <form class="auth-email-form" data-signin-email novalidate>
                <label for="auth-email">${esc(tr('auth.emailLabel'))}</label>
                <div class="room-input-row">
                  <input id="auth-email" name="email" type="email" autocomplete="email" value="${esc(auth.emailDraft)}" placeholder="${esc(tr('auth.emailPlaceholder'))}">
                  <button type="submit" class="secondary compact-btn" ${auth.status === 'sending' ? 'disabled' : ''}>${esc(auth.status === 'sending' ? tr('auth.sendingLink') : tr('auth.sendLinkBtn'))}</button>
                </div>
              </form>
              ${auth.message ? `<p class="auth-msg-ok" role="status">${esc(auth.message)}</p>` : ''}
              ${auth.error ? `<p class="room-error" role="alert">${esc(auth.error)}</p>` : ''}
            </div>`}
    </div>`;

  const passSummary = ctx.billing?.getMyPassSummary?.() || {
    status: (ctx.billing ? ctx.billing.isPaidUser() : Boolean(state.isPaidUser)) ? 'active' : 'none',
    hasValidPass: ctx.billing ? ctx.billing.isPaidUser() : Boolean(state.isPaidUser),
    currentPass: null,
    activePass: null,
    unusedPass: null,
    unusedPasses: [],
    activationDeadline: null,
    activationDaysRemaining: 0,
    expiresAt: null,
    remainingMs: 0
  };
  const isPaid = Boolean(passSummary.hasValidPass);
  const currentPass = passSummary.currentPass;
  const activePlanName = planNameFor(currentPass?.planId || ctx.billing?.getActivePlanId?.(), tr);
  const billingSummaryText = passSummary.status === 'unused'
    ? `${tr('myPass.statusUnused')}${activePlanName ? ` · ${activePlanName}` : ''}`
    : passSummary.status === 'active'
      ? `${tr('myPass.statusActive')}${activePlanName ? ` · ${activePlanName}` : ''}`
      : passSummary.status === 'expired'
        ? `${tr('myPass.statusExpired')}${activePlanName ? ` · ${activePlanName}` : ''}`
        : tr('settings.billingFreeStatus');

  const unusedPassMarkup = passSummary.unusedPass
    ? `<div class="mypass-card is-unused" data-mypass-status="unused">
        <div class="mypass-card-head">
          <span class="mypass-status-pill is-unused">${esc(tr('myPass.statusUnused'))}</span>
          <strong>${esc(planNameFor(passSummary.unusedPass.planId, tr))}</strong>
        </div>
        <p class="mypass-deadline" data-mypass-activation-deadline>${esc(tr('myPass.activationDeadlineLine', {
          date: formatPassDate(passSummary.unusedPass.activationDeadline, lang),
          days: passSummary.activationDaysRemaining
        }))}</p>
        <p class="mypass-note">${esc(tr('myPass.unusedHint'))}</p>
        <p class="mypass-note">${esc(tr('myPass.preloadNote'))}</p>
        <div class="setting-actions">
          <button type="button" class="primary compact-btn" data-activate-pass="${esc(passSummary.unusedPass.id)}">${esc(tr('myPass.activateBtn'))}</button>
          <button type="button" class="secondary compact-btn" data-open-paywall-settings>${esc(tr('myPass.buyAnotherBtn'))}</button>
        </div>
      </div>`
    : '';

  const activePassMarkup = passSummary.activePass
    ? `<div class="mypass-card is-active" data-mypass-status="active">
        <div class="mypass-card-head">
          <span class="mypass-status-pill is-active">${esc(tr('myPass.statusActive'))}</span>
          <strong>${esc(planNameFor(passSummary.activePass.planId, tr))}</strong>
        </div>
        ${passSummary.expiresAt ? `<p class="mypass-deadline" data-mypass-expires-at>${esc(tr('myPass.expiresAtLine', {
          date: formatPassDate(passSummary.expiresAt, lang)
        }))}（${esc(formatRemainingTime(passSummary.remainingMs, tr))}）</p>` : ''}
        <div class="setting-actions">
          <button type="button" class="secondary compact-btn" data-open-paywall-settings>${esc(tr('myPass.buyAnotherBtn'))}</button>
          <button type="button" class="secondary compact-btn" data-restore-purchase>${esc(tr('paywall.restoreBtn'))}</button>
        </div>
      </div>`
    : '';

  const expiredPassMarkup = !isPaid && passSummary.status === 'expired'
    ? `<div class="mypass-card is-expired" data-mypass-status="expired">
        <div class="mypass-card-head">
          <span class="mypass-status-pill is-expired">${esc(tr('myPass.statusExpired'))}</span>
          <strong>${esc(activePlanName)}</strong>
        </div>
        <p class="mypass-note">${esc(tr('myPass.expiredHint'))}</p>
        <div class="setting-actions">
          <button type="button" class="primary compact-btn" data-open-paywall-settings>${esc(tr('myPass.buyAnotherBtn'))}</button>
          <button type="button" class="secondary compact-btn" data-restore-purchase>${esc(tr('paywall.restoreBtn'))}</button>
        </div>
      </div>`
    : '';

  const freePassMarkup = !isPaid && passSummary.status === 'none'
    ? `<div class="setting-row">
        <div>
          <strong>${esc(tr('settings.billingFreeStatus'))}</strong>
        </div>
        <div class="setting-actions">
          <button type="button" class="primary compact-btn" data-open-paywall-settings>${esc(tr('settings.billingUpgradeBtn'))}</button>
          <button type="button" class="secondary compact-btn" data-restore-purchase>${esc(tr('paywall.restoreBtn'))}</button>
        </div>
      </div>`
    : '';

  const billingBody = `<div class="mypass-panel" aria-label="${esc(tr('settings.billingSectionTitle'))}">
      ${activePassMarkup}
      ${unusedPassMarkup}
      ${expiredPassMarkup}
      ${freePassMarkup}
    </div>`;

  const languageLabel = SUPPORTED_LANGS.find(item => item.code === lang)?.label || lang.toUpperCase();
  const themeLabel = state.themeMode === 'light'
    ? tr('settings.themeLight')
    : state.themeMode === 'dark'
      ? tr('settings.themeDark')
      : tr('settings.themeAuto');
  const textSizeLabel = state.largeText ? tr('mini.textLarge') : tr('mini.textNormal');
  const routeLabel = state.preferElevator ? tr('course.elevatorShort') : tr('course.shortest');

  const audioBody = `<div class="setting-row">
      <div>
        <strong>${esc(tr('settings.speedTitlePrefix'))}<span data-rate-readout>${formatRate(state.playbackRate)}</span>${esc(tr('settings.speedTitleSuffix'))}</strong>
      </div>
      <div class="rate-chips">
        ${PLAYBACK_RATES.map(r => `<button type="button" class="chip ${Math.abs(state.playbackRate - r) < 0.01 ? 'active' : ''}" data-set-rate="${r}">${formatRate(r)}</button>`).join('')}
      </div>
    </div>
    <div class="setting-row">
      <div>
        <strong>${esc(tr('mini.autoPlayTitle'))}</strong>
      </div>
      <button type="button" class="chip ${state.autoPlayNext ? 'active' : ''}" data-toggle-autoplay aria-pressed="${state.autoPlayNext}">${state.autoPlayNext ? 'ON' : 'OFF'}</button>
    </div>`;

  const appearanceBody = `<div class="setting-row">
      <div>
        <strong>${esc(tr('app.language'))}</strong>
      </div>
      <div class="rate-chips" role="group" aria-label="${esc(tr('app.language'))}">
        ${SUPPORTED_LANGS.map(item => `<button type="button" class="chip ${lang === item.code ? 'active' : ''}" data-set-lang="${item.code}" aria-pressed="${lang === item.code}">${esc(item.label)}</button>`).join('')}
      </div>
    </div>
    <div class="setting-row">
      <div>
        <strong>${esc(tr('settings.themeTitle'))}</strong>
      </div>
      <div class="rate-chips" role="group" aria-label="${esc(tr('settings.themeTitle'))}">
        <button type="button" class="chip ${state.themeMode === 'light' ? 'active' : ''}" data-set-theme="light" aria-pressed="${state.themeMode === 'light'}">${esc(tr('settings.themeLight'))}</button>
        <button type="button" class="chip ${state.themeMode === 'dark' ? 'active' : ''}" data-set-theme="dark" aria-pressed="${state.themeMode === 'dark'}">${esc(tr('settings.themeDark'))}</button>
        <button type="button" class="chip ${state.themeMode === 'system' ? 'active' : ''}" data-set-theme="system" aria-pressed="${state.themeMode === 'system'}">${esc(tr('settings.themeAuto'))}</button>
      </div>
    </div>
    <div class="setting-row">
      <div>
        <strong>${esc(tr('mini.textSizeTitle'))}</strong>
      </div>
      <div class="rate-chips">
        <button type="button" class="chip ${!state.largeText ? 'active' : ''}" data-set-large-text="false">${esc(tr('mini.textNormal'))}</button>
        <button type="button" class="chip ${state.largeText ? 'active' : ''}" data-set-large-text="true">${esc(tr('mini.textLarge'))}</button>
      </div>
    </div>`;

  const offlineBody = `<div class="setting-row">
      <div>
        <strong>${esc(tr('settings.cacheTitle'))}</strong>
        <small>${esc(tr('settings.cacheCount', {count: state.downloaded.size}))}</small>
      </div>
      <div class="setting-actions">
        <button type="button" class="primary compact-btn" data-bulk-download ${!items.length || state.bulkDownload.active || allSaved ? 'disabled' : ''}>${esc(saveBtnText)}</button>
        ${state.downloaded.size ? `<button type="button" class="secondary compact-btn" data-clear-cache>${esc(tr('settings.clearCacheBtn'))}</button>` : ''}
      </div>
    </div>
    <div class="setting-row">
      <div>
        <strong>${esc(tr('course.routePrefLabel'))}</strong>
      </div>
      <div class="route-mode-subtoggle">
        <button type="button" class="${!state.preferElevator ? 'active' : ''}" data-prefer-elevator="false">${esc(tr('course.shortest'))}</button>
        <button type="button" class="${state.preferElevator ? 'active' : ''}" data-prefer-elevator="true">${esc(tr('course.elevatorShort'))}</button>
      </div>
    </div>`;

  const supportBody = `<div class="setting-row">
      <div>
        <strong>${esc(tr('tour.replayTitle'))}</strong>
      </div>
      <button type="button" class="secondary compact-btn" data-replay-onboarding>${esc(tr('tour.replayBtn'))}</button>
    </div>
    <div class="setting-row">
      <div>
        <strong>${esc(tr('settings.resetTitle'))}</strong>
      </div>
      <button type="button" class="secondary compact-btn" data-reset-progress>${esc(tr('settings.resetBtn'))}</button>
    </div>
    <div class="setting-row">
      <div>
        <strong>${esc(tr('settings.refreshCacheTitle'))}</strong>
      </div>
      <button type="button" class="secondary compact-btn" data-force-refresh-app>${esc(tr('settings.refreshCacheBtn'))}</button>
    </div>`;

  const formatCreditArtist = artist => String(artist || '')
    .replace(/<div[^>]*display:\s*none[^>]*>[\s\S]*?<\/div>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const renderImageCredit = c => {
    const artist = formatCreditArtist(c.artist);
    const licenseMarkup = c.licenseUrl
      ? `<a target="_blank" rel="noreferrer" href="${esc(c.licenseUrl)}">${esc(c.license)}</a>`
      : esc(c.license);
    const modifiedNote = /^CC\s+BY/i.test(c.license || '') ? ` · ${esc(tr('settings.creditResized'))}` : '';
    const sourceUrl = `https://commons.wikimedia.org/wiki/${encodeURIComponent(c.file)}`;
    return `<p>${esc(c.file)} · ${esc(artist)} · ${licenseMarkup}${modifiedNote} <a target="_blank" rel="noreferrer" href="${sourceUrl}">${esc(tr('settings.creditSource'))}</a></p>`;
  };

  const legalHash = (lang === 'en' || lang === 'fr') ? `#${lang}` : '#ja';
  const informationBody = `<div class="visit-note settings-information-body">
      <ul class="information-list">
        <li><strong>${esc(tr('settings.infoLocLabel'))}</strong><span>${esc(tr('settings.infoLocBody'))}</span></li>
        <li><strong>${esc(tr('settings.infoDateLabel'))}</strong><span>${esc(tr('settings.infoDateBody', {date: sources.checkedAt}))}</span></li>
        <li><strong>${esc(tr('settings.infoMapLabel'))}</strong><span>${esc(tr('settings.infoMapSource'))}</span></li>
        <li><strong>${esc(tr('settings.infoPlanLabel'))}</strong><span>${esc(tr('settings.infoPlanSource'))}</span></li>
        <li><strong>${esc(tr('settings.infoDbLabel'))}</strong><span>${esc(tr('settings.infoDbSource'))}</span></li>
        <li><strong>${esc(tr('settings.infoAvailLabel'))}</strong><span>${esc(tr('settings.infoAvailSource'))}</span></li>
        <li><strong>${esc(tr('settings.infoPwaLabel'))}</strong><span>${esc(tr('settings.infoPwaBody'))}</span></li>
        <li><strong>${esc(tr('settings.infoServiceLabel'))}</strong><span>${esc(tr('settings.infoServiceBody'))}</span></li>
        <li><strong>${esc(tr('settings.legalLinksLabel'))}</strong><span class="legal-links-inline"><a target="_blank" rel="noopener noreferrer" href="./terms.html${legalHash}">${esc(tr('settings.termsLink'))}</a><a target="_blank" rel="noopener noreferrer" href="./privacy.html${legalHash}">${esc(tr('settings.privacyLink'))}</a><a target="_blank" rel="noopener noreferrer" href="./tokushoho.html">${esc(tr('settings.tokushohoLink'))}</a><a target="_blank" rel="noopener noreferrer" href="./support.html">${esc(tr('settings.supportLink'))}</a></span></li>
      </ul>
      <div class="data-scope">
        <h3>${esc(tr('settings.scopeTitle'))}</h3>
        <p>${esc(tr('settings.scopeBody'))}</p>
        <details class="image-credits">
          <summary>${esc(tr('settings.creditsSummary', {count: imageCredits.length}))}</summary>
          ${imageCredits.map(renderImageCredit).join('')}
        </details>
      </div>
    </div>`;

  return `<main class="tab-screen other-page ${hasMini ? 'has-mini-player' : ''}">
    <div class="settings-header-row">
      <div class="settings-header-title">
        <div class="eyebrow">${esc(tr('settings.eyebrow'))}</div>
        <h1>${esc(tr('settings.title'))}</h1>
      </div>
      <div class="settings-curio-track" aria-hidden="true">
        <div class="settings-curio-runner">
          ${curioSlotMarkup({pose: 'runRight', facing: 'front', size: 'sm', variant: 'runner'})}
        </div>
      </div>
    </div>

    <div class="settings-groups-wrap">
      <section class="settings-group" aria-labelledby="settings-group-visit">
        <h2 class="settings-group-heading" id="settings-group-visit">${esc(tr('settings.groupVisitHeading'))}</h2>
        <div class="settings-accordion-stack">
          ${settingsDisclosure({id: 'settings-audio-panel', title: tr('mini.settingsTitle'), summary: `${formatRate(state.playbackRate)} · ${tr('mini.autoPlayTitle')} ${state.autoPlayNext ? 'ON' : 'OFF'}`, body: audioBody, kind: 'audio'})}
          ${settingsDisclosure({id: 'settings-appearance-panel', title: tr('settings.appearanceSectionTitle'), summary: `${languageLabel} · ${themeLabel} · ${textSizeLabel}`, body: appearanceBody, kind: 'appearance'})}
          ${settingsDisclosure({id: 'settings-offline-panel', title: tr('settings.cardTitle'), summary: `${tr('settings.cacheCount', {count: state.downloaded.size})} · ${routeLabel}`, body: offlineBody, kind: 'offline'})}
        </div>
      </section>

      <section class="settings-group" aria-labelledby="settings-group-account">
        <h2 class="settings-group-heading" id="settings-group-account">${esc(tr('settings.groupAccountHeading'))}</h2>
        <div class="settings-accordion-stack">
          ${settingsDisclosure({id: 'settings-billing-panel', title: tr('settings.billingSectionTitle'), summary: billingSummaryText, body: billingBody, kind: 'billing', className: 'billing-status-card'})}
          ${settingsDisclosure({id: 'settings-account-panel', title: tr('auth.sectionTitle'), summary: auth.user ? (auth.user.email || auth.user.id) : tr('auth.guestSummary'), body: accountBody, kind: 'account'})}
        </div>
      </section>

      <section class="settings-group" aria-labelledby="settings-group-support">
        <h2 class="settings-group-heading" id="settings-group-support">${esc(tr('settings.groupSupportHeading'))}</h2>
        <div class="settings-accordion-stack">
          ${settingsDisclosure({id: 'settings-support-panel', title: tr('settings.supportSectionTitle'), summary: '', body: supportBody, kind: 'support'})}
          ${settingsDisclosure({id: 'settings-information-panel', title: tr('settings.infoTitle'), summary: tr('settings.infoDateBody', {date: sources.checkedAt}), body: informationBody, kind: 'info'})}
        </div>
      </section>
    </div>
  </main>`;
}

export function wireSettingsTab(ctx) {
  const {state, navigationIndex, audio, cloudSync} = ctx;
  const curioTrack = typeof document !== 'undefined' ? document.querySelector('.settings-curio-track') : null;
  if (curioTrack) mountCurioInstances(curioTrack, {maxPerRoot: 1});

  const setDisclosureOpen = (section, open) => {
    const toggle = section.querySelector('[data-settings-toggle]');
    const panel = section.querySelector('.settings-disclosure-panel');
    section.classList.toggle('is-open', open);
    toggle?.setAttribute('aria-expanded', String(open));
    panel?.setAttribute('aria-hidden', String(!open));
    if (panel) panel.inert = !open;
  };
  document.querySelectorAll('[data-settings-toggle]').forEach(toggle => {
    toggle.addEventListener('click', () => {
      const section = toggle.closest('[data-settings-disclosure]');
      if (!section) return;
      const nextOpen = toggle.getAttribute('aria-expanded') !== 'true';
      document.querySelectorAll('[data-settings-disclosure].is-open').forEach(openSection => {
        if (openSection !== section) setDisclosureOpen(openSection, false);
      });
      setDisclosureOpen(section, nextOpen);
    });
  });

  document.querySelectorAll('[data-open-paywall-settings]').forEach(btn => {
    btn.addEventListener('click', () => {
      ctx.openPaywallModal?.({reason: 'general'});
    });
  });
  document.querySelectorAll('[data-activate-pass]').forEach(btn => {
    btn.addEventListener('click', async event => {
      const target = event.currentTarget;
      const passId = target?.dataset?.activatePass || null;
      if (target) target.disabled = true;
      const ok = await ctx.activateMyPass?.(passId);
      if (!ok && target && target.isConnected) target.disabled = false;
    });
  });
  document.querySelectorAll('.billing-status-card [data-restore-purchase]').forEach(btn => {
    btn.addEventListener('click', async event => {
      const target = event.currentTarget;
      if (target) target.disabled = true;
      const ok = await ctx.restoreStorePurchases?.({fromSettings: true});
      if (!ok && target && target.isConnected) target.disabled = false;
    });
  });

  document.querySelector('[data-signin-google]')?.addEventListener('click', () => cloudSync?.signInWithGoogle());
  document.querySelector('[data-signin-email]')?.addEventListener('submit', event => {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get('email');
    cloudSync?.signInWithEmail(email);
  });
  document.querySelector('[data-sync-now]')?.addEventListener('click', () => cloudSync?.syncNow({silent: false}));
  document.querySelector('[data-sign-out]')?.addEventListener('click', () => cloudSync?.signOut());
  document.querySelector('[data-clear-cache]')?.addEventListener('click', audio.clearAudioCache);
  document.querySelector('[data-replay-onboarding]')?.addEventListener('click', () => startOnboardingTour(ctx));
  document.querySelectorAll('[data-set-theme]').forEach(btn => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.setTheme;
      if (!['light', 'dark', 'system'].includes(next) || state.themeMode === next) return;
      state.themeMode = next;
      ctx.applyTheme?.(next);
      ctx.persistState();
      ctx.render({skipTransition: true});
    });
  });
  document.querySelector('[data-reset-progress]')?.addEventListener('click', () => {
    if (!window.confirm(t('settings.resetConfirm', null, state.lang))) return;
    ctx.clearProgressNotice();
    state.viewed.clear();
    state.audioPositions = {};
    state.navigation = navigationStateFromRoute(navigationIndex, ctx.routableIds());
    state.selected = ctx.currentPlan().ids[0] ?? null;
    const resetNode = state.navigation?.currentNodeId ? navigationIndex.nodes.get(state.navigation.currentNodeId) : null;
    state.floor = Number.isFinite(resetNode?.floor) ? resetNode.floor : -2;
    ctx.persistState();
    ctx.setNotice(t('notice.progressReset', null, state.lang), false, 3500);
    ctx.render();
  });
  document.querySelector('[data-force-refresh-app]')?.addEventListener('click', () => {
    ctx.forceRefreshApp?.({resetState: false});
  });
}
