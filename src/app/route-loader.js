import {esc} from './ui-helpers.js';
import {curioSlotMarkup, destroyCurioInstances, mountCurioInstances} from '../curio/curio-controller.js';

let routeLoaderToken = 0;

export function routeLoaderMarkup({title, previewImages = []}) {
  const frames = Array.from({length: 3}, (_, index) => {
    const src = previewImages[index];
    return `<span class="route-loader-art route-loader-art-${index + 1}">${src ? `<img src="${esc(src)}" alt="" loading="eager">` : '<span class="route-loader-art-fallback"></span>'}</span>`;
  }).join('');
  return `<div class="route-loader-card">
    <div class="route-loader-curio">
      ${curioSlotMarkup({pose: 'walk', facing: 'front', size: 'md', variant: 'loader'})}
    </div>
    <div class="route-loader-gallery" aria-hidden="true">
      <div class="route-loader-arts">${frames}</div>
      <svg class="route-loader-path" viewBox="0 0 320 38" aria-hidden="true">
        <path d="M18 16 C68 16 62 32 142 25 S236 10 302 21" fill="none" />
        <circle cx="18" cy="16" r="4" /><circle cx="142" cy="25" r="4" /><circle cx="302" cy="21" r="4" />
      </svg>
    </div>
    <h2 class="route-loader-title">${esc(title)}</h2>
  </div>`;
}

export async function runWithRouteLoader({title, durationMs = 2200, previewImages = []}, applyFn) {
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduced) {
    applyFn();
    return;
  }
  const token = ++routeLoaderToken;
  const prevOverlay = document.querySelector('.route-loader-overlay');
  if (prevOverlay) {
    destroyCurioInstances(prevOverlay);
    prevOverlay.remove();
  }
  const overlay = document.createElement('div');
  overlay.className = 'route-loader-overlay';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');
  overlay.innerHTML = routeLoaderMarkup({title, previewImages});
  document.body.appendChild(overlay);
  const mounted = mountCurioInstances(overlay, {maxPerRoot: 1});
  const curio = mounted[0] || null;

  requestAnimationFrame(() => overlay.classList.add('is-visible'));
  await new Promise(resolve => setTimeout(resolve, durationMs));
  if (token !== routeLoaderToken) {
    destroyCurioInstances(overlay);
    overlay.remove();
    return;
  }

  curio?.setPose('walkOut');
  applyFn();
  overlay.classList.add('is-leaving');
  await new Promise(resolve => setTimeout(resolve, 380));
  destroyCurioInstances(overlay);
  overlay.remove();
}
