// Enlarge small UI text within its existing layout. A whole peer group shares
// a size that preserves every member's original line count and box.
export function preferredTextSize(size, {body = false} = {}) {
  if (size >= 14) return size;
  const preferred = body ? Math.max(13, size + 1) : size + (size < 11.5 ? 2 : 1);
  return Math.min(14, size + 2, preferred);
}

const PEER_GROUPS = [
  ['.bottom-tabs', 'button span, button', 12.5],
  ['.plan-card-action-row, .progress-next-actions', 'button, button span', 13],
  ['.audio-row-controls', 'button, button span, .myplan-status-badge, .myplan-status-badge span', 12.5],
  ['.course-route-switch, .route-mode-subtoggle, .map-subtabs', 'button', 12.5],
  ['.filter-chips, .rate-preset-chips, .lang-switch-pills', 'button, button span', 12.5],
  ['.floor-tabs', 'button small', 11.5],
  ['.floor-tabs', 'button', 14],
  ['.map-controls', 'button', 14],
  ['.paywall-compare-table', '.compare-mark', 14],
  ['.paywall-compare-table', '.compare-sub', 13],
  ['.paywall-compare-table', 'th', 14],
  ['.paywall-plan-grid', '.paywall-plan-name', 14],
  ['.paywall-plan-grid', '.paywall-plan-price', 16],
  ['.paywall-sub-actions, .paywall-modal-utility-row', 'button', 14],
  ['.detail-quick-actions, .sheet-player-controls', 'button, button span', 13],
  ['.first-stop-actions, .share-tabs', 'button, button span', 13.5],
  ['.setting-actions, .myplan-dock-actions, .plan-add-batch-actions', 'button, button span', 13],
  ['.rate-chips, .share-modal-tabs', 'button, button span', 12.5],
  ['.share-popup-actions, .tour-actions', 'button, button span', 14],
  ['.paywall-modal-actions', 'button, button span', 15],
];
const BOXES = 'button, .chip, .filter-chip, [class*="-badge"], [class*="-pill"], .loc-tag, .download-state, .paywall-plan-rec, .step-num, .plan-order, .splash-hint';
const LAYOUT_BOXES = '.settings-disclosure, .audio-row, .plan-card, .paywall-compare-wrap, .course-mode-tabs, .step-head, .setting-row, .bottom-tabs';
const EXCLUDE = 'svg, script, style, option, textarea, [inert], .work-thumb, .curio-slot, .large-text .detail-text-section';
const SMALL_TEXT = 'small, .legal-links-inline a, .unofficial-guide-note, .loc-tag, .status-pill, .tier-badge, .download-state, .elapsed-pill, .rate-tick-label, .rate-tick-sub';
const managedRoots = new WeakMap();
const px = value => Number.parseFloat(value) || 0;

function textRects(element) {
  const rects = [];
  for (const node of element.childNodes) {
    if (node.nodeType !== 3 || !node.textContent.trim()) continue;
    const range = element.ownerDocument.createRange();
    range.selectNodeContents(node);
    rects.push(...[...range.getClientRects()].filter(rect => rect.width > .1 && rect.height > .1));
  }
  return rects;
}

function lineCount(rects) {
  const lines = [];
  for (const rect of rects) {
    if (!lines.some(top => Math.abs(top - rect.top) < 2)) lines.push(rect.top);
  }
  return lines.length;
}

function contentBounds(element) {
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return {
    left: rect.left + px(style.paddingLeft) + px(style.borderLeftWidth),
    right: rect.right - px(style.paddingRight) - px(style.borderRightWidth),
  };
}

function boundaryFor(element) {
  if (element.matches(BOXES)) return element;
  let parent = element.parentElement;
  while (parent && parent.id !== 'app') {
    if (parent.matches(BOXES)) return parent;
    if (getComputedStyle(parent).display !== 'inline') break;
    parent = parent.parentElement;
  }
  return getComputedStyle(element).display === 'inline' ? parent || element : element;
}

function groupFor(element, size) {
  // Same kind of label across cards remains the same size, including selected,
  // disabled and paid/locked variants. Unclassed text uses its parent's role.
  const role = element.classList[0] || `${element.parentElement?.classList[0] || 'text'}:${element.tagName}`;
  const preferred = preferredTextSize(size, {body: element.matches('p, .detail-text-section *')});
  return {key: `${role}:${element.tagName}`, preferred: element.matches(SMALL_TEXT) ? Math.max(size, Math.min(12.5, preferred)) : preferred};
}

