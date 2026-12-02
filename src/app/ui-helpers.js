import {formatWorkCreatorMeta, formatWorkLocation} from '../app-config.js';
import {priorityTierFor} from '../catalog.js';
import {getLang, localizeWork, t} from '../i18n.js';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export const workStatus = (work, lang = getLang()) => formatWorkLocation(localizeWork(work, lang), lang);
export const creatorMeta = (work, lang = getLang()) => formatWorkCreatorMeta(localizeWork(work, lang), lang);
export const formatAudioLengthLabel = (length, lang = getLang()) => (
  length === 60
    ? t('audio.length60', null, lang)
    : length === 120
      ? t('audio.length120', null, lang)
      : length < 60
        ? t('audio.lengthSec', {sec: length}, lang)
        : t('audio.lengthMin', {min: length / 60}, lang)
);

export function formatClock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatRate(rate) {
  const num = Number(rate);
  if (!Number.isFinite(num)) return '1.0x';
  const rounded1 = Math.round(num * 10) / 10;
  return Math.abs(num - rounded1) < 0.001 ? `${rounded1.toFixed(1)}x` : `${Number(num.toFixed(2))}x`;
}

export function wingClass(wing) {
  return wing ? `wing-tint-${String(wing).toLowerCase()}` : 'wing-tint-unknown';
}

export function thumbMarkup(ctx, work, sizeClass = '') {
  const image = ctx.artworkImages[work.id];
  const fallbackText = esc((work.title || '?').slice(0, 1));
  if (image?.src) {
    const src = new URL(image.src, ctx.appBase).href;
    return `<span class="work-thumb ${sizeClass} ${wingClass(work.wing)}"><img src="${src}" alt="${esc(work.title)}" loading="lazy" decoding="async" onerror="this.remove()"><em>${fallbackText}</em></span>`;
  }
  return `<span class="work-thumb ${sizeClass} ${wingClass(work.wing)}" aria-hidden="true"><em>${fallbackText}</em></span>`;
}

export function priorityBadgeMarkup(work, lang = getLang()) {
  const tier = priorityTierFor(work, lang);
  return `<span class="tier-badge tier-${tier.key}">${esc(tier.label)}</span>`;
}

export function lockIconSvg(extraClass = '') {
  const cls = extraClass ? `ui-lock-icon ${extraClass}` : 'ui-lock-icon';
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="9.5" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.2" r="1" fill="currentColor" stroke="none"/></svg>`;
}

export function playIconSvg(extraClass = '') {
  const cls = extraClass ? `ui-media-icon is-play ${extraClass}` : 'ui-media-icon is-play';
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><polygon points="7.5 5 19.5 12 7.5 19 7.5 5"/></svg>`;
}

export function pauseIconSvg(extraClass = '') {
  const cls = extraClass ? `ui-media-icon is-pause ${extraClass}` : 'ui-media-icon is-pause';
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="3.8" height="14" rx="1.2"/><rect x="13.7" y="5" width="3.8" height="14" rx="1.2"/></svg>`;
}

export function skipBackIconSvg(extraClass = '') {
  const cls = extraClass ? `ui-media-icon is-skip ${extraClass}` : 'ui-media-icon is-skip';
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="18.5 18.5 9.5 12 18.5 5.5 18.5 18.5"/><line x1="6" y1="6" x2="6" y2="18"/></svg>`;
}

export function skipForwardIconSvg(extraClass = '') {
  const cls = extraClass ? `ui-media-icon is-skip ${extraClass}` : 'ui-media-icon is-skip';
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="5.5 5.5 14.5 12 5.5 18.5 5.5 5.5"/><line x1="18" y1="6" x2="18" y2="18"/></svg>`;
}

export function closeIconSvg(extraClass = '') {
  const cls = extraClass ? `ui-media-icon is-close ${extraClass}` : 'ui-media-icon is-close';
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5"/></svg>`;
}

