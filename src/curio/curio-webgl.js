// High-density smooth WebGL 3D renderer and GLB/GLTF loader for Curio.
// Design reference: app/character_turnaround_sheet.png
// - Smooth high-density subdivided procedural meshes (no low-poly faceting or boxy edges)
// - Soft matte marshmallow/cushion shading (no glossy plastic specular, no brown body outline)
// - Grounded contact shadow on floor plane so soles visibly meet and step on the ground

import {CURIO_COLORS, blendCurioPoses, evaluateCurioPose, normalizeCurioAnimation} from './curio-animations.js';

const GROUND_Y = -0.95;
const POSE_TRANSITION_SEC = 0.22;

function createMusicFxOverlay(container) {
  const wrap = document.createElement('div');
  wrap.className = 'curio-music-fx';
  wrap.setAttribute('aria-hidden', 'true');
  wrap.innerHTML = `<svg viewBox="0 0 120 132" fill="none">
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
  container.appendChild(wrap);
  const leftEl = wrap.querySelector('[data-music-fx-left]');
  const rightEl = wrap.querySelector('[data-music-fx-right]');
  return {
    update(pose) {
      const la = pose.musicFxLeft || 0;
      const ra = pose.musicFxRight || 0;
      if (leftEl) {
        leftEl.setAttribute('opacity', la.toFixed(3));
        leftEl.setAttribute('transform', `translate(0 ${(-(pose.musicFxLiftL || 0) * 6).toFixed(2)})`);
      }
      if (rightEl) {
        rightEl.setAttribute('opacity', ra.toFixed(3));
        rightEl.setAttribute('transform', `translate(0 ${(-(pose.musicFxLiftR || 0) * 6).toFixed(2)})`);
      }
    }
  };
}

function hexToRgb(hex) {
  const clean = String(hex || '#ffffff').replace('#', '');
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Column-major 4x4 matrix helpers
function mat4Identity() {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
  ]);
}

function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4];
    const b1 = b[c * 4 + 1];
    const b2 = b[c * 4 + 2];
    const b3 = b[c * 4 + 3];
    out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function mat4Perspective(fovyRad, aspect, near, far) {
  const f = 1 / Math.tan(fovyRad / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, (2 * far * near) * nf, 0
  ]);
}

function mat4Translate(x, y, z) {
  const m = mat4Identity();
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}

function mat4Scale(x, y, z) {
  const m = mat4Identity();
  m[0] = x;
  m[5] = y;
  m[10] = z;
  return m;
}

function mat4RotateX(rad) {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new Float32Array([
    1, 0, 0, 0,
    0, c, s, 0,
    0, -s, c, 0,
    0, 0, 0, 1
  ]);
}

function mat4RotateY(rad) {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new Float32Array([
    c, 0, -s, 0,
    0, 1, 0, 0,
    s, 0, c, 0,
    0, 0, 0, 1
  ]);
}

function mat4RotateZ(rad) {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new Float32Array([
    c, s, 0, 0,
    -s, c, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
  ]);
}

function composeTRS(tx, ty, tz, rx, ry, rz, sx = 1, sy = 1, sz = 1) {
  let m = mat4Translate(tx, ty, tz);
  if (ry) m = mat4Multiply(m, mat4RotateY(ry));
  if (rx) m = mat4Multiply(m, mat4RotateX(rx));
  if (rz) m = mat4Multiply(m, mat4RotateZ(rz));
  if (sx !== 1 || sy !== 1 || sz !== 1) m = mat4Multiply(m, mat4Scale(sx, sy, sz));
  return m;
}

// Catmull-Rom spline subdivision for silky smooth silhouette profiles
function subdivideProfile(points, samplesPerSegment = 5) {
  const out = [];
  const n = points.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(n - 1, i + 2)];
    const steps = i === n - 2 ? samplesPerSegment + 1 : samplesPerSegment;
    for (let s = 0; s < steps; s++) {
      const t = s / samplesPerSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      const r = 0.5 * (
        (2 * p1[0]) +
        (-p0[0] + p2[0]) * t +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
      );
      const y = 0.5 * (
        (2 * p1[1]) +
        (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
      );
      out.push([Math.max(0, r), y]);
    }
  }
  return out;
}

// High-density smooth lathe with continuous vertex normals
function buildSmoothLathe(profile, radialSegs = 64, scaleZ = 0.96) {
  const positions = [];
  const normals = [];
  const indices = [];
  const rings = profile.length;

  for (let i = 0; i < rings; i++) {
    const [r, y] = profile[i];
    const prev = profile[Math.max(0, i - 1)];
    const next = profile[Math.min(rings - 1, i + 1)];
    const dr = next[0] - prev[0];
    const dy = next[1] - prev[1];
    let nr = dy;
    let ny = -dr;
    const len = Math.hypot(nr, ny) || 1;
    nr /= len;
    ny /= len;
    if (i === 0) { nr = 0; ny = -1; }
    if (i === rings - 1) { nr = 0; ny = 1; }

    for (let j = 0; j <= radialSegs; j++) {
      const phi = (j / radialSegs) * Math.PI * 2;
      const cos = Math.cos(phi);
      const sin = Math.sin(phi);
      positions.push(r * cos, y, r * sin * scaleZ);
      const nx = nr * cos;
      const nz = (nr * sin) / scaleZ;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / nLen, ny / nLen, nz / nLen);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      indices.push(a, b, a + 1);
      indices.push(b, b + 1, a + 1);
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices)
  };
}

// High-density smooth ellipsoid / superellipsoid cushion
function buildSmoothEllipsoid(rx, ry, rz, latSegs = 28, lonSegs = 36, roundness = 1.0) {
  const positions = [];
  const normals = [];
  const indices = [];
  const signedPow = (val, p) => Math.sign(val) * Math.pow(Math.abs(val), p);

  for (let i = 0; i <= latSegs; i++) {
    const theta = (i / latSegs) * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let j = 0; j <= lonSegs; j++) {
      const phi = (j / lonSegs) * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      const x = signedPow(sinT * cosP, roundness) * rx;
      const y = signedPow(cosT, roundness) * ry;
      const z = signedPow(sinT * sinP, roundness) * rz;
      positions.push(x, y, z);

      const nx = (sinT * cosP) / rx;
      const ny = cosT / ry;
      const nz = (sinT * sinP) / rz;
      const len = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / len, ny / len, nz / len);
    }
  }
  const stride = lonSegs + 1;
  for (let i = 0; i < latSegs; i++) {
    for (let j = 0; j < lonSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      indices.push(a, a + 1, b);
      indices.push(b, a + 1, b + 1);
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices)
  };
}

// High-density smooth arc tube with rounded hemispherical end-caps (no harsh cut ends)
function buildSmoothArcTube(radiusX, radiusY, tubeRx, tubeRz, startAngle, endAngle, arcSegs = 48, tubeSegs = 22) {
  const positions = [];
  const normals = [];
  const indices = [];

  for (let i = 0; i <= arcSegs; i++) {
    const u = i / arcSegs;
    const angle = startAngle + (endAngle - startAngle) * u;
    const cx = Math.cos(angle) * radiusX;
    const cy = Math.sin(angle) * radiusY;
    const tx = -Math.sin(angle) * radiusX;
    const ty = Math.cos(angle) * radiusY;
    const tLen = Math.hypot(tx, ty) || 1;
    const nx0 = ty / tLen;
    const ny0 = -tx / tLen;
    // Slight soft taper at ends so headphone band blends smoothly into ear cups
    const endTaper = 0.88 + 0.12 * Math.sin(u * Math.PI);
    for (let j = 0; j <= tubeSegs; j++) {
      const v = (j / tubeSegs) * Math.PI * 2;
      const cv = Math.cos(v);
      const sv = Math.sin(v);
      const px = cx + nx0 * cv * tubeRx * endTaper;
      const py = cy + ny0 * cv * tubeRx * endTaper;
      const pz = sv * tubeRz * endTaper;
      positions.push(px, py, pz);
      const nx = (nx0 * cv) / tubeRx;
      const ny = (ny0 * cv) / tubeRx;
      const nz = sv / tubeRz;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / nLen, ny / nLen, nz / nLen);
    }
  }

  const stride = tubeSegs + 1;
  for (let i = 0; i < arcSegs; i++) {
    for (let j = 0; j < tubeSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      indices.push(a, b, a + 1);
      indices.push(b, b + 1, a + 1);
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices)
  };
}

// Smooth D-shaped (flat-top, rounded-bottom) mouth interior so red interior never bulges above top lip
function buildHalfOvalMouth(rx = 0.092, ry = 0.088, depth = 0.024, segs = 28) {
  const positions = [0, -ry * 0.32, depth];
  const normals = [0, 0, 1];
  const indices = [];
  // Perimeter from left corner (PI) along bottom arc to right corner (2*PI)
  for (let i = 0; i <= segs; i++) {
    const a = Math.PI + (i / segs) * Math.PI;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    positions.push(x, y, depth);
    normals.push(x * 0.6, y * 0.6, 1);
  }
  for (let i = 1; i <= segs; i++) {
    indices.push(0, i, i + 1);
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices)
  };
}

// Smooth rounded horizontal upper-lip bar matching the D-shaped smile top edge
function buildMouthTopBar(halfWidth = 0.096, radius = 0.019, radialSegs = 16) {
  const control = [
    [0.0, -halfWidth - radius * 0.85],
    [radius * 0.72, -halfWidth - radius * 0.55],
    [radius, -halfWidth],
    [radius, 0.0],
    [radius, halfWidth],
    [radius * 0.72, halfWidth + radius * 0.55],
    [0.0, halfWidth + radius * 0.85]
  ];
  // Rotate lathe axis (Y) into X so bar runs horizontally
  const raw = buildSmoothLathe(control, radialSegs, 1.0);
  const pos = raw.positions;
  const norm = raw.normals;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1];
    pos[i] = y;
    pos[i + 1] = -x;
    const nx = norm[i], ny = norm[i + 1];
    norm[i] = ny;
    norm[i + 1] = -nx;
  }
  return raw;
}

// Smooth beveled 3D rounded capsule for arms & legs (flared softly at shoulder/hip root)
function buildSoftLimbGeometry({rootRadius = 0.165, tipRadius = 0.125, length = 0.30} = {}) {
  const half = length * 0.5;
  const control = [
    [0.0, -half - tipRadius * 0.92],
    [tipRadius * 0.62, -half - tipRadius * 0.72],
    [tipRadius * 0.96, -half - tipRadius * 0.25],
    [tipRadius, -half * 0.35],
    [(tipRadius + rootRadius) * 0.52, half * 0.18],
    [rootRadius, half * 0.65],
    [rootRadius * 0.84, half + rootRadius * 0.38],
    [0.0, half + rootRadius * 0.62]
  ];
  return buildSmoothLathe(subdivideProfile(control, 4), 36, 0.94);
}

// Smooth shallow 3D keyhole stem with beveled rounded edges (no sharp box corners)
function buildSmoothKeyholeStem() {
  const control = [
    [0.0, -0.095],
    [0.052, -0.093],
    [0.072, -0.076],
    [0.068, -0.020],
    [0.054, 0.045],
    [0.044, 0.082],
    [0.025, 0.094],
    [0.0, 0.096]
  ];
  return buildSmoothLathe(subdivideProfile(control, 3), 32, 0.48);
}

// Soft flat ground contact shadow disc (rendered with smooth radial alpha fade in shader)
function buildGroundDisc(radius = 0.58, segs = 40) {
  const positions = [0, 0, 0];
  const normals = [0, 1, 0];
  const indices = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    positions.push(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    normals.push(0, 1, 0);
  }
  for (let i = 1; i <= segs; i++) {
    indices.push(0, i, i + 1);
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices)
  };
}

function buildCurioBodyGeometry() {
  // High-density integrated head + marshmallow body silhouette matching turnaround sheet
  // Smooth waist dip (no neck), softly rounded crown and plump lower base
  const control = [
    [0.0, -0.77],
    [0.24, -0.765],
    [0.45, -0.725],
    [0.555, -0.635],
    [0.585, -0.48],
    [0.545, -0.28],
    [0.468, -0.08],
    [0.455, 0.02],
    [0.515, 0.14],
    [0.575, 0.30],
    [0.585, 0.45],
    [0.545, 0.60],
    [0.44, 0.725],
    [0.26, 0.81],
    [0.0, 0.84]
  ];
  return buildSmoothLathe(subdivideProfile(control, 4), 68, 0.94);
}

/**
 * Minimal GLB binary parser so a real GLB file at `./models/curio.glb` can be loaded
 * directly without external dependencies.
 */
export async function loadCurioGlb(url) {
  if (!url || typeof fetch !== 'function') return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength < 20) return null;
    const view = new DataView(buffer);
    const magic = view.getUint32(0, true);
    if (magic !== 0x46546c67) return null;

    let offset = 12;
    let gltf = null;
    let binChunk = null;
    while (offset + 8 <= buffer.byteLength) {
      const chunkLen = view.getUint32(offset, true);
      const chunkType = view.getUint32(offset + 4, true);
      const start = offset + 8;
      if (chunkType === 0x4e4f534a) {
        const text = new TextDecoder('utf-8').decode(new Uint8Array(buffer, start, chunkLen));
        gltf = JSON.parse(text);
      } else if (chunkType === 0x004e4942) {
        binChunk = new Uint8Array(buffer, start, chunkLen);
      }
      offset = start + chunkLen;
    }
    if (!gltf || !binChunk || !Array.isArray(gltf.meshes) || !gltf.meshes.length) return null;

    const readAccessor = idx => {
      const acc = gltf.accessors?.[idx];
      if (!acc) return null;
      const bv = gltf.bufferViews?.[acc.bufferView];
      if (!bv) return null;
      const byteOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
      const compCount = acc.type === 'VEC3' ? 3 : acc.type === 'VEC2' ? 2 : 1;
      const len = acc.count * compCount;
      if (acc.componentType === 5126) return new Float32Array(binChunk.buffer, binChunk.byteOffset + byteOffset, len);
      if (acc.componentType === 5123) return new Uint16Array(binChunk.buffer, binChunk.byteOffset + byteOffset, len);
      if (acc.componentType === 5125) return new Uint16Array(new Uint32Array(binChunk.buffer, binChunk.byteOffset + byteOffset, len));
      return null;
    };

    const primitives = [];
    for (const mesh of gltf.meshes) {
      for (const prim of mesh.primitives || []) {
        const positions = readAccessor(prim.attributes?.POSITION);
        const normals = readAccessor(prim.attributes?.NORMAL);
        const indices = prim.indices != null ? readAccessor(prim.indices) : null;
        if (!positions || !normals || !indices) continue;
        const mat = prim.material != null ? gltf.materials?.[prim.material] : null;
        const factor = mat?.pbrMetallicRoughness?.baseColorFactor || [0.94, 0.85, 0.72, 1];
        primitives.push({
          positions,
          normals,
          indices,
          color: [factor[0], factor[1], factor[2]]
        });
      }
    }
    return primitives.length ? primitives : null;
  } catch {
    return null;
  }
}

const VERTEX_SHADER = `
attribute vec3 aPosition;
attribute vec3 aNormal;
uniform mat4 uProjection;
uniform mat4 uModelView;
varying vec3 vNormal;
varying vec3 vViewPos;
varying vec3 vLocalPos;
void main() {
  vLocalPos = aPosition;
  vec4 mvPos = uModelView * vec4(aPosition, 1.0);
  vViewPos = -mvPos.xyz;
  vNormal = mat3(uModelView) * aNormal;
  gl_Position = uProjection * mvPos;
}
`;

// Soft matte cushion/marshmallow shader: smooth hemisphere diffuse + subtle velvet rim, zero glossy specular
const FRAGMENT_SHADER = `
precision mediump float;
uniform vec3 uColor;
uniform float uGlow;
uniform float uAlpha;
uniform float uShadowMode;
varying vec3 vNormal;
varying vec3 vViewPos;
varying vec3 vLocalPos;
void main() {
  if (uShadowMode > 0.5) {
    float r = clamp(length(vLocalPos.xz) / 0.58, 0.0, 1.0);
    float falloff = pow(1.0 - r * r, 2.2);
    gl_FragColor = vec4(uColor, falloff * uAlpha);
    return;
  }
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vViewPos);
  vec3 keyDir = normalize(vec3(0.28, 0.72, 0.92));
  vec3 fillDir = normalize(vec3(-0.48, 0.30, 0.82));
  // Bright wrapped soft diffuse so body matches the warm light beige reference (#eecea8) without muddy shadows
  float keyLight = clamp((dot(n, keyDir) + 0.85) / 1.85, 0.0, 1.0);
  float fillLight = clamp((dot(n, fillDir) + 0.85) / 1.85, 0.0, 1.0);
  // Gentle hemisphere lift (keeps lower torso bright and warm while preserving soft 3D volume)
  float hemi = 0.94 + 0.06 * n.y;
  float velvetRim = pow(1.0 - max(dot(n, v), 0.0), 3.2) * 0.06;
  float shade = (keyLight * 0.30 + fillLight * 0.12 + 0.69) * hemi;
  vec3 col = clamp(uColor * (shade + velvetRim) + vec3(uGlow * 0.10, uGlow * 0.06, uGlow * 0.03), 0.0, 1.0);
  gl_FragColor = vec4(col, uAlpha);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function isWebGLSupported() {
  if (typeof document === 'undefined') return false;
  try {
    const testCanvas = document.createElement('canvas');
    const ctx = testCanvas.getContext('webgl2') || testCanvas.getContext('webgl') || testCanvas.getContext('experimental-webgl');
    return Boolean(ctx);
  } catch {
    return false;
  }
}

export function createCurioWebGL(container, {
  pose = 'groundedIdle',
  facing = 'front',
  reducedMotion = false,
  modelUrl = null,
  fromPose = null,
  onContextLost = null
} = {}) {
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.className = 'curio-webgl-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  container.replaceChildren(canvas);
  const musicFx = createMusicFxOverlay(container);

  const gl = canvas.getContext('webgl2', {alpha: true, antialias: true, premultipliedAlpha: false, powerPreference: 'low-power'})
    || canvas.getContext('webgl', {alpha: true, antialias: true, premultipliedAlpha: false, powerPreference: 'low-power'});
  if (!gl) return null;

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);

  const aPosition = gl.getAttribLocation(program, 'aPosition');
  const aNormal = gl.getAttribLocation(program, 'aNormal');
  const uProjection = gl.getUniformLocation(program, 'uProjection');
  const uModelView = gl.getUniformLocation(program, 'uModelView');
  const uColor = gl.getUniformLocation(program, 'uColor');
  const uGlow = gl.getUniformLocation(program, 'uGlow');
  const uAlpha = gl.getUniformLocation(program, 'uAlpha');
  const uShadowMode = gl.getUniformLocation(program, 'uShadowMode');

  const buffers = [];
  function uploadMesh(geom) {
    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geom.positions, gl.STATIC_DRAW);

    const normBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geom.normals, gl.STATIC_DRAW);

    const idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geom.indices, gl.STATIC_DRAW);

    const entry = {posBuf, normBuf, idxBuf, count: geom.indices.length};
    buffers.push(entry);
    return entry;
  }

  // High-density smooth procedural 3D Curio parts
  const meshes = {
    body: uploadMesh(buildCurioBodyGeometry()),
    arm: uploadMesh(buildSoftLimbGeometry({rootRadius: 0.165, tipRadius: 0.118, length: 0.25})),
    leg: uploadMesh(buildSoftLimbGeometry({rootRadius: 0.168, tipRadius: 0.135, length: 0.18})),
    headband: uploadMesh(buildSmoothArcTube(0.605, 0.635, 0.085, 0.105, 0.04, Math.PI - 0.04, 52, 22)),
    earOuter: uploadMesh(buildSmoothEllipsoid(0.145, 0.245, 0.215, 28, 36, 0.92)),
    earPad: uploadMesh(buildSmoothEllipsoid(0.112, 0.195, 0.175, 24, 32, 0.92)),
    eyeArc: uploadMesh(buildSmoothArcTube(0.086, 0.070, 0.023, 0.023, 0.24, Math.PI - 0.24, 24, 14)),
    eyeBlink: uploadMesh(buildSmoothEllipsoid(0.082, 0.019, 0.019, 14, 20, 1.0)),
    eyeDot: uploadMesh(buildSmoothEllipsoid(0.046, 0.046, 0.032, 16, 22, 1.0)),
    mouthSmile: uploadMesh(buildHalfOvalMouth(0.092, 0.088, 0.022, 28)),
    mouthRim: uploadMesh(buildSmoothArcTube(0.096, 0.090, 0.019, 0.019, Math.PI, Math.PI * 2, 28, 14)),
    mouthTopBar: uploadMesh(buildMouthTopBar(0.096, 0.019, 16)),
    mouthSurprised: uploadMesh(buildSmoothEllipsoid(0.054, 0.068, 0.032, 16, 22, 1.0)),
    keyholeHead: uploadMesh(buildSmoothEllipsoid(0.086, 0.086, 0.040, 22, 28, 0.94)),
    keyholeStem: uploadMesh(buildSmoothKeyholeStem()),
    shadowDisc: uploadMesh(buildGroundDisc(0.58, 40))
  };

  let glbPrimitives = null;
  if (modelUrl) {
    loadCurioGlb(modelUrl).then(loaded => {
      if (destroyed || !loaded) return;
      glbPrimitives = loaded.map(p => ({
        mesh: uploadMesh(p),
        color: p.color
      }));
      if (reducedMotion) renderFrame(0);
    });
  }

  const colors = {
    body: hexToRgb(CURIO_COLORS.body),
    headband: hexToRgb(CURIO_COLORS.headband),
    earOuter: hexToRgb(CURIO_COLORS.earCupOuter),
    earPad: hexToRgb(CURIO_COLORS.earPad),
    face: hexToRgb(CURIO_COLORS.faceStroke),
    mouthInner: hexToRgb(CURIO_COLORS.mouthInner),
    keyhole: hexToRgb(CURIO_COLORS.keyhole),
    shadow: hexToRgb('#4a2d1e')
  };

  let currentPose = normalizeCurioAnimation(pose);
  let currentFacing = facing;
  let rafId = null;
  let destroyed = false;
  let visible = true;
  let startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let transitionFrom = fromPose || null;
  let transitionStart = transitionFrom ? startTime : 0;
  let lastEvaluatedPose = null;
  let projMatrix = mat4Perspective((33 * Math.PI) / 180, 1, 0.1, 20);

  function resize() {
    const rect = container.getBoundingClientRect();
    const cssW = Math.max(48, Math.round(rect.width || 96));
    const cssH = Math.max(48, Math.round(rect.height || 108));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.round(cssW * dpr);
    const h = Math.round(cssH * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
      projMatrix = mat4Perspective((33 * Math.PI) / 180, w / Math.max(1, h), 0.1, 20);
    }
  }

  function drawPart(mesh, modelView, color, {glow = 0, alpha = 1, shadow = false} = {}) {
    gl.uniformMatrix4fv(uModelView, false, modelView);
    gl.uniform3fv(uColor, color);
    gl.uniform1f(uGlow, glow);
    gl.uniform1f(uAlpha, alpha);
    gl.uniform1f(uShadowMode, shadow ? 1.0 : 0.0);

    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.posBuf);
    gl.enableVertexAttribArray(aPosition);
    gl.vertexAttribPointer(aPosition, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.normBuf);
    gl.enableVertexAttribArray(aNormal);
    gl.vertexAttribPointer(aNormal, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.idxBuf);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
  }

  function renderFrame(elapsedSec) {
    if (destroyed) return;
    resize();
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(uProjection, false, projMatrix);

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
    musicFx.update(p);
    const alpha = p.opacity ?? 1;
    // Slightly elevated camera angle so floor contact shadow and stepping soles read clearly
    const camera = composeTRS(0, 0.02, -4.25, 0.11, 0, 0);

    // 0. Ground contact shadow directly on the floor plane (y = GROUND_Y)
    gl.depthMask(false);
    const bodyShadowMat = mat4Multiply(
      camera,
      composeTRS(p.rootX, GROUND_Y, p.rootZ || 0, 0, 0, 0, 0.96, 1, 0.72)
    );
    drawPart(meshes.shadowDisc, bodyShadowMat, colors.shadow, {alpha: 0.22 * alpha, shadow: true});

    // Individual foot contact shadows sharpen when planted and soften slightly when lifted
    const footShadowLScale = Math.max(0.24, 0.36 - p.legLeftLift * 1.1);
    const footShadowRScale = Math.max(0.24, 0.36 - p.legRightLift * 1.1);
    const footShadowLAlpha = Math.max(0.08, (0.28 - p.legLeftLift * 1.6) * alpha);
    const footShadowRAlpha = Math.max(0.08, (0.28 - p.legRightLift * 1.6) * alpha);
    const cosY = Math.cos(p.rootRotY);
    const sinY = Math.sin(p.rootRotY);
    const footLx = p.rootX + (-0.23 * cosY + p.legLeftStride * sinY);
    const footLz = (p.rootZ || 0) + (0.23 * sinY + p.legLeftStride * cosY);
    const footRx = p.rootX + (0.23 * cosY + p.legRightStride * sinY);
    const footRz = (p.rootZ || 0) + (-0.23 * sinY + p.legRightStride * cosY);
    drawPart(meshes.shadowDisc, mat4Multiply(camera, composeTRS(footLx, GROUND_Y + 0.002, footLz, 0, 0, 0, footShadowLScale, 1, footShadowLScale)), colors.shadow, {alpha: footShadowLAlpha, shadow: true});
    drawPart(meshes.shadowDisc, mat4Multiply(camera, composeTRS(footRx, GROUND_Y + 0.002, footRz, 0, 0, 0, footShadowRScale, 1, footShadowRScale)), colors.shadow, {alpha: footShadowRAlpha, shadow: true});
    gl.depthMask(true);

    // Ground-anchored character root: pivot breathing/sway at GROUND_Y so soles stay planted
    const groundPivot = mat4Multiply(camera, composeTRS(p.rootX, GROUND_Y, p.rootZ || 0, 0, p.rootRotY, 0));
    const torsoBase = mat4Multiply(
      groundPivot,
      composeTRS(0, p.rootY, 0, p.rootRotX, 0, p.rootRotZ, p.breathX, p.breathY, p.breathX)
    );
    const root = mat4Multiply(torsoBase, mat4Translate(0, -GROUND_Y, 0));

    if (glbPrimitives) {
      for (const prim of glbPrimitives) {
        drawPart(prim.mesh, root, prim.color, {glow: p.keyholeGlow * 0.25, alpha});
      }
      return;
    }

    // 1. Body (integrated head + marshmallow torso, smooth continuous surface)
    drawPart(meshes.body, root, colors.body, {alpha});

    // 2. Left & right legs — soles rest cleanly at GROUND_Y when legLift = 0
    const legL = mat4Multiply(
      groundPivot,
      composeTRS(-0.23, 0.21 + p.legLeftLift, p.legLeftStride, p.legLeftRotX, 0, 0.04)
    );
    const legR = mat4Multiply(
      groundPivot,
      composeTRS(0.23, 0.21 + p.legRightLift, p.legRightStride, p.legRightRotX, 0, -0.04)
    );
    drawPart(meshes.leg, legL, colors.body, {alpha});
    drawPart(meshes.leg, legR, colors.body, {alpha});

    // 3. Left & right arms — softly embedded into shoulder curves for seamless rounded joints
    const armLPivot = mat4Multiply(root, composeTRS(-0.43, -0.08, 0.03, p.armLeftRotX, 0, p.armLeftRotZ));
    const armL = mat4Multiply(armLPivot, composeTRS(-0.12, -0.04, 0, 0, 0, 1.12));
    drawPart(meshes.arm, armL, colors.body, {alpha});

    const armRPivot = mat4Multiply(root, composeTRS(0.43, -0.08, 0.03, p.armRightRotX, 0, p.armRightRotZ));
    const armR = mat4Multiply(armRPivot, composeTRS(0.12, -0.04, 0, 0, 0, -1.12));
    drawPart(meshes.arm, armR, colors.body, {alpha});

    // 4. Headphone band & rounded ear cups with deep red ear pads (rigidly tracking torso)
    const bandMat = mat4Multiply(root, composeTRS(0, 0.29 + p.headbandLift, 0, 0, 0, 0));
    drawPart(meshes.headband, bandMat, colors.headband, {alpha});

    const earScale = 1 + p.earPulse * 0.022;
    const earLOuter = mat4Multiply(root, composeTRS(-0.625, 0.31 + p.headbandLift * 0.5, 0.02, 0, 0, 0.05, earScale, earScale, earScale));
    const earLPad = mat4Multiply(root, composeTRS(-0.555, 0.31 + p.headbandLift * 0.5, 0.02, 0, 0, 0.05, earScale, earScale, earScale));
    drawPart(meshes.earOuter, earLOuter, colors.earOuter, {alpha});
    drawPart(meshes.earPad, earLPad, colors.earPad, {alpha});

    const earROuter = mat4Multiply(root, composeTRS(0.625, 0.31 + p.headbandLift * 0.5, 0.02, 0, 0, -0.05, earScale, earScale, earScale));
    const earRPad = mat4Multiply(root, composeTRS(0.555, 0.31 + p.headbandLift * 0.5, 0.02, 0, 0, -0.05, earScale, earScale, earScale));
    drawPart(meshes.earOuter, earROuter, colors.earOuter, {alpha});
    drawPart(meshes.earPad, earRPad, colors.earPad, {alpha});

    // 5. Eyes (closed curved arcs, blink lines, or gentle surprised dots)
    const eyeMesh = p.eyeState === 'surprised' ? meshes.eyeDot : p.eyeState === 'blink' ? meshes.eyeBlink : meshes.eyeArc;
    const eyeY = p.eyeState === 'wideHappy' ? 0.355 : 0.34;
    const eyeL = mat4Multiply(root, composeTRS(-0.18, eyeY, 0.525, 0, -0.18, 0));
    const eyeR = mat4Multiply(root, composeTRS(0.18, eyeY, 0.525, 0, 0.18, 0));
    drawPart(eyeMesh, eyeL, colors.face, {alpha});
    drawPart(eyeMesh, eyeR, colors.face, {alpha});

    // 6. Mouth (D-shaped smile: flat dark-brown upper lip bar, U-shaped lower rim, soft red interior)
    if (p.mouthState === 'surprised') {
      const mSurp = mat4Multiply(root, composeTRS(0, 0.19, 0.535, 0, 0, 0));
      drawPart(meshes.mouthSurprised, mSurp, colors.mouthInner, {alpha});
    } else {
      const mScale = p.mouthState === 'happy' ? 1.10 : 1.0;
      const mBase = mat4Multiply(root, composeTRS(0, 0.228, 0.542, 0, 0, 0, mScale, mScale, 1));
      drawPart(meshes.mouthSmile, mat4Multiply(mBase, mat4Translate(0, 0, -0.018)), colors.mouthInner, {alpha});
      drawPart(meshes.mouthRim, mBase, colors.face, {alpha});
      drawPart(meshes.mouthTopBar, mBase, colors.face, {alpha});
    }

    // 7. Shallow smooth 3D keyhole emblem centered on chest (rigidly following torso)
    const khHead = mat4Multiply(root, composeTRS(0, -0.245, 0.515, 0, 0, 0));
    const khStem = mat4Multiply(root, composeTRS(0, -0.375, 0.525, 0, 0, 0));
    drawPart(meshes.keyholeHead, khHead, colors.keyhole, {glow: p.keyholeGlow, alpha});
    drawPart(meshes.keyholeStem, khStem, colors.keyhole, {glow: p.keyholeGlow, alpha});
  }

  const handleContextLost = event => {
    event.preventDefault();
    destroy();
    if (typeof onContextLost === 'function') onContextLost();
  };
  canvas.addEventListener('webglcontextlost', handleContextLost);

  let observer = null;
  if (typeof IntersectionObserver === 'function') {
    observer = new IntersectionObserver(entries => {
      visible = entries.some(e => e.isIntersecting);
    }, {threshold: 0.05});
    observer.observe(container);
  }

  function tick(now) {
    if (destroyed) return;
    if (!container.isConnected) {
      destroy();
      return;
    }
    if (visible && (typeof document === 'undefined' || document.visibilityState !== 'hidden')) {
      renderFrame((now - startTime) / 1000);
    }
    rafId = requestAnimationFrame(tick);
  }

  renderFrame(0);
  if (!reducedMotion && typeof requestAnimationFrame === 'function') {
    rafId = requestAnimationFrame(tick);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (rafId != null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    canvas.removeEventListener('webglcontextlost', handleContextLost);
    try {
      for (const b of buffers) {
        gl.deleteBuffer(b.posBuf);
        gl.deleteBuffer(b.normBuf);
        gl.deleteBuffer(b.idxBuf);
      }
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    } catch { /* ignore */ }
  }

  return {
    mode: 'webgl',
    setPose(nextPose) {
      const normalized = normalizeCurioAnimation(nextPose);
      if (lastEvaluatedPose && !reducedMotion) {
        transitionFrom = lastEvaluatedPose;
        transitionStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
      }
      currentPose = normalized;
      startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
      renderFrame(0);
    },
    setFacing(nextFacing) {
      currentFacing = nextFacing || 'front';
      renderFrame(0);
    },
    getLastPose() {
      return lastEvaluatedPose;
    },
    destroy
  };
}
