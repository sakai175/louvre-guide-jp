// Curio character design constants and grounded procedural animation evaluator.
// Design reference: app/character_turnaround_sheet.png
// - Soft beige marshmallow/cushion integrated head+body silhouette (no neck, no brown body outline)
// - Closed curved eyes, small smile with soft red interior
// - Dark brown headphone band & outer ear cups, deep red ear pads
// - Dark brown shallow 3D keyhole emblem centered on chest
// - Short rounded beige arms and legs, grounded on the floor plane by default

export const CURIO_COLORS = Object.freeze({
  body: '#eecea8',
  bodyShadow: '#e4be93',
  bodyHighlight: '#f7dec1',
  headband: '#533120',
  earCupOuter: '#573322',
  earPad: '#9c2720',
  earPadHighlight: '#b53830',
  faceStroke: '#3d2217',
  mouthInner: '#d8726a',
  keyhole: '#5a3623',
  keyholeDark: '#3f2416',
  shadow: 'rgba(61, 34, 23, 0.16)'
});

export const CURIO_PARTS = Object.freeze([
  'body',
  'armLeft',
  'armRight',
  'legLeft',
  'legRight',
  'earCupLeft',
  'earCupRight',
  'headband',
  'eyeLeft',
  'eyeRight',
  'mouth',
  'keyhole'
]);

export const CURIO_ONBOARDING_NEW_ANIMATIONS = Object.freeze([
  'listenToMusic',
  'rhythmDance',
  'slowTurn'
]);

export const CURIO_ONBOARDING_POOL = Object.freeze([
  'listenToMusic',
  'rhythmDance',
  'slowTurn',
  'groundedIdle',
  'stepAndLook',
  'listenGrounded',
  'wave'
]);

export const CURIO_GROUNDED_ANIMATIONS = Object.freeze([
  'groundedIdle',
  'walk',
  'runRight',
  'walkIn',
  'walkOut',
  'stepAndLook',
  'turnAround',
  'listenGrounded',
  'celebrateGrounded',
  ...CURIO_ONBOARDING_NEW_ANIMATIONS
]);

export const CURIO_ANIMATIONS = Object.freeze([
  ...CURIO_GROUNDED_ANIMATIONS,
  'idleFloat',
  'gentleSway',
  'wave',
  'guide',
  'tilt',
  'listen',
  'bow',
  'jump',
  'blink',
  'happy',
  'surprised'
]);

const VALID_ANIMATIONS = new Set(CURIO_ANIMATIONS);