export function proLockPillMarkup(label, {tone = 'gold', compact = false} = {}) {
  return `<span class="pro-lock-pill is-${tone} ${compact ? 'is-compact' : ''}">${lockIconSvg()}<span>${esc(label)}</span></span>`;
}

export function createNoticeController(state) {
  let noticeTimer = null;
  let removeTimer = null;

  function dismissToastEl() {
    const el = typeof document !== 'undefined' ? document.querySelector('.arrival-toast') : null;
    if (!el) return;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      el.remove();
      return;
    }
    el.classList.remove('is-dragging');
    el.classList.add('is-dismissing');
    el.style.animation = 'none';
    el.style.transform = 'translate3d(-50%, calc(-100% - 24px), 0)';
    el.style.opacity = '0';
    if (removeTimer) clearTimeout(removeTimer);
    removeTimer = setTimeout(() => {
      if (el.isConnected) el.remove();
      removeTimer = null;
    }, 200);
  }

  function setNotice(message, canUndo = false, duration = 5200, action = null) {
    if (noticeTimer) clearTimeout(noticeTimer);
    if (removeTimer) { clearTimeout(removeTimer); removeTimer = null; }
    state.notice = {message, canUndo, action};
    noticeTimer = setTimeout(() => {
      state.notice = null;
      if (canUndo) state.undo = null;
      dismissToastEl();
      noticeTimer = null;
    }, duration);
  }

  function clearProgressNotice() {
    if (noticeTimer) clearTimeout(noticeTimer);
    if (removeTimer) clearTimeout(removeTimer);
    noticeTimer = null;
    removeTimer = null;
    state.notice = null;
    state.undo = null;
  }

  return {setNotice, clearProgressNotice};
}

export function noticeMarkup(ctx, hasMini) {
  if (!ctx.state.notice) return '';
  const lang = ctx.state.lang;
  const action = ctx.state.notice.action;
  const hasDock = ctx.state.tab === 'audio' && ctx.state.myPlanIds?.length > 0;
  return `<aside class="arrival-toast ${hasMini ? 'with-mini-player' : ''} ${hasDock ? 'with-myplan-dock' : ''}" data-toast-swipe="up" role="status" aria-live="polite">
    <span>${esc(ctx.state.notice.message)}</span>
    ${ctx.state.notice.canUndo ? `<button type="button" data-undo-arrival>${esc(t('app.undo', null, lang))}</button>` : ''}
    ${action?.label && action?.id ? `<button type="button" data-notice-action="${esc(action.id)}">${esc(action.label)}</button>` : ''}
  </aside>`;
}

/**
 * 画面上部トーストの上方向スワイプ収納ジェスチャーを配線する。
 * ボタン（「元に戻す」等）のタップ操作は妨げず、本体の上ドラッグ／フリックでスムーズに閉じる。
 */
