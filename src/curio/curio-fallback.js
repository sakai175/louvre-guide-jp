// Lightweight SVG fallback renderer for Curio when WebGL is unavailable or disabled.
// Strictly preserves the turnaround sheet design:
// - Soft beige integrated head/body marshmallow silhouette, NO brown outline on body/limbs
// - Dark brown headphones with deep red ear pads
// - Closed curved eyes, small smile with soft red interior
// - Dark brown 3D keyhole emblem centered on chest

import {CURIO_COLORS, blendCurioPoses, evaluateCurioPose, normalizeCurioAnimation} from './curio-animations.js';

const POSE_TRANSITION_SEC = 0.22;

let fallbackIdCounter = 0;

function eyeMarkup(side, state) {
  const cx = side === 'left' ? 49 : 71;
  if (state === 'surprised') {
    return `<circle cx="${cx}" cy="51.5" r="3.1" fill="${CURIO_COLORS.faceStroke}"/>`;
  }
  if (state === 'blink') {
    return `<line x1="${cx - 4.4}" y1="52" x2="${cx + 4.4}" y2="52" stroke="${CURIO_COLORS.faceStroke}" stroke-width="2.7" stroke-linecap="round"/>`;
  }
  const lift = state === 'wideHappy' ? 47.4 : 48.2;
  return `<path d="M${cx - 4.8} 52.8 Q${cx} ${lift} ${cx + 4.8} 52.8" fill="none" stroke="${CURIO_COLORS.faceStroke}" stroke-width="2.7" stroke-linecap="round"/>`;
}

function mouthMarkup(state) {
  if (state === 'surprised') {
    return `<ellipse cx="60" cy="60.6" rx="3.4" ry="4.1" fill="${CURIO_COLORS.mouthInner}" stroke="${CURIO_COLORS.faceStroke}" stroke-width="2.1"/>`;
  }
  if (state === 'happy') {
    return `<path d="M53.8 57.6 L66.2 57.6 A6.2 6.8 0 0 1 53.8 57.6 Z" fill="${CURIO_COLORS.mouthInner}" stroke="${CURIO_COLORS.faceStroke}" stroke-width="2.3" stroke-linejoin="round"/>`;
  }
  return `<path d="M54.6 58.0 L65.4 58.0 A5.4 5.9 0 0 1 54.6 58.0 Z" fill="${CURIO_COLORS.mouthInner}" stroke="${CURIO_COLORS.faceStroke}" stroke-width="2.2" stroke-linejoin="round"/>`;
}

