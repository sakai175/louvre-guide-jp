const DEFAULT_INTERACTIVE = 'button, a, input, select, textarea, .room-siblings-list';
const DEFAULT_HANDLE = '.sheet-handle-bar, .bulk-save-head, .sheet-grabber';

function hasScrolledAncestor(target, boundary) {
  let el = target instanceof Element ? target : null;
  while (el && el !== boundary) {
    if (el.scrollTop > 0) return true;
    el = el.parentElement;
  }
  return boundary.scrollTop > 0;
}

export function wireSheetSwipeDismiss({
  sheet,
  backdrop,
  onDismiss,
  handleSelector = null,
  interactiveSelector = DEFAULT_INTERACTIVE
}) {
  if (!sheet || !backdrop || typeof onDismiss !== 'function') return;

  let gesture = null;
  const isInteractive = target => target instanceof Element && Boolean(target.closest(interactiveSelector));
  const isOnHandle = target => target instanceof Element && Boolean(target.closest(handleSelector || DEFAULT_HANDLE));
  const canStart = target => {
    if (isInteractive(target)) return false;
    if (handleSelector) {
      return isOnHandle(target);
    }
    return true;
  };
  const startGesture = (x, y, target) => {
    gesture = {x, y, target, fromHandle: isOnHandle(target), startedAt: Date.now(), dragging: false, distance: 0};
  };

  sheet.addEventListener('touchstart', event => {
    if (event.touches.length !== 1 || !canStart(event.target)) return;
    const touch = event.touches[0];
    startGesture(touch.clientX, touch.clientY, event.target);
  }, {passive: true});

  const moveGesture = (x, y, event) => {
    if (!gesture) return;
    const dx = x - gesture.x;
    const dy = y - gesture.y;
    if (!gesture.dragging) {
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) { gesture = null; return; }
      if (dy < -8 || (!gesture.fromHandle && hasScrolledAncestor(gesture.target, sheet))) { gesture = null; return; }
      if (dy < 8) return;
      gesture.dragging = true;
      // Remove entrance animation fill-mode ('both') so inline transform/opacity takes immediate effect.
      sheet.classList.remove('guide-layer-enter');
      backdrop.classList.remove('guide-backdrop-enter');
      sheet.classList.add('is-dragging');
      backdrop.classList.add('is-dragging');
    }
    event.preventDefault();
    const distance = Math.min(Math.max(dy, 0), sheet.clientHeight);
    gesture.distance = distance;
    sheet.style.transform = `translate(-50%, ${distance}px)`;
    backdrop.style.opacity = String(Math.max(0.15, 1 - distance / (sheet.clientHeight * 0.8)));
  };

  sheet.addEventListener('touchmove', event => {
    if (!gesture || event.touches.length !== 1) return;
    const touch = event.touches[0];
    moveGesture(touch.clientX, touch.clientY, event);
  }, {passive: false});

  const finishGesture = cancelled => {
    if (!gesture?.dragging) { gesture = null; return; }
    const distance = gesture.distance;
    const elapsed = Math.max(1, Date.now() - gesture.startedAt);
    const dismiss = !cancelled && (distance > Math.min(120, sheet.clientHeight * 0.25)
      || (distance > 45 && distance / elapsed > 0.55));
    gesture = null;
    sheet.classList.remove('is-dragging');
    backdrop.classList.remove('is-dragging');
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      if (dismiss) onDismiss();
      else { sheet.style.transform = ''; backdrop.style.opacity = ''; }
      return;
    }
    sheet.classList.add('is-settling');
    backdrop.classList.add('is-settling');
    sheet.style.transform = dismiss ? 'translate(-50%, 100%)' : '';
    backdrop.style.opacity = dismiss ? '0' : '';
    window.setTimeout(() => {
      if (dismiss) {
        if (sheet.isConnected) onDismiss();
      } else {
        sheet.classList.remove('is-settling');
        backdrop.classList.remove('is-settling');
      }
    }, 220);
  };

  sheet.addEventListener('touchend', () => finishGesture(false));
  sheet.addEventListener('touchcancel', () => finishGesture(true));
  sheet.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' || event.button !== 0 || !canStart(event.target)) return;
    startGesture(event.clientX, event.clientY, event.target);
    try { sheet.setPointerCapture(event.pointerId); } catch { /* ignore */ }
  });
  sheet.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch') moveGesture(event.clientX, event.clientY, event);
  });
  sheet.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch') finishGesture(false);
  });
  sheet.addEventListener('pointercancel', event => {
    if (event.pointerType !== 'touch') finishGesture(true);
  });
}