export function wireNoticeToast(ctx, root = document) {
  const toast = root?.querySelector?.('.arrival-toast');
  if (!toast || toast.dataset.swipeWired === '1') return;
  toast.dataset.swipeWired = '1';

  let gesture = null;
  const isInteractive = target => target instanceof Element && Boolean(target.closest('button, a, input, select, textarea'));

  const startGesture = (x, y, target) => {
    if (isInteractive(target)) return;
    gesture = {x, y, startedAt: Date.now(), dragging: false, dy: 0};
  };

  const moveGesture = (x, y, event) => {
    if (!gesture) return;
    const dx = x - gesture.x;
    const dy = y - gesture.y;
    if (!gesture.dragging) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { gesture = null; return; }
      if (Math.abs(dy) < 6) return;
      gesture.dragging = true;
      toast.classList.remove('is-settling');
      toast.classList.add('is-dragging');
      toast.style.animation = 'none';
    }
    if (event?.cancelable) event.preventDefault();
    const offset = dy < 0 ? dy : Math.min(dy * 0.18, 10);
    gesture.dy = offset;
    toast.style.transform = `translate3d(-50%, ${offset}px, 0)`;
    if (offset < 0) {
      const h = Math.max(48, toast.offsetHeight || 56);
      toast.style.opacity = String(Math.max(0.12, 1 - Math.abs(offset) / (h * 1.4)));
    } else {
      toast.style.opacity = '1';
    }
  };

  const finishGesture = cancelled => {
    if (!gesture?.dragging) { gesture = null; return; }
    const dy = gesture.dy;
    const elapsed = Math.max(1, Date.now() - gesture.startedAt);
    const upward = -dy;
    const dismiss = !cancelled && (upward >= 24 || (upward >= 14 && upward / elapsed >= 0.35));
    gesture = null;
    toast.classList.remove('is-dragging');

    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (dismiss) {
      ctx.clearProgressNotice?.();
      if (reduced) {
        toast.remove();
        return;
      }
      toast.classList.add('is-dismissing');
      toast.style.transform = 'translate3d(-50%, calc(-100% - 24px), 0)';
      toast.style.opacity = '0';
      setTimeout(() => {
        if (toast.isConnected) toast.remove();
      }, 200);
      return;
    }

    if (reduced) {
      toast.style.transform = '';
      toast.style.opacity = '';
      return;
    }
    toast.classList.add('is-settling');
    toast.style.transform = 'translate3d(-50%, 0, 0)';
    toast.style.opacity = '1';
    setTimeout(() => {
      toast.classList.remove('is-settling');
      toast.style.transform = '';
      toast.style.opacity = '';
    }, 200);
  };

  toast.addEventListener('touchstart', event => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    startGesture(touch.clientX, touch.clientY, event.target);
  }, {passive: true});
  toast.addEventListener('touchmove', event => {
    if (!gesture || event.touches.length !== 1) return;
    const touch = event.touches[0];
    moveGesture(touch.clientX, touch.clientY, event);
  }, {passive: false});
  toast.addEventListener('touchend', () => finishGesture(false));
  toast.addEventListener('touchcancel', () => finishGesture(true));

  toast.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    startGesture(event.clientX, event.clientY, event.target);
    if (gesture) {
      try { toast.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    }
  });
  toast.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch') moveGesture(event.clientX, event.clientY, event);
  });
  toast.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch') finishGesture(false);
  });
  toast.addEventListener('pointercancel', event => {
    if (event.pointerType !== 'touch') finishGesture(true);
  });
}

export function bottomTabsMarkup(ctx) {
  const lang = ctx.state.lang;
  const tabs = [
    {id: 'map', label: t('tabs.map', null, lang), icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3 7v13l6-3 6 3 6-3V4l-6 3-6-3Zm0 0v13m6-10v13"/></svg>'},
    {id: 'plan', label: t('tabs.plan', null, lang), icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>'},
    {id: 'audio', label: t('tabs.audio', null, lang), icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14a2 2 0 0 0 2 2h1v-5H6a2 2 0 0 0-2 2Zm16 0a2 2 0 0 1-2 2h-1v-5h1a2 2 0 0 1 2 2Z"/></svg>'},
    {id: 'settings', label: t('tabs.settings', null, lang), icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1l2-1.5-2-3.5-2.4 1a7.4 7.4 0 0 0-1.7-1l-.4-2.5h-4l-.4 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.5 2 1.5a7.4 7.4 0 0 0 0 2l-2 1.5 2 3.5 2.4-1a7.4 7.4 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.5-2-1.5c.1-.3.1-.7.1-1Z"/></svg>'}
  ];
  return `<nav class="bottom-tabs" aria-label="${esc(t('app.mainMenuAria', null, lang))}">
    ${tabs.map(tab => `<button type="button" data-tab="${tab.id}" class="${ctx.state.tab === tab.id ? 'active' : ''}" aria-current="${ctx.state.tab === tab.id ? 'page' : 'false'}">${ctx.state.tab === tab.id ? '<i class="bottom-tabs-marker" aria-hidden="true"></i>' : ''}${tab.icon}<span>${esc(tab.label)}</span></button>`).join('')}
  </nav>`;
}