export function curioFallbackSvgMarkup({uid = `curio-${++fallbackIdCounter}`, eyeState = 'happy', mouthState = 'smile'} = {}) {
  const gradBody = `${uid}-body`;
  const gradPad = `${uid}-pad`;
  const gradBand = `${uid}-band`;
  const filterSoft = `${uid}-soft`;

  return `<svg class="curio-fallback-svg" viewBox="0 0 120 132" fill="none" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id="${gradBody}" cx="38%" cy="28%" r="72%">
        <stop offset="0%" stop-color="${CURIO_COLORS.bodyHighlight}"/>
        <stop offset="56%" stop-color="${CURIO_COLORS.body}"/>
        <stop offset="100%" stop-color="${CURIO_COLORS.bodyShadow}"/>
      </radialGradient>
      <linearGradient id="${gradBand}" x1="20" y1="14" x2="100" y2="62" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#6b412d"/>
        <stop offset="55%" stop-color="${CURIO_COLORS.headband}"/>
        <stop offset="100%" stop-color="#3a2013"/>
      </linearGradient>
      <radialGradient id="${gradPad}" cx="36%" cy="34%" r="68%">
        <stop offset="0%" stop-color="${CURIO_COLORS.earPadHighlight}"/>
        <stop offset="70%" stop-color="${CURIO_COLORS.earPad}"/>
        <stop offset="100%" stop-color="#761b16"/>
      </radialGradient>
      <filter id="${filterSoft}" x="-14%" y="-10%" width="128%" height="128%">
        <feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#3d2217" flood-opacity="0.13"/>
      </filter>
    </defs>
    <ellipse class="curio-ground-shadow" data-curio-shadow cx="60" cy="121" rx="22" ry="5.2" fill="${CURIO_COLORS.shadow}"/>
    <g data-curio-root transform="translate(60 68)">
      <g data-curio-body-wrap transform="translate(-60 -68)" filter="url(#${filterSoft})">
        <g data-curio-part="legLeft" transform="translate(47 104)">
          <rect x="-7.5" y="-4" width="15" height="19" rx="7.5" fill="url(#${gradBody})"/>
        </g>
        <g data-curio-part="legRight" transform="translate(73 104)">
          <rect x="-7.5" y="-4" width="15" height="19" rx="7.5" fill="url(#${gradBody})"/>
        </g>
        <g data-curio-part="armLeft" transform="translate(36 74)">
          <rect x="-15" y="-5.5" width="21" height="12" rx="6" fill="url(#${gradBody})"/>
        </g>
        <g data-curio-part="armRight" transform="translate(84 74)">
          <rect x="-6" y="-5.5" width="21" height="12" rx="6" fill="url(#${gradBody})"/>
        </g>
        <g data-curio-part="body">
          <path d="M60 22 C41 22 30 35 30 52 C30 62 34 68 36 73 C31 82 30 96 34 103 C38 109 47 111 60 111 C73 111 82 109 86 103 C90 96 89 82 84 73 C86 68 90 62 90 52 C90 35 79 22 60 22 Z" fill="url(#${gradBody})"/>
        </g>
        <g data-curio-part="headband">
          <path d="M27.5 47 C27.5 23 41 12.5 60 12.5 C79 12.5 92.5 23 92.5 47" fill="none" stroke="url(#${gradBand})" stroke-width="7.2" stroke-linecap="round"/>
        </g>
        <g data-curio-part="earCupLeft">
          <rect x="21.5" y="38.5" width="11.5" height="23" rx="5.7" fill="url(#${gradBand})"/>
          <rect x="27" y="40.5" width="7.2" height="19" rx="3.6" fill="url(#${gradPad})"/>
        </g>
        <g data-curio-part="earCupRight">
          <rect x="87" y="38.5" width="11.5" height="23" rx="5.7" fill="url(#${gradBand})"/>
          <rect x="85.8" y="40.5" width="7.2" height="19" rx="3.6" fill="url(#${gradPad})"/>
        </g>
        <g data-curio-front-features>
          <g data-curio-part="keyhole">
            <path d="M60 76.8 A4.8 4.8 0 1 0 60 86.4 A4.8 4.8 0 1 0 60 76.8 Z M57.4 84.5 L55.4 95.8 Q60 97.2 64.6 95.8 L62.6 84.5 Z" fill="${CURIO_COLORS.keyhole}" stroke="${CURIO_COLORS.keyholeDark}" stroke-width="1.2" stroke-linejoin="round"/>
            <circle cx="58.7" cy="80.3" r="1.15" fill="rgba(255,235,212,0.34)"/>
          </g>
          <g data-curio-part="eyeLeft">${eyeMarkup('left', eyeState)}</g>
          <g data-curio-part="eyeRight">${eyeMarkup('right', eyeState)}</g>
          <g data-curio-part="mouth">${mouthMarkup(mouthState)}</g>
        </g>
      </g>
    </g>
    <g data-music-fx-left opacity="0">
      <path d="M16 40 C12.5 43.5 12.5 49.5 16 53" stroke="${CURIO_COLORS.headband}" stroke-width="2.1" stroke-linecap="round"/>
      <path d="M11.5 36.5 C6.5 41.8 6.5 51.2 11.5 56.5" stroke="${CURIO_COLORS.earPad}" stroke-width="1.8" stroke-linecap="round" opacity="0.85"/>
      <path d="M18.5 29 V19.5 L24.5 18 V26.5" stroke="${CURIO_COLORS.headband}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="16.8" cy="29.5" r="2.2" fill="${CURIO_COLORS.earPad}"/>
    </g>
    <g data-music-fx-right opacity="0">
      <path d="M104 40 C107.5 43.5 107.5 49.5 104 53" stroke="${CURIO_COLORS.headband}" stroke-width="2.1" stroke-linecap="round"/>
      <path d="M108.5 36.5 C113.5 41.8 113.5 51.2 108.5 56.5" stroke="${CURIO_COLORS.earPad}" stroke-width="1.8" stroke-linecap="round" opacity="0.85"/>
      <path d="M98.5 28.5 V19.2 L105.5 17.8 V26.2" stroke="${CURIO_COLORS.headband}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="96.8" cy="29" r="2.2" fill="${CURIO_COLORS.headband}"/>
      <circle cx="103.8" cy="26.8" r="2.1" fill="${CURIO_COLORS.earPad}"/>
    </g>
  </svg>`;
}