export function normalizeCurioAnimation(name) {
  return VALID_ANIMATIONS.has(name) ? name : 'groundedIdle';
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function defaultPose() {
  return {
    // Ground-anchored root transform (rootY = 0 means soles touch ground plane)
    rootX: 0,
    rootY: 0,
    rootZ: 0,
    rootRotX: 0,
    rootRotY: 0,
    rootRotZ: 0,
    // Subtle breathing / weight-shift squash anchored at feet
    breathY: 1,
    breathX: 1,
    // Articulated limbs (legs include explicit ground lift >= 0 and stride Z)
    armLeftRotZ: 0.32,
    armLeftRotX: 0,
    armRightRotZ: -0.32,
    armRightRotX: 0,
    legLeftRotX: 0,
    legLeftLift: 0,
    legLeftStride: 0,
    legRightRotX: 0,
    legRightLift: 0,
    legRightStride: 0,
    headbandLift: 0,
    earPulse: 0,
    keyholeGlow: 0,
    musicFxLeft: 0,
    musicFxRight: 0,
    musicFxLiftL: 0,
    musicFxLiftR: 0,
    opacity: 1,
    eyeState: 'happy', // 'happy' | 'blink' | 'surprised' | 'wideHappy'
    mouthState: 'smile' // 'smile' | 'happy' | 'surprised'
  };
}

function lerp(a, b, k) {
  return a + (b - a) * k;
}

/**
 * Smoothly blend two Curio poses over 150-300ms so step transitions never snap abruptly.
 */
export function blendCurioPoses(fromPose, toPose, progress) {
  const k = smoothstep(0, 1, progress);
  if (!fromPose || k >= 1) return toPose;
  if (k <= 0) return fromPose;
  return {
    rootX: lerp(fromPose.rootX, toPose.rootX, k),
    rootY: lerp(fromPose.rootY, toPose.rootY, k),
    rootZ: lerp(fromPose.rootZ, toPose.rootZ, k),
    rootRotX: lerp(fromPose.rootRotX, toPose.rootRotX, k),
    rootRotY: lerp(fromPose.rootRotY, toPose.rootRotY, k),
    rootRotZ: lerp(fromPose.rootRotZ, toPose.rootRotZ, k),
    breathY: lerp(fromPose.breathY, toPose.breathY, k),
    breathX: lerp(fromPose.breathX, toPose.breathX, k),
    armLeftRotZ: lerp(fromPose.armLeftRotZ, toPose.armLeftRotZ, k),
    armLeftRotX: lerp(fromPose.armLeftRotX, toPose.armLeftRotX, k),
    armRightRotZ: lerp(fromPose.armRightRotZ, toPose.armRightRotZ, k),
    armRightRotX: lerp(fromPose.armRightRotX, toPose.armRightRotX, k),
    legLeftRotX: lerp(fromPose.legLeftRotX, toPose.legLeftRotX, k),
    legLeftLift: lerp(fromPose.legLeftLift, toPose.legLeftLift, k),
    legLeftStride: lerp(fromPose.legLeftStride, toPose.legLeftStride, k),
    legRightRotX: lerp(fromPose.legRightRotX, toPose.legRightRotX, k),
    legRightLift: lerp(fromPose.legRightLift, toPose.legRightLift, k),
    legRightStride: lerp(fromPose.legRightStride, toPose.legRightStride, k),
    headbandLift: lerp(fromPose.headbandLift, toPose.headbandLift, k),
    earPulse: lerp(fromPose.earPulse, toPose.earPulse, k),
    keyholeGlow: lerp(fromPose.keyholeGlow, toPose.keyholeGlow, k),
    musicFxLeft: lerp(fromPose.musicFxLeft || 0, toPose.musicFxLeft || 0, k),
    musicFxRight: lerp(fromPose.musicFxRight || 0, toPose.musicFxRight || 0, k),
    musicFxLiftL: lerp(fromPose.musicFxLiftL || 0, toPose.musicFxLiftL || 0, k),
    musicFxLiftR: lerp(fromPose.musicFxLiftR || 0, toPose.musicFxLiftR || 0, k),
    opacity: lerp(fromPose.opacity ?? 1, toPose.opacity ?? 1, k),
    eyeState: k < 0.5 ? fromPose.eyeState : toPose.eyeState,
    mouthState: k < 0.5 ? fromPose.mouthState : toPose.mouthState
  };
}

/**
 * Helper for a realistic grounded 2-beat walk cycle where one foot stays planted
 * while the opposite foot lifts, swings forward, and lands with gentle weight shift.
 */
function applyWalkCycle(pose, phaseRad, amplitude = 1, {strideScale = 0.085, liftScale = 0.075, armScale = 0.30, swayScale = 0.055} = {}) {
  const s = Math.sin(phaseRad);
  const c = Math.cos(phaseRad);

  // Left foot lifts when s > 0, planted (= 0) when s <= 0
  const leftSwing = Math.max(0, s);
  const rightSwing = Math.max(0, -s);

  pose.legLeftLift = Math.pow(leftSwing, 0.85) * liftScale * amplitude;
  pose.legRightLift = Math.pow(rightSwing, 0.85) * liftScale * amplitude;

  // Forward/backward foot arc synchronized with lift so planted foot does not skate
  pose.legLeftStride = -c * strideScale * amplitude;
  pose.legRightStride = c * strideScale * amplitude;
  pose.legLeftRotX = -c * 0.38 * amplitude;
  pose.legRightRotX = c * 0.38 * amplitude;

  // Subtle weight shift onto planted foot + tiny double-frequency step settle
  const contactDip = Math.abs(s) * 0.014 * amplitude;
  pose.rootY = -contactDip; // Slight downward weight settle on landing, never floating
  pose.rootRotZ = -s * swayScale * amplitude;
  pose.breathY = 1 - contactDip * 1.6;
  pose.breathX = 1 + contactDip * 0.8;

  // Opposite arm swing
  pose.armLeftRotX = c * armScale * amplitude;
  pose.armRightRotX = -c * armScale * amplitude;
  pose.armLeftRotZ = 0.32 + Math.abs(s) * 0.06 * amplitude;
  pose.armRightRotZ = -0.32 - Math.abs(s) * 0.06 * amplitude;
}

/**
 * Evaluate independent grounded part transforms for Curio at time `t` (seconds).
 * Keeps soles grounded by default and preserves silhouette, headphones, face, and keyhole alignment.
 */
export function evaluateCurioPose(animationName, t = 0, {reducedMotion = false, facing = 'front'} = {}) {
  const anim = normalizeCurioAnimation(animationName);
  const pose = defaultPose();
  const baseYaw = facing === 'quarter-left' ? -0.22 : facing === 'quarter-right' ? 0.22 : 0;
  pose.rootRotY = baseYaw;

  if (reducedMotion) {
    if (anim === 'walk' || anim === 'walkIn' || anim === 'groundedIdle') {
      pose.rootRotY = baseYaw;
    } else if (anim === 'walkOut') {
      pose.rootRotY = baseYaw + 0.38;
      pose.opacity = 0.85;
    } else if (anim === 'stepAndLook' || anim === 'tilt') {
      pose.rootRotZ = 0.09;
      pose.rootRotY = baseYaw + 0.1;
    } else if (anim === 'turnAround') {
      pose.rootRotY = baseYaw + 0.18;
    } else if (anim === 'listenGrounded' || anim === 'listen' || anim === 'listenToMusic') {
      pose.rootRotZ = -0.08;
      pose.armLeftRotZ = 0.62;
      pose.keyholeGlow = 0.2;
      if (anim === 'listenToMusic') {
        pose.musicFxLeft = 0.55;
        pose.musicFxRight = 0.55;
      }
    } else if (anim === 'rhythmDance') {
      pose.rootRotZ = 0.05;
      pose.armLeftRotZ = 0.52;
      pose.armRightRotZ = -0.52;
      pose.eyeState = 'wideHappy';
    } else if (anim === 'slowTurn') {
      pose.rootRotY = baseYaw + 0.18;
    } else if (anim === 'celebrateGrounded' || anim === 'happy' || anim === 'jump') {
      pose.armRightRotZ = -0.92;
      pose.eyeState = 'wideHappy';
      pose.mouthState = 'happy';
    } else if (anim === 'wave') {
      pose.armRightRotZ = -1.04;
      pose.eyeState = 'wideHappy';
    } else if (anim === 'guide') {
      pose.armRightRotZ = -0.88;
      pose.armRightRotX = -0.2;
    } else if (anim === 'bow') {
      pose.rootRotX = 0.16;
    } else if (anim === 'surprised') {
      pose.eyeState = 'surprised';
      pose.mouthState = 'surprised';
    } else if (anim === 'blink') {
      pose.eyeState = 'blink';
    }
    return pose;
  }

  const time = Number.isFinite(t) ? Math.max(0, t) : 0;
  // Natural periodic blink (~4.4s cycle)
  const blinkPhase = time % 4.4;
  const autoBlink = blinkPhase > 4.18 && blinkPhase < 4.32;

  switch (anim) {
    case 'groundedIdle': {
      // Both feet firmly planted; only gentle breathing expansion in torso
      const breath = Math.sin(time * 2.1);
      pose.breathY = 1 + breath * 0.016;
      pose.breathX = 1 - breath * 0.008;
      pose.rootRotZ = Math.sin(time * 1.05) * 0.018;
      pose.armLeftRotZ = 0.32 + breath * 0.03;
      pose.armRightRotZ = -0.32 - breath * 0.03;
      if (autoBlink) pose.eyeState = 'blink';
      break;
    }

    case 'walk': {
      // Short grounded patrol loop: walks right, smoothly turns, walks left, turns back
      const cycleSec = 5.6;
      const u = (time % cycleSec) / cycleSec;
      const walkFreq = Math.PI * 2 * 1.75; // ~1.75 steps/sec
      if (u < 0.38) {
        const p = u / 0.38;
        const ease = smoothstep(0, 0.14, p) * (1 - smoothstep(0.86, 1, p));
        pose.rootX = -0.24 + smoothstep(0, 1, p) * 0.48;
        pose.rootRotY = 0.48;
        applyWalkCycle(pose, time * walkFreq, 0.35 + 0.65 * ease);
      } else if (u < 0.50) {
        const p = (u - 0.38) / 0.12;
        pose.rootX = 0.24;
        pose.rootRotY = 0.48 - smoothstep(0, 1, p) * 0.96;
        applyWalkCycle(pose, time * walkFreq * 0.85, 0.45 * Math.sin(p * Math.PI), {strideScale: 0.03, liftScale: 0.055});
      } else if (u < 0.88) {
        const p = (u - 0.50) / 0.38;
        const ease = smoothstep(0, 0.14, p) * (1 - smoothstep(0.86, 1, p));
        pose.rootX = 0.24 - smoothstep(0, 1, p) * 0.48;
        pose.rootRotY = -0.48;
        applyWalkCycle(pose, time * walkFreq, 0.35 + 0.65 * ease);
      } else {
        const p = (u - 0.88) / 0.12;
        pose.rootX = -0.24;
        pose.rootRotY = -0.48 + smoothstep(0, 1, p) * 0.96;
        applyWalkCycle(pose, time * walkFreq * 0.85, 0.45 * Math.sin(p * Math.PI), {strideScale: 0.03, liftScale: 0.055});
      }
      if (autoBlink) pose.eyeState = 'blink';
      break;
    }

    case 'runRight': {
      // Brisk grounded trot facing right (slightly turned toward viewer so face & keyhole remain visible)
      pose.rootRotY = 0.86;
      pose.rootRotX = 0.08;
      applyWalkCycle(pose, time * 13.6, 1.0, {strideScale: 0.095, liftScale: 0.082, armScale: 0.36, swayScale: 0.045});
      pose.eyeState = autoBlink ? 'blink' : 'wideHappy';
      pose.mouthState = 'happy';
      break;
    }

    case 'walkIn': {
      // Walks in from left edge (0..1.45s), turns to face user (1.45..1.85s), settles grounded
      const enterDur = 1.45;
      const turnDur = 0.45;
      if (time < enterDur) {
        const p = time / enterDur;
        const move = smoothstep(0, 1, p);
        const amp = 1 - smoothstep(0.75, 1, p);
        pose.rootX = -0.82 * (1 - move);
        pose.rootRotY = 0.58 * (1 - smoothstep(0.78, 1, p)) + baseYaw * smoothstep(0.78, 1, p);
        pose.opacity = smoothstep(0, 0.22, p);
        applyWalkCycle(pose, time * 10.2, Math.max(0.25, amp));
      } else if (time < enterDur + turnDur) {
        const p = (time - enterDur) / turnDur;
        // Final weight settle with both soles planted
        const settle = Math.sin(p * Math.PI);
        pose.rootRotY = baseYaw;
        pose.breathY = 1 - settle * 0.028;
        pose.breathX = 1 + settle * 0.016;
        pose.rootRotZ = -settle * 0.025;
      } else {
        const idleT = time - (enterDur + turnDur);
        const breath = Math.sin(idleT * 2.1);
        pose.breathY = 1 + breath * 0.016;
        pose.breathX = 1 - breath * 0.008;
        pose.rootRotZ = Math.sin(idleT * 1.05) * 0.018;
      }
      if (autoBlink) pose.eyeState = 'blink';
      break;
    }

    case 'walkOut': {
      // Turns smoothly in place (0..0.38s) with a tiny step, then walks off to the right
      const turnDur = 0.38;
      const walkDur = 0.95;
      if (time < turnDur) {
        const p = time / turnDur;
        pose.rootRotY = baseYaw + smoothstep(0, 1, p) * (0.68 - baseYaw);
        applyWalkCycle(pose, p * Math.PI * 2, 0.55 * Math.sin(p * Math.PI), {strideScale: 0.03, liftScale: 0.055});
      } else {
        const p = clamp01((time - turnDur) / walkDur);
        pose.rootRotY = 0.68;
        pose.rootX = smoothstep(0, 1, p) * 0.92;
        pose.opacity = 1 - smoothstep(0.68, 1, p);
        applyWalkCycle(pose, (time - turnDur) * 10.6, 1);
      }
      break;
    }

    case 'stepAndLook': {
      // Takes 2 gentle grounded steps (0..1.15s), stops firmly, then tilts body toward user
      const stepDur = 1.15;
      if (time < stepDur) {
        const p = time / stepDur;
        const amp = Math.sin(p * Math.PI);
        pose.rootX = -0.14 * (1 - smoothstep(0, 1, p));
        pose.rootRotY = baseYaw + (1 - smoothstep(0, 1, p)) * 0.28;
        applyWalkCycle(pose, p * Math.PI * 2, Math.max(0.2, amp), {strideScale: 0.06, liftScale: 0.065});
      } else {
        const lookT = time - stepDur;
        const lean = smoothstep(0, 0.45, lookT);
        const breath = Math.sin(lookT * 2.0);
        pose.rootRotY = baseYaw + lean * 0.08;
        pose.rootRotZ = lean * (0.11 + Math.sin(lookT * 1.4) * 0.025);
        pose.breathY = 1 + breath * 0.015;
        pose.breathX = 1 - breath * 0.008;
        pose.armRightRotZ = -0.32 - lean * 0.14;
      }
      if (autoBlink) pose.eyeState = 'blink';
      break;
    }

    case 'turnAround': {
      // Small grounded steps in place while turning from side-back to face user
      const turnDur = 1.15;
      if (time < turnDur) {
        const p = time / turnDur;
        const rot = smoothstep(0, 1, p);
        // Starts facing slightly away (~135deg) and turns smoothly to front
        pose.rootRotY = (1 - rot) * 2.25 + rot * baseYaw;
        applyWalkCycle(pose, p * Math.PI * 3, 0.72 * Math.sin(p * Math.PI), {strideScale: 0.032, liftScale: 0.062, armScale: 0.18});
      } else {
        const lookT = time - turnDur;
        const lean = smoothstep(0, 0.4, lookT);
        pose.rootRotY = baseYaw;
        pose.rootRotZ = lean * (0.1 + Math.sin(lookT * 1.5) * 0.022);
        pose.breathY = 1 + Math.sin(lookT * 2.0) * 0.015;
      }
      if (autoBlink) pose.eyeState = 'blink';
      break;
    }

    case 'listenToMusic': {
      // Grounded stance: feet planted, gentle sway + attentive tilt toward one headphone cup
      const sway = Math.sin(time * 2.0);
      const beat = Math.sin(time * 4.0);
      pose.rootRotZ = -0.095 + sway * 0.055;
      pose.rootRotY = baseYaw - 0.10 + sway * 0.07;
      pose.breathY = 1 + Math.abs(beat) * 0.015;
      pose.breathX = 1 - Math.abs(beat) * 0.008;
      // Left hand subtly raised toward ear cup as if enjoying the audio guide
      pose.armLeftRotZ = 0.78 + beat * 0.07;
      pose.armLeftRotX = -0.16;
      pose.armRightRotZ = -0.34 - beat * 0.04;
      pose.earPulse = 0.5 + 0.5 * Math.sin(time * 5.2);
      pose.keyholeGlow = 0.24 + 0.16 * Math.sin(time * 2.0);
      // Staggered soft fade-in/fade-out acoustic notes around left and right ear cups
      const leftCycle = (time * 0.48) % 1;
      const rightCycle = ((time * 0.48) + 0.5) % 1;
      pose.musicFxLeft = Math.sin(clamp01(leftCycle / 0.78) * Math.PI) * (leftCycle < 0.78 ? 1 : 0);
      pose.musicFxRight = Math.sin(clamp01(rightCycle / 0.78) * Math.PI) * (rightCycle < 0.78 ? 1 : 0);
      pose.musicFxLiftL = clamp01(leftCycle / 0.78);
      pose.musicFxLiftR = clamp01(rightCycle / 0.78);
      pose.eyeState = autoBlink ? 'blink' : 'wideHappy';
      pose.mouthState = 'smile';
      break;
    }

    case 'rhythmDance': {
      // Grounded 3.0s rhythmic side-to-side dance; settles gently after 1.5 loops so it never distracts
      const loopDur = 3.0;
      const phase = ((time % loopDur) / loopDur) * Math.PI * 2;
      const calm = time > 4.5 ? Math.max(0.35, 1 - (time - 4.5) * 0.25) : 1.0;
      const sway = Math.sin(phase);
      const doubleBeat = Math.sin(phase * 2);
      // Small grounded weight shift + alternating light foot taps (at least one sole always planted)
      applyWalkCycle(pose, phase * 2, 0.52 * calm, {strideScale: 0.022, liftScale: 0.048, armScale: 0.14, swayScale: 0.05});
      pose.rootX = sway * 0.045 * calm;
      pose.rootRotZ = sway * 0.095 * calm;
      pose.rootRotY = baseYaw + sway * 0.11 * calm;
      pose.armLeftRotZ = 0.56 + doubleBeat * 0.26 * calm;
      pose.armRightRotZ = -0.56 + doubleBeat * 0.26 * calm;
      pose.armLeftRotX = -0.14 + sway * 0.16 * calm;
      pose.armRightRotX = -0.14 - sway * 0.16 * calm;
      pose.eyeState = autoBlink ? 'blink' : 'wideHappy';
      pose.mouthState = 'happy';
      break;
    }

    case 'slowTurn': {
      // Grounded slow constant-speed 360deg turn in place (~4.4s), then settles facing target
      const turnDur = 4.4;
      const dir = facing === 'quarter-left' ? -1 : 1;
      if (time < turnDur) {
        const u = time / turnDur;
        // Soft 8% ease-in/out only at start & end; steady angular speed in the middle
        const angle = dir * Math.PI * 2 * (u < 0.08
          ? (u * u) / (2 * 0.08) * (1 / 0.92)
          : u > 0.92
            ? 1 - ((1 - u) * (1 - u)) / (2 * 0.08) * (1 / 0.92)
            : (u - 0.04) / 0.92);
        pose.rootRotY = baseYaw + angle;
        const stepAmp = smoothstep(0, 0.1, u) * (1 - smoothstep(0.9, 1, u));
        applyWalkCycle(pose, time * 5.2, 0.34 * stepAmp, {strideScale: 0.018, liftScale: 0.032, armScale: 0.10, swayScale: 0.022});
      } else {
        const restT = time - turnDur;
        const breath = Math.sin(restT * 2.0);
        pose.rootRotY = baseYaw;
        pose.breathY = 1 + breath * 0.015;
        pose.breathX = 1 - breath * 0.008;
      }
      if (autoBlink) pose.eyeState = 'blink';
      break;
    }

    case 'listenGrounded': {
      // Grounded stance: both feet firmly on floor, gentle rhythmic tilt toward headphones
      const beat = Math.sin(time * 2.8);
      const sway = Math.sin(time * 1.4);
      pose.rootRotZ = -0.075 + sway * 0.04;
      pose.rootRotY = baseYaw + sway * 0.06;
      pose.breathY = 1 + Math.abs(beat) * 0.016;
      pose.breathX = 1 - Math.abs(beat) * 0.008;
      pose.armLeftRotZ = 0.56 + beat * 0.06;
      pose.armRightRotZ = -0.36 - beat * 0.04;
      pose.earPulse = 0.5 + 0.5 * Math.sin(time * 5.6);
      pose.keyholeGlow = 0.25 + 0.18 * Math.sin(time * 2.2);
      if (autoBlink) pose.eyeState = 'blink';
      break;
    }

    case 'celebrateGrounded': {
      // Grounded happy foot-tapping / small marching steps in place (no floating jump)
      const stepPhase = time * 6.4;
      applyWalkCycle(pose, stepPhase, 0.72, {strideScale: 0.032, liftScale: 0.068, armScale: 0.18, swayScale: 0.065});
      const cheer = 0.5 + 0.5 * Math.sin(time * 3.2);
      pose.armRightRotZ = -0.78 - cheer * 0.34;
      pose.armRightRotX = -0.14;
      pose.armLeftRotZ = 0.52 + cheer * 0.18;
      pose.keyholeGlow = 0.35 + cheer * 0.25;
      pose.eyeState = autoBlink ? 'blink' : 'wideHappy';
      pose.mouthState = 'happy';
      break;
    }

    // Legacy / auxiliary animations kept for compatibility (also grounded-friendly)
    case 'idleFloat': {
      const breath = Math.sin(time * 2.1);
      pose.breathY = 1 + breath * 0.018;
      pose.breathX = 1 - breath * 0.009;
      pose.rootRotZ = Math.sin(time * 1.15) * 0.025;
      if (autoBlink) pose.eyeState = 'blink';
      break;
    }
    case 'gentleSway': {
      const sway = Math.sin(time * 1.9);
      pose.rootRotZ = sway * 0.06;
      pose.armLeftRotZ = 0.34 + sway * 0.08;
      pose.armRightRotZ = -0.34 + sway * 0.08;
      if (autoBlink) pose.eyeState = 'blink';
      break;
    }
    case 'wave': {
      const waveOsc = Math.sin(time * 6.6);
      pose.rootRotZ = -0.04 + Math.sin(time * 2.1) * 0.02;
      pose.breathY = 1 + Math.sin(time * 2.2) * 0.015;
      pose.armRightRotZ = -1.06 + waveOsc * 0.24;
      pose.armRightRotX = -0.16;
      pose.armLeftRotZ = 0.38;
      pose.eyeState = autoBlink ? 'blink' : 'wideHappy';
      pose.mouthState = 'happy';
      break;
    }
    case 'guide': {
      const beckon = Math.sin(time * 2.8);
      pose.rootRotY = baseYaw + 0.14 + Math.sin(time * 1.4) * 0.05;
      pose.rootRotZ = -0.035;
      pose.armRightRotZ = -0.92 + beckon * 0.12;
      pose.armRightRotX = -0.28 + beckon * 0.06;
      if (autoBlink) pose.eyeState = 'blink';
      break;
    }
    case 'tilt': {
      const tiltCycle = Math.sin(time * 1.6);
      pose.rootRotZ = 0.12 + tiltCycle * 0.035;
      pose.breathY = 1 + Math.sin(time * 2.0) * 0.014;
      if (autoBlink) pose.eyeState = 'blink';
      break;
    }
    case 'listen': {
      const beat = Math.sin(time * 2.8);
      pose.rootRotZ = -0.075 + Math.sin(time * 1.4) * 0.04;
      pose.armLeftRotZ = 0.56 + beat * 0.06;
      pose.earPulse = 0.5 + 0.5 * Math.sin(time * 5.6);
      pose.keyholeGlow = 0.28;
      if (autoBlink) pose.eyeState = 'blink';
      break;
    }
    case 'bow': {
      const cycle = Math.max(0, Math.sin(time * 2.0));
      pose.rootRotX = cycle * 0.24;
      pose.eyeState = cycle > 0.35 ? 'wideHappy' : (autoBlink ? 'blink' : 'happy');
      break;
    }
    case 'jump': {
      // Grounded small hop / foot-step without prolonged floating
      const stepPhase = time * 6.0;
      applyWalkCycle(pose, stepPhase, 0.78, {strideScale: 0.025, liftScale: 0.072});
      pose.armLeftRotZ = 0.74;
      pose.armRightRotZ = -0.74;
      pose.eyeState = 'wideHappy';
      pose.mouthState = 'happy';
      break;
    }
    case 'blink': {
      const p = time % 2.4;
      pose.eyeState = (p > 1.0 && p < 1.2) || (p > 1.32 && p < 1.48) ? 'blink' : 'happy';
      break;
    }
    case 'happy': {
      const stepPhase = time * 5.2;
      applyWalkCycle(pose, stepPhase, 0.45, {strideScale: 0.02, liftScale: 0.045});
      pose.armLeftRotZ = 0.62;
      pose.armRightRotZ = -0.62;
      pose.eyeState = 'wideHappy';
      pose.mouthState = 'happy';
      break;
    }
    case 'surprised': {
      const tremor = Math.sin(time * 8.5) * Math.exp(-(time % 2.2) * 2.0);
      pose.rootRotZ = tremor * 0.05;
      pose.breathY = 1 + Math.abs(tremor) * 0.03;
      pose.armLeftRotZ = 0.58 + Math.abs(tremor) * 0.1;
      pose.armRightRotZ = -0.58 - Math.abs(tremor) * 0.1;
      pose.eyeState = 'surprised';
      pose.mouthState = 'surprised';
      break;
    }
  }

  return pose;
}

function mulberry32(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generate a per-session randomized motion plan for onboarding steps.
 * Guarantees:
 * - No consecutive duplicate motions; avoids repeating the previous 2 steps whenever possible.
 * - All 3 signature motions (listenToMusic, rhythmDance, slowTurn) appear at least once.
 * - Audio-related steps prioritize `listenToMusic`.
 * - `slowTurn` is placed on safe overview steps where it never obscures spotlighted controls.
 * - Supports fixed `seed` (or `window.__CURIO_TOUR_SEED__`) for deterministic debugging.
 */
export function planOnboardingCurioMotions({
  stepCount = 11,
  audioSteps = [7],
  slowTurnCandidates = [0, 2, 4, 9, 10],
  seed = null
} = {}) {
  const count = Math.max(3, Number(stepCount) || 11);
  const resolvedSeed = seed != null
    ? (Number(seed) >>> 0)
    : (typeof window !== 'undefined' && window.__CURIO_TOUR_SEED__ != null
      ? (Number(window.__CURIO_TOUR_SEED__) >>> 0)
      : ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0));
  const rand = mulberry32(resolvedSeed);
  const plan = new Array(count).fill(null);

  const pick = list => list[Math.floor(rand() * list.length)];
  const safeTurnSet = new Set(slowTurnCandidates.filter(i => i >= 0 && i < count));
  const audioSet = new Set(audioSteps.filter(i => i >= 0 && i < count));

  // 1. Prioritize listenToMusic on an audio-related step
  const audioSlot = audioSet.size ? pick([...audioSet]) : Math.min(count - 1, Math.floor(count / 2));
  plan[audioSlot] = 'listenToMusic';

  // 2. Place slowTurn on a safe overview step not adjacent to audioSlot if possible
  const turnPool = [...safeTurnSet].filter(i => plan[i] == null && Math.abs(i - audioSlot) > 1);
  const turnFallback = [...safeTurnSet].filter(i => plan[i] == null);
  const anyFree = Array.from({length: count}, (_, i) => i).filter(i => plan[i] == null);
  const turnSlot = turnPool.length ? pick(turnPool) : (turnFallback.length ? pick(turnFallback) : pick(anyFree));
  plan[turnSlot] = 'slowTurn';

  // 3. Place rhythmDance on a remaining step (preferring non-adjacent to both)
  const dancePool = Array.from({length: count}, (_, i) => i)
    .filter(i => plan[i] == null && i !== audioSlot && i !== turnSlot);
  const danceSlot = pick(dancePool);
  plan[danceSlot] = 'rhythmDance';

  // 4. Fill remaining steps while avoiding consecutive repeats and last-2 repeats
  for (let i = 0; i < count; i++) {
    if (plan[i] != null) continue;
    const prev1 = i > 0 ? plan[i - 1] : null;
    const prev2 = i > 1 ? plan[i - 2] : null;
    const next1 = i + 1 < count ? plan[i + 1] : null;
    const next2 = i + 2 < count ? plan[i + 2] : null;

    const allowed = CURIO_ONBOARDING_POOL.filter(m => {
      if (m === 'slowTurn' && safeTurnSet.size && !safeTurnSet.has(i)) return false;
      return m !== prev1 && m !== next1;
    });
    const strict = allowed.filter(m => m !== prev2 && m !== next2);
    const pool = strict.length ? strict : (allowed.length ? allowed : ['groundedIdle', 'stepAndLook']);

    // Slight weight toward listenToMusic on any additional audio steps
    if (audioSet.has(i) && pool.includes('listenToMusic')) {
      plan[i] = 'listenToMusic';
    } else {
      plan[i] = pick(pool);
    }
  }

  return {seed: resolvedSeed, motions: plan};
}