export function applyReadableTypography(root) {
  if (!root?.isConnected) return;
  managedRoots.get(root)?.();
  const originals = new Map();
  const remember = (element, properties) => {
    const saved = originals.get(element) || new Map();
    for (const property of properties) {
      if (!saved.has(property)) saved.set(property, element.style.getPropertyValue(property));
    }
    originals.set(element, saved);
  };
  const restore = () => {
    for (const [element, properties] of originals) {
      for (const [property, value] of properties) {
        if (value) element.style.setProperty(property, value);
        else element.style.removeProperty(property);
      }
    }
  };
  managedRoots.set(root, restore);

  const groups = new Map();
  const boxes = new Map();
  const layoutBoxes = new Map([...root.querySelectorAll(LAYOUT_BOXES)].map(element => [element, element.getBoundingClientRect()]));
  const peers = new Map();
  for (const [container, members, preferred] of PEER_GROUPS) {
    for (const owner of root.querySelectorAll(container)) {
      for (const element of owner.querySelectorAll(members)) {
        if (!peers.has(element)) peers.set(element, {key: `${container}:${members}`, preferred, peer: true});
      }
    }
  }
  const walker = root.ownerDocument.createTreeWalker(root, 1, {acceptNode: element => element.matches(EXCLUDE) ? 2 : 1});
  for (let element = walker.nextNode(); element; element = walker.nextNode()) {
    const hasText = [...element.childNodes].some(node => node.nodeType === 3 && /[\p{L}\p{N}]/u.test(node.textContent));
    if (!hasText && !peers.has(element)) continue;
    const style = getComputedStyle(element);
    const size = px(style.fontSize);
    const {key, preferred, peer} = peers.get(element) || groupFor(element, size);
    if (!peer && size >= 14) continue;
    const rects = textRects(element);
    if (style.visibility === 'hidden' || !element.getBoundingClientRect().width) continue;
    if (!rects.length && !peer) continue;
    const entry = {element, size, lines: lineCount(rects), rects, lineHeight: style.lineHeight, boundary: boundaryFor(element), font: `${style.fontFamily}:${style.fontWeight}:${style.letterSpacing}`};
    const group = groups.get(key) || {entries: [], preferred, minimum: size, guards: new Set()};
    group.entries.push(entry);
    group.preferred = Math.min(group.preferred, preferred);
    group.minimum = Math.min(group.minimum, size, preferred);
    groups.set(key, group);
    for (let parent = element; parent && parent !== root; parent = parent.parentElement) {
      if (layoutBoxes.has(parent)) group.guards.add(parent);
    }
    const box = element.closest(BOXES);
    if (box && !boxes.has(box)) boxes.set(box, box.getBoundingClientRect());
  }

  // Already-full or ellipsized single lines cannot grow. Resolve that common
  // case before trial layouts (notably the 200-row audio catalogue).
  for (const group of groups.values()) {
    const measured = new Set();
    group.measureEntries = [];
    for (const entry of group.entries) {
      const bounds = contentBounds(entry.boundary);
      const signature = JSON.stringify([entry.element.textContent, entry.size, entry.lines, entry.font,
        (bounds.right - bounds.left).toFixed(2), entry.rects.map(rect => [(rect.left - bounds.left).toFixed(2), rect.width.toFixed(2)])]);
      if (!measured.has(signature)) {
        measured.add(signature);
        group.measureEntries.push(entry);
      }
      if (entry.lines !== 1) continue;
      const textWidth = entry.rects.reduce((width, rect) => width + rect.width, 0);
      if (textWidth >= bounds.right - bounds.left - .5) {
        group.preferred = Math.min(group.preferred, Math.max(group.minimum, entry.size));
      }
    }
  }

  // Pin only text controls/badges to their measured size; cards, grids, padding
  // and navigation geometry stay in the existing stylesheet. On resize these
  // inline constraints are removed before the responsive layout is measured.
  for (const [box, rect] of boxes) {
    if (!rect.width || !rect.height || getComputedStyle(box).display === 'inline') continue;
    remember(box, ['inline-size', 'min-inline-size', 'max-inline-size', 'block-size']);
    box.style.inlineSize = `${rect.width}px`;
    box.style.minInlineSize = `${rect.width}px`;
    box.style.maxInlineSize = `${rect.width}px`;
    box.style.blockSize = `${rect.height}px`;
  }
  for (const group of groups.values()) {
    for (const entry of group.entries) {
      remember(entry.element, ['font-size', 'line-height']);
      // Keep the original line box even when the glyphs become larger.
      entry.element.style.lineHeight = entry.lineHeight === 'normal' ? `${entry.size * 1.2}px` : entry.lineHeight;
    }
  }
  const setSize = (group, size) => {
    for (const {element} of group.entries) element.style.fontSize = `${size}px`;
  };
  let boundsCache = new Map();
  let layoutCache = new Map();
  const fits = group => group.measureEntries.every(entry => {
    if (!entry.rects.length) return true;
    const rects = textRects(entry.element);
    if (lineCount(rects) > entry.lines) return false;
    if (!boundsCache.has(entry.boundary)) boundsCache.set(entry.boundary, contentBounds(entry.boundary));
    const bounds = boundsCache.get(entry.boundary);
    // Existing ellipsized text is allowed, but never gains more clipping.
    const originalWidth = Math.max(0, ...entry.rects.map(rect => rect.width));
    return rects.every(rect => rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1
      || rect.width <= originalWidth + .1 && entry.element.style.fontSize === `${entry.size}px`);
  }) && [...group.guards].every(element => {
    const rect = layoutBoxes.get(element);
    if (!rect.width || !rect.height) return true;
    if (!layoutCache.has(element)) layoutCache.set(element, element.getBoundingClientRect());
    const current = layoutCache.get(element);
    return current.width <= rect.width + .5 && current.height <= rect.height + .5;
  });

  // Apply and measure in batches, rather than forcing a layout per label.
  const allGroups = [...groups.values()];
  for (const group of allGroups) setSize(group, group.preferred);
  for (let step = 0; step < 8; step++) {
    boundsCache = new Map();
    layoutCache = new Map();
    const failed = allGroups.filter(group => group.preferred > group.minimum && !fits(group));
    if (!failed.length) break;
    for (const group of failed) {
      group.preferred = Math.max(group.minimum, group.preferred - .25);
      setSize(group, group.preferred);
    }
  }
  return restore;
}

export function watchTypography(root) {
  let frame = 0;
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => applyReadableTypography(root));
  };
  window.addEventListener('resize', schedule, {passive: true});
  document.fonts?.addEventListener('loadingdone', schedule);
  // Disclosures open without a full application render.
  root.addEventListener('click', event => {
    if (event.target.closest('summary, [data-toggle-activation-notice], [data-settings-toggle]')) schedule();
  });
  root.addEventListener('toggle', schedule, true);
  root.addEventListener('transitionend', event => {
    if (event.target.matches('.paywall-activation-details')) schedule();
  });
}