export function createCurioFallback(container, {pose = 'groundedIdle', facing = 'front', reducedMotion = false, fromPose = null} = {}) {
  let currentPose = normalizeCurioAnimation(pose);
  let currentFacing = facing;
  let rafId = null;
  let destroyed = false;
  let startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let transitionFrom = fromPose || null;
  let transitionStart = transitionFrom ? startTime : 0;
  let lastEvaluatedPose = null;
  let lastEyeState = 'happy';
  let lastMouthState = 'smile';

  container.innerHTML = curioFallbackSvgMarkup();
  const svgEl = container.querySelector('.curio-fallback-svg');
  const rootEl = container.querySelector('[data-curio-root]');
  const shadowEl = container.querySelector('[data-curio-shadow]');
  const frontFeaturesEl = container.querySelector('[data-curio-front-features]');
  const armLeftEl = container.querySelector('[data-curio-part="armLeft"]');
  const armRightEl = container.querySelector('[data-curio-part="armRight"]');
  const legLeftEl = container.querySelector('[data-curio-part="legLeft"]');
  const legRightEl = container.querySelector('[data-curio-part="legRight"]');
  const headbandEl = container.querySelector('[data-curio-part="headband"]');
  const eyeLeftEl = container.querySelector('[data-curio-part="eyeLeft"]');
  const eyeRightEl = container.querySelector('[data-curio-part="eyeRight"]');
  const mouthEl = container.querySelector('[data-curio-part="mouth"]');
  const musicLeftEl = container.querySelector('[data-music-fx-left]');
  const musicRightEl = container.querySelector('[data-music-fx-right]');

  function apply(elapsedSec) {
    const rawPose = evaluateCurioPose(currentPose, elapsedSec, {reducedMotion, facing: currentFacing});
    let p = rawPose;
    if (transitionFrom && !reducedMotion) {
      const nowMs = startTime + elapsedSec * 1000;
      const prog = (nowMs - transitionStart) / (POSE_TRANSITION_SEC * 1000);
      if (prog < 1) {
        p = blendCurioPoses(transitionFrom, rawPose, prog);
      } else {
        transitionFrom = null;
      }
    }
    lastEvaluatedPose = p;
    const tx = 60 + p.rootX * 26;
    // Anchor scaling & gentle lean at the ground line (y = 119) so soles stay grounded
    const ty = 119 - p.rootY * 22;
    const degZ = (p.rootRotZ * 180) / Math.PI;
    const yawCos = Math.cos(p.rootRotY || 0);
    const yawSin = Math.sin(p.rootRotY || 0);
    const sx = p.breathX * (0.86 + 0.14 * Math.abs(yawCos));
    const sy = p.breathY * (1 - Math.abs(p.rootRotX) * 0.10);
    if (svgEl) {
      svgEl.style.opacity = String(p.opacity ?? 1);
    }
    if (rootEl) {
      rootEl.setAttribute('transform', `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) rotate(${degZ.toFixed(2)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(0 -51)`);
    }
    // Never show face or chest keyhole when Curio is turned away (back side)
    if (frontFeaturesEl) {
      const facingFront = yawCos >= 0.08;
      frontFeaturesEl.setAttribute('visibility', facingFront ? 'visible' : 'hidden');
      if (facingFront) {
        const shiftX = Math.max(-11, Math.min(11, yawSin * 13));
        frontFeaturesEl.setAttribute('transform', `translate(${shiftX.toFixed(2)} 0)`);
      }
    }
    if (musicLeftEl) {
      musicLeftEl.setAttribute('opacity', (p.musicFxLeft || 0).toFixed(3));
      musicLeftEl.setAttribute('transform', `translate(0 ${(-(p.musicFxLiftL || 0) * 6).toFixed(2)})`);
    }
    if (musicRightEl) {
      musicRightEl.setAttribute('opacity', (p.musicFxRight || 0).toFixed(3));
      musicRightEl.setAttribute('transform', `translate(0 ${(-(p.musicFxLiftR || 0) * 6).toFixed(2)})`);
    }
    if (shadowEl) {
      shadowEl.setAttribute('cx', tx.toFixed(2));
      const liftAvg = ((p.legLeftLift || 0) + (p.legRightLift || 0)) * 0.5;
      const shScale = Math.max(0.84, 1 - liftAvg * 1.4);
      shadowEl.setAttribute('rx', (22 * shScale).toFixed(2));
      shadowEl.setAttribute('ry', (5.2 * shScale).toFixed(2));
    }
    if (armLeftEl) {
      const deg = ((-p.armLeftRotZ + 0.32) * 56) + (p.armLeftRotX * 28);
      armLeftEl.setAttribute('transform', `translate(36 74) rotate(${deg.toFixed(2)})`);
    }
    if (armRightEl) {
      const deg = ((-p.armRightRotZ - 0.32) * 56) - (p.armRightRotX * 28);
      armRightEl.setAttribute('transform', `translate(84 74) rotate(${deg.toFixed(2)})`);
    }
    if (legLeftEl) {
      const dy = -(p.legLeftLift || 0) * 52;
      const dx = (p.legLeftStride || 0) * 18;
      legLeftEl.setAttribute('transform', `translate(${(47 + dx).toFixed(2)} ${(104 + dy).toFixed(2)})`);
    }
    if (legRightEl) {
      const dy = -(p.legRightLift || 0) * 52;
      const dx = (p.legRightStride || 0) * 18;
      legRightEl.setAttribute('transform', `translate(${(73 + dx).toFixed(2)} ${(104 + dy).toFixed(2)})`);
    }
    if (headbandEl) {
      headbandEl.setAttribute('transform', `translate(0 ${(-p.headbandLift * 16).toFixed(2)})`);
    }
    if (p.eyeState !== lastEyeState) {
      lastEyeState = p.eyeState;
      if (eyeLeftEl) eyeLeftEl.innerHTML = eyeMarkup('left', p.eyeState);
      if (eyeRightEl) eyeRightEl.innerHTML = eyeMarkup('right', p.eyeState);
    }
    if (p.mouthState !== lastMouthState) {
      lastMouthState = p.mouthState;
      if (mouthEl) mouthEl.innerHTML = mouthMarkup(p.mouthState);
    }
  }

  function tick(now) {
    if (destroyed) return;
    if (!container.isConnected) {
      destroy();
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      rafId = requestAnimationFrame(tick);
      return;
    }
    apply((now - startTime) / 1000);
    rafId = requestAnimationFrame(tick);
  }

  apply(0);
  if (!reducedMotion && typeof requestAnimationFrame === 'function') {
    rafId = requestAnimationFrame(tick);
  }

  function destroy() {
    destroyed = true;
    if (rafId != null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  return {
    mode: 'fallback',
    setPose(nextPose) {
      const normalized = normalizeCurioAnimation(nextPose);
      if (lastEvaluatedPose && !reducedMotion) {
        transitionFrom = lastEvaluatedPose;
        transitionStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
      }
      currentPose = normalized;
      startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
      apply(0);
    },
    setFacing(nextFacing) {
      currentFacing = nextFacing || 'front';
      apply(0);
    },
    getLastPose() {
      return lastEvaluatedPose;
    },
    destroy
  };
}
