// Shared Curio controller: mounts WebGL 3D Curio (with automatic SVG fallback),
// enforces at most 1 active Curio per view/root, and cleans up safely on unmount.

import {esc} from '../app/ui-helpers.js';
import {normalizeCurioAnimation} from './curio-animations.js';
import {createCurioFallback} from './curio-fallback.js';
import {createCurioWebGL, isWebGLSupported} from './curio-webgl.js';

const activeControllers = new WeakMap();
const activeContainers = new Set();
const lastPoseByVariant = new Map();

export function resetCurioTransitionMemory(variant = null) {
  if (variant) {
    lastPoseByVariant.delete(variant);
  } else {
    lastPoseByVariant.clear();
  }
}

export function isReducedMotionPreferred() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Render a semantic, non-intrusive Curio host slot into view markup.
 * `mountCurioInstances()` later upgrades it to a live 3D WebGL (or fallback) character.
 */
export function curioSlotMarkup({
  pose = 'groundedIdle',
  facing = 'front',
  size = 'md',
  variant = 'inline',
  className = '',
  modelUrl = ''
} = {}) {
  const safePose = normalizeCurioAnimation(pose);
  const safeFacing = facing === 'quarter-left' || facing === 'quarter-right' ? facing : 'front';
  const safeSize = size === 'sm' || size === 'lg' ? size : 'md';
  const extra = className ? ` ${esc(className)}` : '';
  const modelAttr = modelUrl ? ` data-curio-model="${esc(modelUrl)}"` : '';
  return `<div class="curio-stage curio-size-${safeSize} curio-variant-${esc(variant)}${extra}" data-curio-slot data-curio-variant="${esc(variant)}" data-curio-pose="${esc(safePose)}" data-curio-facing="${esc(safeFacing)}"${modelAttr} aria-hidden="true"></div>`;
}

export function mountCurio(container, {
  pose = 'groundedIdle',
  facing = 'front',
  modelUrl = null,
  variant = 'inline',
  forceFallback = false
} = {}) {
  if (!container) return null;
  destroyCurio(container);

  const reducedMotion = isReducedMotionPreferred();
  const safePose = normalizeCurioAnimation(pose);
  const fromPose = variant ? (lastPoseByVariant.get(variant) || null) : null;
  let instance = null;

  const mountFallback = () => {
    try {
      instance = createCurioFallback(container, {pose: safePose, facing, reducedMotion, fromPose});
      container.dataset.curioMode = 'fallback';
    } catch {
      container.replaceChildren();
      container.dataset.curioMode = 'none';
      instance = null;
    }
  };

  if (!forceFallback && isWebGLSupported()) {
    try {
      instance = createCurioWebGL(container, {
        pose: safePose,
        facing,
        reducedMotion,
        modelUrl,
        fromPose,
        onContextLost: () => {
          if (container.isConnected) mountFallback();
        }
      });
      if (instance) {
        container.dataset.curioMode = 'webgl';
      } else {
        mountFallback();
      }
    } catch {
      mountFallback();
    }
  } else {
    mountFallback();
  }

  if (instance) {
    activeControllers.set(container, instance);
    activeContainers.add(container);
    container.classList.add('is-curio-ready');
  }

  return instance;
}

export function destroyCurio(container) {
  if (!container) return;
  const existing = activeControllers.get(container);
  if (existing) {
    const variant = container.dataset?.curioVariant;
    const snap = typeof existing.getLastPose === 'function' ? existing.getLastPose() : null;
    if (variant && snap) lastPoseByVariant.set(variant, snap);
    try { existing.destroy(); } catch { /* ignore */ }
    activeControllers.delete(container);
  }
  activeContainers.delete(container);
}

export function cleanupDisconnectedCurios() {
  for (const el of [...activeContainers]) {
    if (!el.isConnected) {
      destroyCurio(el);
    }
  }
}

/**
 * Mount Curio inside `root`, strictly enforcing at most 1 active Curio per root.
 */
export function mountCurioInstances(root = typeof document !== 'undefined' ? document : null, {maxPerRoot = 1} = {}) {
  cleanupDisconnectedCurios();
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  const slots = [...root.querySelectorAll('[data-curio-slot]')];
  const mounted = [];
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (i >= maxPerRoot) {
      destroyCurio(slot);
      slot.replaceChildren();
      slot.hidden = true;
      continue;
    }
    slot.hidden = false;
    const pose = slot.dataset.curioPose || 'groundedIdle';
    const facing = slot.dataset.curioFacing || 'front';
    const modelUrl = slot.dataset.curioModel || null;
    const variant = slot.dataset.curioVariant || 'inline';
    const ctrl = mountCurio(slot, {pose, facing, modelUrl, variant});
    if (ctrl) mounted.push(ctrl);
  }
  return mounted;
}

export function destroyCurioInstances(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  root.querySelectorAll('[data-curio-slot]').forEach(slot => destroyCurio(slot));
}
