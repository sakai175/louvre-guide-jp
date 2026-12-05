import {floorGeoData} from './floor-map-geo.js';
import {getFloorName, getLang, localizeMapText, localizeWork, t} from './i18n.js';

const BASE_VIEW = Object.freeze({...floorGeoData.meta.viewBox});
const MIN_VIEW_WIDTH = 280;
const INITIAL_MAP_ZOOM = 1.6;
const INITIAL_ENTRANCE_CENTER = Object.freeze({x: 544, y: 303});
export const INITIAL_MAP_CAMERA_VIEW = Object.freeze({
  x: INITIAL_ENTRANCE_CENTER.x - (BASE_VIEW.width / INITIAL_MAP_ZOOM) / 2,
  y: INITIAL_ENTRANCE_CENTER.y - (BASE_VIEW.height / INITIAL_MAP_ZOOM) / 2,
  width: BASE_VIEW.width / INITIAL_MAP_ZOOM,
  height: BASE_VIEW.height / INITIAL_MAP_ZOOM
});
// Artwork pins are drawn PIN_SCALE times their original size so their numbers are a little larger than
// room numbers (they grow with the map like room numbers do). Rooms whose pins would overlap are drawn as one
// "N件" group; tapping a group fans its pins out around it ("spider"), without zooming.
const PIN_SCALE = 1.3;
const CLUSTER_DISTANCE = 22;
// Shared camera viewBox across all floors so switching floors preserves the exact zoom level and visible area.
const sharedView = {...INITIAL_MAP_CAMERA_VIEW};
// Builds the fanned-out pins of a group of the last rendered map (index = data-cluster).
let spiderBuilders = [];

function calloutScaleForView(view) {
  const zoom = BASE_VIEW.width / view.width;
  return Math.round(Math.max(0.36, 1 / Math.pow(zoom, 0.72)) * 1000) / 1000;
}

export function getMapZoomPercent() {
  return Math.round((BASE_VIEW.width / sharedView.width) * 100);
}

export function getMapCameraView() {
  return {...sharedView};
}

export function setMapCameraView(nextView) {
  if (!nextView || typeof nextView !== 'object') return;
  Object.assign(sharedView, nextView);
  clampView(sharedView);
}

export function resetMapCameraView() {
  Object.assign(sharedView, BASE_VIEW);
}

// Map the SVG HUD to the true top-left of the .map-frame viewport on both wide desktop and tall mobile screens,
// compensating for preserveAspectRatio="xMidYMid meet" letterboxing.
export function computeHudViewportTransform({rectWidth, rectHeight, view, hudBounds, marginPx = 10}) {
  if (!rectWidth || !rectHeight || !view?.width || !view?.height) return null;
  if (!Array.isArray(hudBounds) || hudBounds.length !== 4 || hudBounds.some(v => !Number.isFinite(v))) return null;
  const [hudX, hudY, hudWidth, hudHeight] = hudBounds;
  if (hudWidth <= 0 || hudHeight <= 0) return null;
  const pxPerUnit = Math.min(rectWidth / view.width, rectHeight / view.height);
  if (!Number.isFinite(pxPerUnit) || pxPerUnit <= 0) return null;
  const letterboxX = (rectWidth - view.width * pxPerUnit) / 2;
  const letterboxY = (rectHeight - view.height * pxPerUnit) / 2;
  const visibleLeft = view.x - letterboxX / pxPerUnit;
  const visibleTop = view.y - letterboxY / pxPerUnit;
  const desiredWidthPx = Math.min(190, Math.max(132, rectWidth * 0.24));
  const maxHeightPx = Math.max(96, rectHeight - marginPx * 2);
  const scale = Math.min(
    desiredWidthPx / (hudWidth * pxPerUnit),
    maxHeightPx / (hudHeight * pxPerUnit)
  );
  const marginUnit = marginPx / pxPerUnit;
  const translateX = visibleLeft + marginUnit - hudX * scale;
  const translateY = visibleTop + marginUnit - hudY * scale;
  return {translateX, translateY, scale, pxPerUnit, visibleLeft, visibleTop};
}
const floorName = (floor, lang = getLang()) => getFloorName(floor, lang);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));

function pickPrimaryWork(roomWorks, selectedId, routeWorkIds) {
  const bySelected = roomWorks.find(work => work.id === selectedId);
  if (bySelected) return bySelected;
  if (Array.isArray(routeWorkIds)) {
    const byRoute = roomWorks.find(work => routeWorkIds.includes(work.id));
    if (byRoute) return byRoute;
  }
  return roomWorks[0];
}

function roomMarkup(room, worksByRoom, selectedId, routeWorkSet) {
  const roomWorks = room.number ? (worksByRoom.get(room.number) || []) : [];
  const selected = roomWorks.some(work => work.id === selectedId);
  const onRoute = routeWorkSet ? roomWorks.some(work => routeWorkSet.has(work.id)) : false;
  const roomAttr = room.number ? ` data-room="${escapeHtml(room.number)}"` : '';
  const constructionCls = room.underConstruction ? 'is-construction ' : '';
  const exhibitionCls = room.isExhibition ? 'is-exhibition ' : '';
  const shape = room.path
    ? `<path d="${room.path}" fill-rule="evenodd"/>`
    : `<polygon points="${room.points}"/>`;
  return `<g class="room-node ${constructionCls}${exhibitionCls}${selected ? 'is-selected ' : ''}${onRoute ? 'has-route-work ' : ''}wing-${escapeHtml(room.wing)}"${roomAttr}>${shape}</g>`;
}

function boxesOverlap(a, b, pad = 1.5) {
  return !(a.x1 + pad <= b.x0 || a.x0 - pad >= b.x1 || a.y1 + pad <= b.y0 || a.y0 - pad >= b.y1);
}

function overlapArea(a, b) {
  const ox = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const oy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  return ox * oy;
}

function markerBoxAt(x, y, kind, dir = 'up') {
  const k = PIN_SCALE;
  if (kind === 'dest') {
    if (dir === 'down') return {x0: x - 11.5 * k, y0: y - 1 * k, x1: x + 11.5 * k, y1: y + 31.5 * k};
    if (dir === 'right') return {x0: x - 1 * k, y0: y - 11.5 * k, x1: x + 31.5 * k, y1: y + 11.5 * k};
    if (dir === 'left') return {x0: x - 31.5 * k, y0: y - 11.5 * k, x1: x + 1 * k, y1: y + 11.5 * k};
    return {x0: x - 11.5 * k, y0: y - 31.5 * k, x1: x + 11.5 * k, y1: y + 1 * k};
  }
  if (kind === 'route') return {x0: x - 9.5 * k, y0: y - 26.5 * k, x1: x + 9.5 * k, y1: y + 1 * k};
  if (kind === 'viewed') return {x0: x - 9.8 * k, y0: y - 16 * k, x1: x + 9.8 * k, y1: y + 4 * k};
  if (kind === 'cluster') return {x0: x - 16.5, y0: y - 12, x1: x + 16.5, y1: y + 12};
  return {x0: x - 5.2 * k, y0: y - 5.2 * k, x1: x + 5.2 * k, y1: y + 5.2 * k};
}

function parseRoomPolygon(room) {
  if (!room) return null;
  if (typeof room.points === 'string' && room.points.trim()) {
    const pts = room.points.trim().split(/\s+/).map(pair => {
      const [px, py] = pair.split(',').map(Number);
      return Number.isFinite(px) && Number.isFinite(py) ? [px, py] : null;
    }).filter(Boolean);
    if (pts.length >= 3) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [px, py] of pts) {
        if (px < x0) x0 = px;
        if (px > x1) x1 = px;
        if (py < y0) y0 = py;
        if (py > y1) y1 = py;
      }
      return {pts, bounds: {x0, y0, x1, y1}};
    }
  }
  if (typeof room.path === 'string' && room.path.trim()) {
    const nums = room.path.match(/-?\d+(?:\.\d+)?/g)?.map(Number) || [];
    const pts = [];
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
    if (pts.length >= 3) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [px, py] of pts) {
        if (px < x0) x0 = px;
        if (px > x1) x1 = px;
        if (py < y0) y0 = py;
        if (py > y1) y1 = py;
      }
      return {pts: null, bounds: {x0, y0, x1, y1}};
    }
  }
  return null;
}

function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function isInsideRoom(x, y, roomGeo, pad = 2) {
  if (!roomGeo) return false;
  const {bounds, pts} = roomGeo;
  if (x < bounds.x0 + pad || x > bounds.x1 - pad || y < bounds.y0 + pad || y > bounds.y1 - pad) return false;
  return pts ? pointInPolygon(x, y, pts) : true;
}

function resolveDestinationPinPos(ax, ay, room, labelBoxes, placedPinBoxes) {
  const roomGeo = parseRoomPolygon(room);
  const dirs = ['up', 'down', 'right', 'left'];

  // 1) First try placing the pin tip DIRECTLY inside the target room polygon with all 4 pin orientations.
  const inRoomAnchors = [[ax, ay]];
  if (roomGeo) {
    const {x0, y0, x1, y1} = roomGeo.bounds;
    const inset = 2.2;
    const clampX = v => Math.round(Math.min(Math.max(v, x0 + inset), x1 - inset) * 10) / 10;
    const clampY = v => Math.round(Math.min(Math.max(v, y0 + inset), y1 - inset) * 10) / 10;
    const probePoints = [
      [ax, clampY(ay - 9)],
      [ax, clampY(ay + 8.5)],
      [ax, clampY(y0 + 2.5)],
      [ax, clampY(y1 - 2.5)],
      [clampX(ax + 12.5), ay],
      [clampX(ax - 12.5), ay],
      [clampX(x1 - 2.5), ay],
      [clampX(x0 + 2.5), ay],
      [clampX(ax + 10), clampY(ay - 8)],
      [clampX(ax - 10), clampY(ay - 8)],
      [clampX(ax + 10), clampY(ay + 8)],
      [clampX(ax - 10), clampY(ay + 8)]
    ];
    for (const [px, py] of probePoints) {
      if (isInsideRoom(px, py, roomGeo, 1.5)) inRoomAnchors.push([px, py]);
    }
  } else {
    inRoomAnchors.push([ax, ay - 9], [ax, ay + 8.5], [ax + 9, ay], [ax - 9, ay]);
  }

  // Pick the cleanest in-room origin for a leader line (inside the target room, avoiding the room number text).
  const bestLeaderOrigin = (tx, ty) => {
    let bestPt = [ax, ay];
    let bestScore = Infinity;
    for (const [px, py] of inRoomAnchors) {
      const dotBox = {x0: px - 3.5, y0: py - 3.5, x1: px + 3.5, y1: py + 3.5};
      let pen = 0;
      for (const lb of labelBoxes) {
        if (boxesOverlap(dotBox, lb, 0.5)) pen += 500 + overlapArea(dotBox, lb) * 20;
      }
      const dist = Math.hypot(tx - px, ty - py);
      const sc = pen + dist;
      if (sc < bestScore) {
        bestScore = sc;
        bestPt = [px, py];
      }
    }
    return bestPt;
  };

  const evalCandidate = (cx, cy, dir, hasLeader) => {
    const box = markerBoxAt(cx, cy, 'dest', dir);
    let labelPen = 0;
    for (const lb of labelBoxes) {
      if (boxesOverlap(box, lb, 1.5)) labelPen += 1000 + overlapArea(box, lb) * 50;
    }
    let pinPen = 0;
    for (const pb of placedPinBoxes) {
      if (boxesOverlap(box, pb, 0.5)) pinPen += 120 + overlapArea(box, pb) * 8;
    }
    const edgePen = (box.x0 < 12 || box.x1 > BASE_VIEW.width - 12 || box.y0 < 12 || box.y1 > BASE_VIEW.height - 12) ? 600 : 0;
    const dirOrderPen = dir === 'up' ? 0 : dir === 'down' ? 1.5 : 3;
    const distPen = Math.hypot(cx - ax, cy - ay) * 0.7;
    const leaderPen = hasLeader ? 40 : 0;
    const [fromX, fromY] = hasLeader ? bestLeaderOrigin(cx, cy) : [cx, cy];
    return {
      x: cx,
      y: cy,
      dir,
      box,
      labelPen,
      pinPen,
      score: labelPen + pinPen + edgePen + dirOrderPen + distPen + leaderPen,
      leader: hasLeader ? {fromX, fromY} : null
    };
  };

  let bestDirect = null;
  for (const [px, py] of inRoomAnchors) {
    for (const dir of dirs) {
      const cand = evalCandidate(px, py, dir, false);
      if (!bestDirect || cand.score < bestDirect.score) bestDirect = cand;
    }
  }
  if (bestDirect && bestDirect.labelPen === 0 && bestDirect.score < 500) {
    return bestDirect;
  }

  // 2) Dense fallback: keep the exact red target anchor inside the room and connect a short leader line to a clear pin spot.
  const outerOffsets = [
    [0, -14], [0, 14], [18, 0], [-18, 0],
    [16, -12], [-16, -12], [16, 12], [-16, 12],
    [0, -22], [0, 22], [26, 0], [-26, 0],
    [24, -14], [-24, -14], [24, 14], [-24, 14],
    [0, -30], [0, 30], [34, 0], [-34, 0]
  ];
  let bestLeader = bestDirect;
  for (const [dx, dy] of outerOffsets) {
    const cx = Math.round((ax + dx * PIN_SCALE) * 10) / 10;
    const cy = Math.round((ay + dy * PIN_SCALE) * 10) / 10;
    for (const dir of dirs) {
      const cand = evalCandidate(cx, cy, dir, true);
      if (!bestLeader || cand.score < bestLeader.score) bestLeader = cand;
    }
  }
  return bestLeader || {x: ax, y: ay, dir: 'up', box: markerBoxAt(ax, ay, 'dest', 'up'), leader: null};
}

function resolveNonOverlappingPinPos(ax, ay, kind, labelBoxes, placedPinBoxes) {
  const candidates = kind === 'catalog'
    ? [
        [0, -11], [15, 0], [-15, 0], [0, 12],
        [14, -9], [-14, -9], [14, 10], [-14, 10],
        [19, 0], [-19, 0], [0, -16], [0, 17],
        [20, -10], [-20, -10], [20, 10], [-20, 10]
      ]
    : kind === 'viewed'
      ? [
          [0, -13], [17, 4], [-17, 4], [18, -8], [-18, -8],
          [0, 19], [22, 4], [-22, 4], [22, -10], [-22, -10],
          [16, 17], [-16, 17], [0, -21], [26, 0], [-26, 0]
        ]
      : [
          [0, -10], [17, 6], [-17, 6], [19, -4], [-19, -4],
          [22, 8], [-22, 8], [0, -16], [22, -8], [-22, -8],
          [16, 22], [-16, 22], [26, 4], [-26, 4], [0, 32],
          [28, -6], [-28, -6], [28, 12], [-28, 12]
        ];

  // Pins are PIN_SCALE times larger than the offsets were designed for, so move them that much further.
  const offsets = candidates.map(([dx, dy]) => [dx * PIN_SCALE, dy * PIN_SCALE]);
  let best = {x: ax, y: ay, score: Infinity, box: markerBoxAt(ax, ay, kind)};
  for (const [dx, dy] of offsets) {
    const cx = Math.round((ax + dx) * 10) / 10;
    const cy = Math.round((ay + dy) * 10) / 10;
    const box = markerBoxAt(cx, cy, kind);
    let labelPen = 0;
    for (const lb of labelBoxes) {
      if (boxesOverlap(box, lb, 1.5)) labelPen += 1000 + overlapArea(box, lb) * 50;
    }
    let pinPen = 0;
    for (const pb of placedPinBoxes) {
      if (boxesOverlap(box, pb, 0.5)) pinPen += 120 + overlapArea(box, pb) * 8;
    }
    const distPen = Math.hypot(dx, dy) * 0.6;
    const score = labelPen + pinPen + distPen;
    if (score < best.score) {
      best = {x: cx, y: cy, score, box};
      if (labelPen === 0 && pinPen === 0) break;
    }
  }
  return best;
}

// Group rooms whose pins would sit on top of each other. The destination is never grouped.
function clusterPinItems(items, threshold) {
  const groups = [];
  for (const item of items) {
    let target = null;
    if (!item.destination) {
      let bestDistance = Infinity;
      for (const group of groups) {
        if (group.locked) continue;
        const distance = Math.hypot(group.cx - item.anchor.x, group.cy - item.anchor.y);
        if (distance <= threshold && distance < bestDistance) {
          bestDistance = distance;
          target = group;
        }
      }
    }
    if (target) {
      target.items.push(item);
      const n = target.items.length;
      target.cx += (item.anchor.x - target.cx) / n;
      target.cy += (item.anchor.y - target.cy) / n;
    } else {
      groups.push({items: [item], cx: item.anchor.x, cy: item.anchor.y, locked: item.destination});
    }
  }
  return groups;
}

function clusterMarkup(group, index, x, y, lang = getLang(), yielding = false) {
  const groupWorks = group.items.flatMap(item => item.roomWorks);
  const count = groupWorks.length;
  const hasRoute = group.items.some(item => item.kind === 'route' || item.kind === 'viewed');
  const allViewed = group.items.every(item => item.kind === 'viewed');
  const tone = allViewed ? 'is-cluster-viewed' : hasRoute ? 'is-cluster-route' : 'is-cluster-catalog';
  const rooms = group.items.map(item => item.roomNum).join(t('svg.roomJoin', null, lang));
  const label = t('svg.clusterCount', {count}, lang);
  const width = Math.max(24, 12 + label.length * 7.5);
  return `<g class="artwork-marker artwork-cluster ${tone}${yielding ? ' is-route-yielding' : ''}" transform="translate(${x} ${y})" data-pin-kind="cluster" data-pin-pos="${x},${y}" data-map-work="${escapeHtml(group.items[0].primary.id)}" data-room-works="${escapeHtml(groupWorks.map(work => work.id).join(','))}" data-cluster="${index}" tabindex="0" role="button" aria-expanded="false" aria-label="${escapeHtml(t('svg.clusterAria', {rooms, count}, lang))}"><rect class="artwork-hit" x="-18" y="-14" width="36" height="28" rx="14"/><rect class="cluster-halo" x="${-width / 2 - 3}" y="-13" width="${width + 6}" height="26" rx="13"/><rect class="cluster-bubble" x="${-width / 2}" y="-10" width="${width}" height="20" rx="10"/><text class="cluster-count" x="0" y="3.8" text-anchor="middle">${escapeHtml(label)}</text></g>`;
}

// The fanned-out pins of a group: each room's pin on a circle around the group, with a dotted line to the
// room's real position.
function spiderMarkup(group, x, y, pinOf) {
  const n = group.items.length;
  // Pins hang above their tip (about 34 map units tall), so the circle of tips is centred a little below
  // the group: the pin bodies then ring the "N件" marker instead of covering it.
  // Clamp the fan centre inside BASE_VIEW so edge clusters (e.g. East Sully x=916) never clip outside the SVG.
  const radius = Math.max(46, n * 9);
  const cx = Math.min(Math.max(x, radius + 18), BASE_VIEW.width - radius - 18);
  const cy = Math.min(Math.max(y + 17, radius + 42), BASE_VIEW.height - radius - 12);
  const legs = [];
  const pins = [];
  group.items.forEach((item, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / n;
    const px = Math.round((cx + radius * Math.cos(angle)) * 10) / 10;
    const py = Math.round((cy + radius * Math.sin(angle)) * 10) / 10;
    legs.push(`<line class="spider-leg" x1="${px}" y1="${py}" x2="${item.anchor.x}" y2="${item.anchor.y}"/><circle class="spider-room" cx="${item.anchor.x}" cy="${item.anchor.y}" r="2.4"/>`);
    pins.push(pinOf(item, px, py));
  });
  return `<g class="map-spider" data-spider-pins>${legs.join('')}${pins.join('')}</g>`;
}

// For tests and the map wiring: the fanned-out pins of group `index` of the last rendered map.
export function clusterSpiderMarkup(index) {
  return spiderBuilders[index]?.() ?? '';
}

function artworkMarkup(anchors, worksByRoom, selectedId, routeWorkIds, viewedSet, labelBoxes = [], lang = getLang(), avoidBoxes = [], optionalWorkIds = null, roomsByNumber = null) {
  const routeOrder = new Map();
  if (Array.isArray(routeWorkIds)) {
    routeWorkIds.forEach((id, idx) => routeOrder.set(id, idx + 1));
  }
  const optionalOrder = new Map();
  if (Array.isArray(optionalWorkIds)) {
    optionalWorkIds.forEach((id, idx) => {
      if (!routeOrder.has(id)) optionalOrder.set(id, idx + 1);
    });
  }
  const hasExplicitPlan = Array.isArray(routeWorkIds) || Array.isArray(optionalWorkIds);
  const routeSet = Array.isArray(routeWorkIds) ? new Set(routeWorkIds) : null;
  const optionalSet = Array.isArray(optionalWorkIds) ? new Set(optionalOrder.keys()) : null;
  const combinedRouteIds = hasExplicitPlan
    ? [...(Array.isArray(routeWorkIds) ? routeWorkIds : []), ...optionalOrder.keys()]
    : routeWorkIds;
  const parts = [];
  const placedPinBoxes = [];
  const sortedEntries = [...worksByRoom.entries()].sort(([, a], [, b]) => {
    const aDest = a.some(w => w.id === selectedId) ? 3 : (routeSet && a.some(w => routeSet.has(w.id)) ? 2 : (optionalSet && a.some(w => optionalSet.has(w.id)) ? 1 : 0));
    const bDest = b.some(w => w.id === selectedId) ? 3 : (routeSet && b.some(w => routeSet.has(w.id)) ? 2 : (optionalSet && b.some(w => optionalSet.has(w.id)) ? 1 : 0));
    return bDest - aDest;
  });

  const items = [];
  for (const [roomNum, rawRoomWorks] of sortedEntries) {
    const anchor = anchors[roomNum];
    if (!anchor || !rawRoomWorks.length) continue;
    const roomWorks = hasExplicitPlan
      ? rawRoomWorks.filter(work => work.id === selectedId || routeSet?.has(work.id) || optionalSet?.has(work.id))
      : rawRoomWorks;
    if (!roomWorks.length) continue;
    const primary = pickPrimaryWork(roomWorks, selectedId, combinedRouteIds);
    const destination = primary.id === selectedId;
    const onMainRoute = !hasExplicitPlan || Boolean(routeSet && roomWorks.some(work => routeSet.has(work.id)));
    const onOptionalRoute = Boolean(optionalSet && roomWorks.some(work => optionalSet.has(work.id)));
    const onRoute = onMainRoute || onOptionalRoute;
    const isOptionalOnly = !onMainRoute && onOptionalRoute;
    const routeWorksInRoom = hasExplicitPlan
      ? roomWorks.filter(w => (routeSet?.has(w.id) || optionalSet?.has(w.id)))
      : roomWorks;
    const allViewed = viewedSet && routeWorksInRoom.length > 0 && routeWorksInRoom.every(w => viewedSet.has(w.id));
    const mainOrderNum = routeOrder.get(primary.id) || (routeWorksInRoom.find(w => routeOrder.has(w.id)) ? routeOrder.get(routeWorksInRoom.find(w => routeOrder.has(w.id)).id) : null);
    const optOrderNum = optionalOrder.get(primary.id) || (routeWorksInRoom.find(w => optionalOrder.has(w.id)) ? optionalOrder.get(routeWorksInRoom.find(w => optionalOrder.has(w.id)).id) : null);
    const orderLabel = mainOrderNum ? String(mainOrderNum) : (optOrderNum ? `+${optOrderNum}` : null);
    const kind = destination ? 'dest' : (onRoute && allViewed) ? 'viewed' : onRoute ? 'route' : 'catalog';
    if (kind === 'catalog') continue;
    items.push({roomNum, roomWorks, anchor, primary, destination, onRoute, isOptionalOnly, allViewed, orderLabel, kind});
  }

  // One room's pin (same look and rules as before, drawn PIN_SCALE times larger).
  const pinOf = (item, x, y, yielding = false, {dir = 'up', leader = null} = {}) => {
    const {roomWorks, primary, destination, onRoute, isOptionalOnly, allViewed, orderLabel, kind} = item;
    const count = roomWorks.length;
    const idsAttr = roomWorks.map(work => work.id).join(',');
    const extraLabel = count > 1 ? t('svg.pinExtra', {count: count - 1}, lang) : '';
    const statusLabel = destination
      ? t('svg.pinDestPrefix', null, lang)
      : allViewed
        ? t('svg.pinViewedPrefix', null, lang)
        : '';
    const extraFormatted = extraLabel ? (lang === 'ja' ? `（${extraLabel}）` : ` (${extraLabel})`) : '';
    const primaryTitle = localizeWork(primary, lang).title;
    const ariaLabel = t('svg.pinAria', {status: statusLabel, title: primaryTitle, extra: extraFormatted, room: primary.room}, lang);

    let shapeMarkup = '';
    let badgeX = 9;
    let badgeY = -20;

    if (destination) {
      const geom = dir === 'down'
        ? {
            path: 'M0 0 C-7.5 8.5 -11 14.5 -11 20.5 A11 11 0 1 0 11 20.5 C11 14.5 7.5 8.5 0 0 Z',
            cx: 0, cy: 20.5, tx: 0, ty: 23.5, hx: 0, hy: 14, bx: 11, by: 29
          }
        : dir === 'right'
          ? {
              path: 'M0 0 C8.5 -7.5 14.5 -11 20.5 -11 A11 11 0 1 1 20.5 11 C14.5 11 8.5 7.5 0 0 Z',
              cx: 20.5, cy: 0, tx: 20.5, ty: 3, hx: 14, hy: 0, bx: 29, by: -11
            }
          : dir === 'left'
            ? {
                path: 'M0 0 C-8.5 -7.5 -14.5 -11 -20.5 -11 A11 11 0 1 0 -20.5 11 C-14.5 11 -8.5 7.5 0 0 Z',
                cx: -20.5, cy: 0, tx: -20.5, ty: 3, hx: -14, hy: 0, bx: -29, by: -11
              }
            : {
                path: 'M0 0 C-7.5 -8.5 -11 -14.5 -11 -20.5 A11 11 0 1 1 11 -20.5 C11 -14.5 7.5 -8.5 0 0 Z',
                cx: 0, cy: -20.5, tx: 0, ty: -17.5, hx: 0, hy: -10, bx: 11, by: -29
              };
      shapeMarkup = `
        ${leader ? '' : '<circle class="destination-pulse" cx="0" cy="0" r="10.5"/><circle class="dest-anchor-dot" cx="0" cy="0" r="2.6"/>'}
        <circle class="artwork-hit" cx="${geom.hx}" cy="${geom.hy}" r="18"/>
        <path class="artwork-pin pin-drop pin-dest" d="${geom.path}"/>
        <circle class="artwork-pin-core" cx="${geom.cx}" cy="${geom.cy}" r="5.5"/>
        <text class="pin-glyph pin-glyph-dest" x="${geom.tx}" y="${geom.ty}" text-anchor="middle">${orderLabel ? orderLabel : '★'}</text>
      `;
      badgeX = geom.bx;
      badgeY = geom.by;
    } else if (onRoute && allViewed) {
      shapeMarkup = `
        <circle class="artwork-hit" cx="0" cy="-6" r="16"/>
        <circle class="artwork-pin pin-viewed" cx="0" cy="-6" r="9.5"/>
        <circle class="artwork-pin-core pin-core-viewed" cx="0" cy="-6" r="2.2"/>
        <path class="pin-check" d="M-4 -6 L-1.2 -3.2 L4.4 -9"/>
      `;
      badgeX = 9;
      badgeY = -14;
    } else if (onRoute) {
      shapeMarkup = `
        <circle class="artwork-hit" cx="0" cy="-8" r="16"/>
        <path class="artwork-pin pin-drop ${isOptionalOnly ? 'pin-optional' : 'pin-route'}" d="M0 0 C-6.2 -7 -9.2 -12 -9.2 -17 A9.2 9.2 0 1 1 9.2 -17 C9.2 -12 6.2 -7 0 0 Z"/>
        <circle class="artwork-pin-core" cx="0" cy="-17" r="4.8"/>
        <text class="pin-glyph ${isOptionalOnly ? 'pin-glyph-optional' : ''}" x="0" y="-14.4" text-anchor="middle">${orderLabel ?? '●'}</text>
      `;
      badgeX = 9.5;
      badgeY = -24;
    } else {
      shapeMarkup = `
        <circle class="artwork-hit" cx="0" cy="0" r="14"/>
        <circle class="artwork-pin pin-catalog" cx="0" cy="0" r="5"/>
        <circle class="artwork-pin-core" cx="0" cy="0" r="1.8"/>
      `;
      badgeX = 5.8;
      badgeY = -5.8;
    }

    const countBadge = count > 1
      ? `<circle class="artwork-count-bg" cx="${badgeX}" cy="${badgeY}" r="5.8"/><text class="artwork-count-text" x="${badgeX}" y="${badgeY + 2.5}" text-anchor="middle">${count}</text>`
      : '';

    const stateClasses = [
      'artwork-marker',
      destination ? 'is-selected is-destination' : '',
      onRoute ? (isOptionalOnly ? 'is-route-work is-optional-work' : 'is-route-work') : 'is-catalog-work',
      allViewed ? 'is-viewed' : '',
      yielding ? 'is-route-yielding' : ''
    ].filter(Boolean).join(' ');

    const anchorX = leader ? leader.fromX : x;
    const anchorY = leader ? leader.fromY : y;
    const leaderMarkup = destination && leader
      ? `<g class="dest-leader" aria-hidden="true"><line class="dest-leader-casing" x1="${anchorX}" y1="${anchorY}" x2="${x}" y2="${y}"/><line class="dest-leader-line" x1="${anchorX}" y1="${anchorY}" x2="${x}" y2="${y}"/><circle class="destination-pulse" cx="${anchorX}" cy="${anchorY}" r="11"/><circle class="dest-anchor-dot" cx="${anchorX}" cy="${anchorY}" r="3.4"/></g>`
      : '';
    const dirAttr = destination ? ` data-pin-dir="${dir}" data-pin-anchor="${anchorX},${anchorY}"` : '';

    return `${leaderMarkup}<g class="${stateClasses}" transform="translate(${x} ${y}) scale(${PIN_SCALE})" data-pin-kind="${kind}" data-pin-pos="${x},${y}"${dirAttr} data-map-work="${escapeHtml(primary.id)}" data-room-works="${escapeHtml(idsAttr)}" tabindex="0" role="button" aria-label="${escapeHtml(ariaLabel)}">${shapeMarkup}${countBadge}</g>`;
  };

  const overlapsRoute = box => avoidBoxes.some(ab => boxesOverlap(box, ab, 1.5));
  const placedMarkers = [];
  spiderBuilders = [];
  for (const group of clusterPinItems(items, CLUSTER_DISTANCE)) {
    if (group.items.length > 1) {
      const pos = labelBoxes.length
        ? resolveNonOverlappingPinPos(group.cx, group.cy, 'cluster', labelBoxes, placedPinBoxes)
        : {x: group.cx, y: group.cy, box: markerBoxAt(group.cx, group.cy, 'cluster')};
      placedPinBoxes.push(pos.box);
      const index = spiderBuilders.length;
      spiderBuilders.push(() => spiderMarkup(group, pos.x, pos.y, pinOf));
      const zOrder = group.items.some(item => item.kind === 'route' || item.kind === 'viewed') ? 2 : 1;
      placedMarkers.push({zOrder, markup: clusterMarkup(group, index, pos.x, pos.y, lang, overlapsRoute(pos.box))});
      continue;
    }
    const item = group.items[0];
    const pos = item.destination
      ? (labelBoxes.length
          ? resolveDestinationPinPos(item.anchor.x, item.anchor.y, roomsByNumber?.get(item.roomNum) ?? null, labelBoxes, placedPinBoxes)
          : {x: item.anchor.x, y: item.anchor.y, dir: 'up', leader: null, box: markerBoxAt(item.anchor.x, item.anchor.y, 'dest', 'up')})
      : (labelBoxes.length
          ? resolveNonOverlappingPinPos(item.anchor.x, item.anchor.y, item.kind, labelBoxes, placedPinBoxes)
          : {x: item.anchor.x, y: item.anchor.y, box: markerBoxAt(item.anchor.x, item.anchor.y, item.kind)});
    placedPinBoxes.push(pos.box);
    const zOrder = item.destination ? 3 : item.onRoute ? 2 : 1;
    const yielding = !item.destination && overlapsRoute(pos.box);
    placedMarkers.push({zOrder, markup: pinOf(item, pos.x, pos.y, yielding, {dir: pos.dir || 'up', leader: pos.leader || null})});
  }
  placedMarkers.sort((a, b) => a.zOrder - b.zOrder);
  for (const m of placedMarkers) parts.push(m.markup);
  return parts.join('');
}

const ALWAYS_VISIBLE_FACILITY_TYPES = new Set([
  'elevator',
  'escalator',
  'stairs-up',
  'stairs-down',
  'stairs-both',
  'stairs'
]);

function facilityBadgeGraphic(type) {
  switch (type) {
    case 'elevator':
      return `<rect class="fac-badge-bg fac-bg-elevator" x="-6.6" y="-6.2" width="13.2" height="12.4" rx="2.6"/><text class="fac-glyph-code" x="0" y="2.5" text-anchor="middle">EV</text>`;
    case 'escalator':
      return `<rect class="fac-badge-bg fac-bg-escalator" x="-7.6" y="-5.6" width="15.2" height="11.2" rx="5.6"/><text class="fac-glyph-code" x="0" y="2.5" text-anchor="middle">ES</text>`;
    case 'stairs-up':
      return `<path class="fac-badge-bg fac-bg-stairs-up" d="M0 -7.8 L6.6 -1.4 L6.6 5.0 Q6.6 6.4 5.2 6.4 L-5.2 6.4 Q-6.6 6.4 -6.6 5.0 L-6.6 -1.4 Z"/><path class="fac-glyph-fill" d="M0 -3.9 L3.7 0.7 H1.4 V4.0 H-1.4 V0.7 H-3.7 Z"/>`;
    case 'stairs-down':
      return `<path class="fac-badge-bg fac-bg-stairs-down" d="M-5.2 -6.4 L5.2 -6.4 Q6.6 -6.4 6.6 -5.0 L6.6 1.4 L0 7.8 L-6.6 1.4 L-6.6 -5.0 Q-6.6 -6.4 -5.2 -6.4 Z"/><path class="fac-glyph-fill" d="M0 3.9 L3.7 -0.7 H1.4 V-4.0 H-1.4 V-0.7 H-3.7 Z"/>`;
    case 'stairs-both':
      return `<rect class="fac-badge-bg fac-bg-stairs-both" x="-5.8" y="-7.4" width="11.6" height="14.8" rx="5.8"/><line class="fac-both-divider" x1="-5.2" y1="0" x2="5.2" y2="0"/><path class="fac-glyph-fill" d="M0 -5.6 L3.1 -1.5 H-3.1 Z M0 5.6 L3.1 1.5 H-3.1 Z"/>`;
    case 'stairs':
      return `<circle class="fac-badge-bg fac-bg-stairs" r="6.0"/><path class="fac-glyph-stroke" d="M-3.5 3.0h2.1V1h2.1v-2.0h2.1V-3.0h0.9"/>`;
    case 'wc':
      return `<circle class="fac-badge-bg fac-bg-wc" r="6.3"/><circle class="fac-glyph-fill" cx="-2.1" cy="-2.4" r="1.05"/><path class="fac-glyph-stroke" d="M-2.1 -0.8v3.9M-3.3 0.7h2.4"/><circle class="fac-glyph-fill" cx="2.1" cy="-2.4" r="1.05"/><path class="fac-glyph-stroke" d="M2.1 -0.8l-1.3 2.7h2.6l-1.3-2.7M2.1 1.9v1.3"/>`;
    case 'information':
      return `<circle class="fac-badge-bg fac-bg-information" r="6.3"/><circle class="fac-glyph-fill" cx="0" cy="-2.4" r="1.05"/><path class="fac-glyph-stroke" d="M0 -0.4v3.4M-1.2 3h2.4"/>`;
    case 'ticket':
      return `<circle class="fac-badge-bg fac-bg-ticket" r="6.3"/><text class="fac-glyph-letter" x="0" y="2.8" text-anchor="middle">T</text>`;
    case 'shop':
      return `<circle class="fac-badge-bg fac-bg-shop" r="6.3"/><text class="fac-glyph-letter" x="0" y="2.8" text-anchor="middle">S</text>`;
    case 'metro':
      return `<circle class="fac-badge-bg fac-bg-metro" r="6.3"/><text class="fac-glyph-letter" x="0" y="2.8" text-anchor="middle">M</text>`;
    case 'parking':
      return `<circle class="fac-badge-bg fac-bg-parking" r="6.3"/><text class="fac-glyph-letter" x="0" y="2.8" text-anchor="middle">P</text>`;
    case 'cafe':
      return `<circle class="fac-badge-bg fac-bg-cafe" r="6.3"/><path class="fac-glyph-stroke" d="M-3.2-1.8h4.8v2.8a2.2 2.2 0 0 1-2.2 2.2h-.4a2.2 2.2 0 0 1-2.2-2.2v-2.8Zm4.8.5h1.1a1.1 1.1 0 0 1 0 2.2h-1.1"/>`;
    default:
      return `<circle class="fac-badge-bg fac-bg-${escapeHtml(type)}" r="6.3"/><circle class="fac-glyph-fill" r="2"/>`;
  }
}

function facilityIconMarkup(item, facilityFilter, lang = getLang(), {tourVerticalPickup = false} = {}) {
  const isPicked = (facilityFilter === 'wc' && item.type === 'wc') || (facilityFilter === 'cafe' && item.type === 'cafe');
  const isAlwaysVisible = ALWAYS_VISIBLE_FACILITY_TYPES.has(item.type);
  const isDimmed = !tourVerticalPickup && facilityFilter && facilityFilter !== 'none' && !isPicked && !isAlwaysVisible;
  const scale = tourVerticalPickup ? 1.62 : (isPicked ? 1.42 : 1);
  const common = `transform="translate(${item.x} ${item.y}) scale(${scale})"`;
  const pickRing = isPicked ? `<circle class="facility-pick-bg pick-${escapeHtml(item.type)}" r="8.6"/>` : '';
  const tourPulseMarkup = tourVerticalPickup
    ? `<circle class="tour-vertical-pulse-ring is-outer pick-${escapeHtml(item.type)}" r="9.2"/><circle class="tour-vertical-pulse-ring is-inner pick-${escapeHtml(item.type)}" r="9.2"/>`
    : '';
  const labels = {
    wc: t('svg.fac.wc', null, lang),
    elevator: t('svg.fac.elevator', null, lang),
    stairs: t('svg.fac.stairs', null, lang),
    'stairs-down': t('svg.fac.stairs-down', null, lang),
    'stairs-up': t('svg.fac.stairs-up', null, lang),
    'stairs-both': t('svg.fac.stairs-both', null, lang),
    escalator: t('svg.fac.escalator', null, lang),
    information: t('svg.fac.information', null, lang),
    ticket: t('svg.fac.ticketAria', null, lang),
    shop: t('svg.fac.shop', null, lang),
    metro: t('svg.fac.metro', null, lang),
    parking: t('svg.fac.parking', null, lang),
    cafe: (lang === 'ja' ? item.label : null) || t('svg.fac.cafe', null, lang)
  };
  const ariaLabel = labels[item.type] || item.label || item.type;
  const linkAttr = item.linkId ? ` data-vertical-link="${escapeHtml(item.linkId)}"` : '';
  const pickupAttr = tourVerticalPickup ? ' data-tour-vertical-pickup="true"' : '';
  const badgeBody = tourVerticalPickup
    ? `<g class="tour-vertical-badge-motion">${facilityBadgeGraphic(item.type)}</g>`
    : facilityBadgeGraphic(item.type);
  return `<g class="facility facility-badge facility-${escapeHtml(item.type)} ${isPicked ? 'is-picked' : ''} ${tourVerticalPickup ? 'is-tour-vertical-pickup' : ''} ${isDimmed ? 'is-dimmed' : ''}" ${common} data-facility-type="${escapeHtml(item.type)}"${linkAttr}${pickupAttr} aria-label="${escapeHtml(ariaLabel)}">${tourPulseMarkup}${pickRing}${badgeBody}</g>`;
}

function pickVerticalAccessFacilities(facilities, floor, navigation) {
  const picked = new Set();
  const usedTargets = [];
  for (const tr of navigation?.transitions || []) {
    if (tr?.kind !== 'elevator' && tr?.kind !== 'escalator') continue;
    if (tr?.from?.floor === floor) {
      usedTargets.push({kind: tr.kind, facilityId: tr.facilityId || null, x: tr.from.x, y: tr.from.y});
    }
    if (tr?.to?.floor === floor) {
      usedTargets.push({kind: tr.kind, facilityId: tr.facilityId || null, x: tr.to.x, y: tr.to.y});
    }
  }
  if (!usedTargets.length) return picked;

  for (const target of usedTargets) {
    let matched = false;
    if (target.facilityId) {
      for (const item of facilities || []) {
        if (item.type === target.kind && item.linkId === target.facilityId) {
          picked.add(item);
          matched = true;
        }
      }
    }
    if (matched) continue;
    let best = null;
    let bestDist = Infinity;
    for (const item of facilities || []) {
      if (item.type !== target.kind) continue;
      const dist = Math.hypot(item.x - target.x, item.y - target.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = item;
      }
    }
    if (best && bestDist <= 20) {
      picked.add(best);
    }
  }
  return picked;
}

const round1 = value => Math.round(value * 10) / 10;

function simplifyOrthogonalPoints(pts) {
  const out = [];
  for (const pt of pts) {
    const p = [round1(pt[0]), round1(pt[1])];
    const prev = out.at(-1);
    if (prev && prev[0] === p[0] && prev[1] === p[1]) continue;
    if (out.length >= 2) {
      const a = out[out.length - 2];
      const b = out[out.length - 1];
      const sameX = a[0] === b[0] && b[0] === p[0];
      const sameY = a[1] === b[1] && b[1] === p[1];
      if (sameX || sameY) {
        out[out.length - 1] = p;
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

export function orthogonalizePoints(points) {
  if (!Array.isArray(points) || points.length < 2) return Array.isArray(points) ? points : [];
  const raw = [];
  for (const pt of points) {
    const p = [round1(pt[0]), round1(pt[1])];
    const prev = raw.at(-1);
    if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) raw.push(p);
  }
  if (raw.length < 2) return raw;

  const ortho = [raw[0]];
  let prevDir = null;
  for (let i = 0; i < raw.length - 1; i += 1) {
    const [x1, y1] = ortho.at(-1);
    const [x2, y2] = raw[i + 1];
    const dx = x2 - x1;
    const dy = y2 - y1;
    if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) continue;
    if (Math.abs(dx) < 0.05) {
      ortho.push([x1, y2]);
      prevDir = 'V';
    } else if (Math.abs(dy) < 0.05) {
      ortho.push([x2, y1]);
      prevDir = 'H';
    } else {
      let horizontalFirst;
      if (prevDir === 'H') {
        horizontalFirst = true;
      } else if (prevDir === 'V') {
        horizontalFirst = false;
      } else if (i + 2 < raw.length) {
        const nextDx = Math.abs(raw[i + 2][0] - x2);
        const nextDy = Math.abs(raw[i + 2][1] - y2);
        // End moving in the same axis as the following segment to minimize turns.
        horizontalFirst = nextDy >= nextDx;
      } else {
        horizontalFirst = Math.abs(dx) >= Math.abs(dy);
      }
      if (horizontalFirst) {
        ortho.push([x2, y1], [x2, y2]);
        prevDir = 'V';
      } else {
        ortho.push([x1, y2], [x2, y2]);
        prevDir = 'H';
      }
    }
  }

  let cleaned = simplifyOrthogonalPoints(ortho);
  const MICRO_JOG = 7;
  for (let pass = 0; pass < 4; pass += 1) {
    let changed = false;
    for (let i = 0; i <= cleaned.length - 4; i += 1) {
      const a = cleaned[i];
      const b = cleaned[i + 1];
      const c = cleaned[i + 2];
      const d = cleaned[i + 3];
      const abH = a[1] === b[1] && a[0] !== b[0];
      const bcV = b[0] === c[0] && b[1] !== c[1];
      const cdH = c[1] === d[1] && c[0] !== d[0];
      const abV = a[0] === b[0] && a[1] !== b[1];
      const bcH = b[1] === c[1] && b[0] !== c[0];
      const cdV = c[0] === d[0] && c[1] !== d[1];
      // Smooth tiny perpendicular corridor jitters while keeping exact start/end anchors.
      if (abH && bcV && cdH && Math.abs(c[1] - b[1]) <= MICRO_JOG && Math.sign(b[0] - a[0]) === Math.sign(d[0] - c[0])) {
        if (i > 0 && i + 3 < cleaned.length - 1) {
          const targetY = Math.abs(d[0] - c[0]) >= Math.abs(b[0] - a[0]) ? c[1] : a[1];
          cleaned[i][1] = targetY;
          cleaned[i + 1][1] = targetY;
          cleaned[i + 2][1] = targetY;
          cleaned[i + 3][1] = targetY;
          changed = true;
          break;
        }
      } else if (abV && bcH && cdV && Math.abs(c[0] - b[0]) <= MICRO_JOG && Math.sign(b[1] - a[1]) === Math.sign(d[1] - c[1])) {
        if (i > 0 && i + 3 < cleaned.length - 1) {
          const targetX = Math.abs(d[1] - c[1]) >= Math.abs(b[1] - a[1]) ? c[0] : a[0];
          cleaned[i][0] = targetX;
          cleaned[i + 1][0] = targetX;
          cleaned[i + 2][0] = targetX;
          cleaned[i + 3][0] = targetX;
          changed = true;
          break;
        }
      }
    }
    cleaned = simplifyOrthogonalPoints(cleaned);
    if (!changed) break;
  }

  // Final pass guaranteeing every consecutive edge is strictly horizontal or vertical.
  const strict = [cleaned[0]];
  for (let i = 1; i < cleaned.length; i += 1) {
    const [x1, y1] = strict.at(-1);
    const [x2, y2] = cleaned[i];
    if (x1 !== x2 && y1 !== y2) strict.push([x2, y1]);
    strict.push([x2, y2]);
  }
  return simplifyOrthogonalPoints(strict);
}

const orthogonalizeSegments = (segments, floor) => (segments ?? [])
  .filter(segment => segment.floor === floor)
  .map(segment => ({...segment, points: orthogonalizePoints(segment.points)}))
  .filter(segment => segment.points.length >= 2);

const polylineMarkup = (segments, floor, className) => segments
  .filter(segment => segment.floor === floor)
  .map(segment => `<polyline class="${className}" points="${segment.points.map(point => point.join(',')).join(' ')}"/>`)
  .join('');

function sampleActiveRouteBoxes(segments, floor) {
  const boxes = [];
  for (const seg of (segments ?? []).filter(s => s.floor === floor)) {
    const pts = seg.points || [];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[i + 1];
      const len = Math.hypot(x2 - x1, y2 - y1);
      const steps = Math.max(1, Math.ceil(len / 10));
      for (let s = 0; s <= steps; s += 1) {
        const tVal = s / steps;
        const x = x1 + (x2 - x1) * tVal;
        const y = y1 + (y2 - y1) * tVal;
        boxes.push({x0: x - 5, y0: y - 5, x1: x + 5, y1: y + 5});
      }
    }
  }
  return boxes;
}

function routeDirectionArrowsMarkup(segments, floor) {
  const arrows = [];
  for (const seg of (segments ?? []).filter(s => s.floor === floor)) {
    const pts = seg.points || [];
    if (pts.length < 2) continue;
    const subSegs = [];
    let totalLen = 0;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[i + 1];
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 1) continue;
      subSegs.push({x1, y1, x2, y2, len, start: totalLen});
      totalLen += len;
    }
    if (totalLen < 14) continue;
    const count = totalLen < 75 ? 1 : Math.min(4, Math.floor(totalLen / 60));
    for (let k = 1; k <= count; k += 1) {
      const target = (totalLen * k) / (count + 1);
      const hit = subSegs.find(s => target >= s.start && target <= s.start + s.len) || subSegs[subSegs.length - 1];
      const ratio = (target - hit.start) / hit.len;
      const x = Math.round((hit.x1 + (hit.x2 - hit.x1) * ratio) * 10) / 10;
      const y = Math.round((hit.y1 + (hit.y2 - hit.y1) * ratio) * 10) / 10;
      const deg = Math.round(Math.atan2(hit.y2 - hit.y1, hit.x2 - hit.x1) * 1800 / Math.PI) / 10;
      arrows.push(`<g transform="translate(${x} ${y}) rotate(${deg})"><path class="route-dir-arrow callout-body" d="M-4.6 -3.8 L5 0 L-4.6 3.8 L-2.2 0 Z"/></g>`);
    }
  }
  return arrows.join('');
}

function estimatePillWidth(text, minWidth = 44) {
  const charsWidth = [...String(text ?? '')].reduce((w, ch) => w + (/[ -~]/.test(ch) ? 6.2 : 10.2), 18);
  return Math.max(minWidth, Math.ceil(charsWidth));
}

function resolveCalloutPillPos(candidates, width, height, obstacles) {
  let best = null;
  for (const [cx, cy, prefPen = 0] of candidates) {
    const rx = Math.round(cx * 10) / 10;
    const ry = Math.round(cy * 10) / 10;
    const box = {x0: rx - width / 2, y0: ry - height / 2, x1: rx + width / 2, y1: ry + height / 2};
    let score = prefPen;
    if (box.x0 < 6 || box.x1 > BASE_VIEW.width - 6 || box.y0 < 6 || box.y1 > BASE_VIEW.height - 6) {
      score += 5000;
    }
    for (const ob of obstacles) {
      if (boxesOverlap(box, ob.box, ob.pad ?? 1.5)) {
        score += ob.weight + overlapArea(box, ob.box) * (ob.weight / 15);
      }
    }
    if (!best || score < best.score) {
      best = {cx: rx, cy: ry, box, score};
      if (score === prefPen) break;
    }
  }
  return best;
}

function routeLayerMarkup(floor, navigation, roomLabelBoxes = [], lang = getLang(), {highlightVerticalAccess = false} = {}) {
  if (!navigation) return {passedMarkup: '', activeMarkup: '', calloutsMarkup: '', avoidBoxes: []};
  const passedSegments = orthogonalizeSegments(navigation.passedSegments, floor);
  const activeSegments = orthogonalizeSegments(navigation.remainingSegments, floor);
  const passedCasing = navigation.complete ? polylineMarkup(passedSegments, floor, 'route-passed-complete-casing') : '';
  const passed = polylineMarkup(passedSegments, floor, 'route-passed');
  const activeCasing = polylineMarkup(activeSegments, floor, 'route-active-casing');
  const active = polylineMarkup(activeSegments, floor, 'route-active');
  const dirArrows = routeDirectionArrowsMarkup(activeSegments, floor);
  const activeRouteBoxes = sampleActiveRouteBoxes(activeSegments, floor);

  const hudBox = {x0: 10, y0: 10, x1: 204, y1: 440};
  const baseObstacles = [
    {box: hudBox, weight: 800, pad: 2},
    ...roomLabelBoxes.map(box => ({box, weight: 420, pad: 1.5})),
    ...activeRouteBoxes.map(box => ({box, weight: 280, pad: 1}))
  ];
  const placedCalloutBoxes = [];

  const hasCurrent = navigation.currentNode?.floor === floor;
  const currentDotBox = hasCurrent
    ? {
        x0: navigation.currentNode.x - 11,
        y0: navigation.currentNode.y - 11,
        x1: navigation.currentNode.x + 11,
        y1: navigation.currentNode.y + 11
      }
    : null;

  const transitions = (navigation.transitions ?? []).flatMap(transition => {
    if (transition.from.floor !== floor && transition.to.floor !== floor) return [];
    const leaving = transition.from.floor === floor;
    const node = leaving ? transition.from : transition.to;
    const direction = transition.to.floor > transition.from.floor ? '↑' : '↓';
    const fullLabel = leaving ? transition.message : t('svg.arrivedVia', {facility: transition.facilityName}, lang);
    const shortTarget = floorName(transition.to.floor, lang);
    const kindPrefix = transition.kind === 'elevator' ? 'EV ' : '';
    const dotBox = {x0: node.x - 11.5, y0: node.y - 11.5, x1: node.x + 11.5, y1: node.y + 11.5};
    placedCalloutBoxes.push(dotBox);

    let pillMarkup = '';
    if (leaving) {
      const labelText = t('svg.toFloorPill', {dir: direction, prefix: kindPrefix, floor: shortTarget}, lang);
      const pillW = estimatePillWidth(labelText, 64);
      const pillH = 20;
      const obstacles = [
        ...baseObstacles,
        ...(currentDotBox ? [{box: currentDotBox, weight: 1000, pad: 2}] : []),
        ...placedCalloutBoxes.map(box => ({box, weight: 1400, pad: 2}))
      ];
      const candidates = [
        [node.x + 14 + pillW / 2, node.y, 0],
        [node.x - 14 - pillW / 2, node.y, 4],
        [node.x, node.y - 23, 10],
        [node.x, node.y + 23, 12],
        [node.x + 12 + pillW / 2, node.y - 17, 16],
        [node.x - 12 - pillW / 2, node.y - 17, 18],
        [node.x + 12 + pillW / 2, node.y + 17, 20],
        [node.x - 12 - pillW / 2, node.y + 17, 22]
      ];
      const placed = resolveCalloutPillPos(candidates, pillW, pillH, obstacles);
      placedCalloutBoxes.push(placed.box);
      const dx = Math.round((placed.cx - node.x) * 10) / 10;
      const dy = Math.round((placed.cy - node.y) * 10) / 10;
      const boxAttr = `${Math.round(placed.box.x0 * 10) / 10},${Math.round(placed.box.y0 * 10) / 10},${Math.round(placed.box.x1 * 10) / 10},${Math.round(placed.box.y1 * 10) / 10}`;
      pillMarkup = `<line class="callout-stem" x1="0" y1="0" x2="${dx}" y2="${dy}"/><g class="transition-pill" data-callout-kind="transition" data-callout-box="${boxAttr}" transform="translate(${dx} ${dy})"><rect x="${-pillW / 2}" y="${-pillH / 2}" width="${pillW}" height="${pillH}" rx="${pillH / 2}"/><text class="transition-label" x="0" y="3.5" text-anchor="middle">${escapeHtml(labelText)}</text></g>`;
    }
    const pulseRings = highlightVerticalAccess
      ? `<circle class="tour-transition-pulse-ring is-outer" r="12.5"/><circle class="tour-transition-pulse-ring is-inner" r="12.5"/>`
      : '';
    return [`<g class="floor-transition ${leaving ? 'is-leaving' : 'is-arriving'}${highlightVerticalAccess ? ' is-tour-highlight' : ''}" transform="translate(${node.x} ${node.y})" aria-label="${escapeHtml(fullLabel)}"><g class="callout-body">${pulseRings}${pillMarkup}<circle r="10.5"/><text class="transition-arrow" x="0" y="4" text-anchor="middle">${direction}</text></g></g>`];
  }).join('');

  const currentLabel = navigation.locationMethod === 'selection'
    ? t('svg.locSelection', null, lang)
    : ['audio', 'manual'].includes(navigation.locationMethod)
      ? t('svg.locEstimated', null, lang)
      : t('svg.locLastConfirmed', null, lang);
  const shortCurrent = navigation.locationMethod === 'selection'
    ? t('svg.shortStart', null, lang)
    : t('svg.shortHere', null, lang);
  let current = '';
  if (hasCurrent) {
    const cx = navigation.currentNode.x;
    const cy = navigation.currentNode.y;
    placedCalloutBoxes.push(currentDotBox);

    // Detect initial outgoing direction of the active route so the "現在地" pill prefers the opposite side.
    let dirX = 0;
    let dirY = 0;
    const firstPts = activeSegments[0]?.points;
    if (firstPts && firstPts.length >= 2) {
      for (let i = 1; i < firstPts.length; i += 1) {
        const vx = firstPts[i][0] - firstPts[0][0];
        const vy = firstPts[i][1] - firstPts[0][1];
        const len = Math.hypot(vx, vy);
        if (len >= 4) {
          dirX = vx / len;
          dirY = vy / len;
          break;
        }
      }
    }

    const pillW = estimatePillWidth(shortCurrent, 38);
    const pillH = 17;
    const rawDirs = [
      [0, 22, 0],
      [-13 - pillW / 2, 0, 4],
      [13 + pillW / 2, 0, 4],
      [0, -22, 6],
      [-11 - pillW / 2, 16, 12],
      [11 + pillW / 2, 16, 12],
      [-11 - pillW / 2, -16, 14],
      [11 + pillW / 2, -16, 14]
    ];
    const candidates = rawDirs.map(([ox, oy, basePen]) => {
      const len = Math.hypot(ox, oy) || 1;
      const align = (ox / len) * dirX + (oy / len) * dirY;
      const dirPen = align > 0.25 ? 70 * align : align < -0.25 ? -6 : 0;
      return [cx + ox, cy + oy, basePen + dirPen];
    });
    const obstacles = [
      ...baseObstacles,
      ...placedCalloutBoxes.map(box => ({box, weight: 1500, pad: 2}))
    ];
    const placed = resolveCalloutPillPos(candidates, pillW, pillH, obstacles);
    placedCalloutBoxes.push(placed.box);
    const dx = Math.round((placed.cx - cx) * 10) / 10;
    const dy = Math.round((placed.cy - cy) * 10) / 10;
    const boxAttr = `${Math.round(placed.box.x0 * 10) / 10},${Math.round(placed.box.y0 * 10) / 10},${Math.round(placed.box.x1 * 10) / 10},${Math.round(placed.box.y1 * 10) / 10}`;
    current = `<g class="current-location" transform="translate(${cx} ${cy})" aria-label="${escapeHtml(currentLabel)}"><g class="callout-body"><line class="callout-stem" x1="0" y1="0" x2="${dx}" y2="${dy}"/><circle class="current-halo" r="9"/><circle class="current-dot" r="4.3"/><g class="current-pill" data-callout-kind="current" data-callout-box="${boxAttr}" transform="translate(${dx} ${dy})"><rect x="${-pillW / 2}" y="${-pillH / 2}" width="${pillW}" height="${pillH}" rx="${pillH / 2}"/><text x="0" y="3.5" text-anchor="middle">${escapeHtml(shortCurrent)}</text></g></g></g>`;
  }

  const destination = navigation.destinationNode?.floor === floor
    ? `<g class="route-destination" transform="translate(${navigation.destinationNode.x} ${navigation.destinationNode.y})" aria-label="${escapeHtml(t('svg.nextWorkAria', null, lang))}"></g>`
    : '';
  const passedTransitions = (navigation.passedTransitions ?? [])
    .flatMap(transition => [transition.from, transition.to]
      .filter(node => node.floor === floor)
      .map(node => `<g class="passed-floor-transition" transform="translate(${node.x} ${node.y})"><circle r="9"/><path d="M-3 0h6"/></g>`))
    .join('');

  return {
    passedMarkup: `<g class="route-lines">${passedCasing}${passed}</g>${passedTransitions}`,
    activeMarkup: `<g class="route-lines-active">${activeCasing}${active}${dirArrows}</g>`,
    calloutsMarkup: `${transitions}${current}${destination}`,
    avoidBoxes: [...placedCalloutBoxes, ...activeRouteBoxes]
  };
}

function wrapHudText(text, maxChars = 14) {
  const str = String(text ?? '').trim();
  if (!str) return [];
  if (str.length <= maxChars) return [str];
  const lines = [];
  let rest = str;
  while (rest.length > maxChars) {
    let split = -1;
    for (let i = maxChars; i >= Math.floor(maxChars * 0.5); i -= 1) {
      if ('・（ '.includes(rest[i])) {
        split = rest[i] === '（' ? i : i + 1;
        break;
      }
    }
    if (split <= 0) split = maxChars;
    lines.push(rest.slice(0, split).trim());
    rest = rest.slice(split).trim();
  }
  if (rest) lines.push(rest);
  return lines;
}

function mapHudMarkup({floorLabel, continuationFloors, routeTargetNumber = null, hasConstruction = false, hasRestArea = false, hasExhibition = false, facilityTypes = [], lang = getLang()}) {
  const x = 12;
  const y = 12;
  const width = 188;
  const padX = x + 11;
  const contText = continuationFloors.length
    ? t('svg.continuation', {floors: continuationFloors.map(f => floorName(f, lang)).join(t('svg.roomJoin', null, lang))}, lang)
    : '';
  const contLines = contText ? wrapHudText(contText, lang === 'ja' ? 14 : 22) : [];
  const routeTargetLabel = Number.isInteger(routeTargetNumber) && routeTargetNumber > 0
    ? t('svg.hudToWork', {number: routeTargetNumber}, lang)
    : t('svg.hudNext', null, lang);

  let cursorY = y + 36;
  const parts = [];
  parts.push(`<text class="hud-floor" x="${padX}" y="${cursorY}">${escapeHtml(floorLabel)}</text>`);
  cursorY += 16;

  if (contLines.length) {
    for (const line of contLines) {
      parts.push(`<text class="hud-continuation" x="${padX}" y="${cursorY}">${escapeHtml(line)}</text>`);
      cursorY += 14;
    }
  }

  cursorY += 2;
  parts.push(`<line class="hud-divider" x1="${padX}" y1="${cursorY}" x2="${x + width - 11}" y2="${cursorY}"/>`);
  cursorY += 16;

  const col1 = padX;
  const col2 = x + 98;
  const extraItems = [];
  if (hasConstruction) extraItems.push({cls: 'hud-swatch-construction', label: t('svg.hudConstruction', null, lang)});
  if (hasRestArea) extraItems.push({cls: 'hud-swatch-rest', label: t('svg.hudRest', null, lang)});
  if (hasExhibition) extraItems.push({cls: 'hud-swatch-exhibition', label: t('svg.hudExhibition', null, lang)});
  const extraRight = extraItems[0]
    ? `<rect class="${extraItems[0].cls}" x="${col2}" y="${cursorY + 10}" width="16" height="10" rx="2.5"/><text class="hud-legend-text" x="${col2 + 22}" y="${cursorY + 19}">${escapeHtml(extraItems[0].label)}</text>`
    : '';
  const extraRow = extraItems.slice(1, 3).map((item, index) => {
    const xPos = index === 0 ? col1 : col2;
    return `<rect class="${item.cls}" x="${xPos}" y="${cursorY + 29}" width="16" height="10" rx="2.5"/><text class="hud-legend-text" x="${xPos + 22}" y="${cursorY + 38}">${escapeHtml(item.label)}</text>`;
  }).join('');
  let bottomY = cursorY + (extraItems.length > 1 ? 38 : 19);

  const facLegendSpecs = [
    {type: 'elevator', label: t('svg.fac.elevator', null, lang)},
    {type: 'escalator', label: t('svg.fac.escalator', null, lang)},
    {type: 'stairs-up', label: t('svg.fac.stairs-up', null, lang)},
    {type: 'stairs-down', label: t('svg.fac.stairs-down', null, lang)},
    {type: 'stairs-both', label: t('svg.fac.stairs-both', null, lang)},
    {type: 'stairs', label: t('svg.fac.stairs', null, lang)},
    {type: 'wc', label: t('svg.fac.wc', null, lang)},
    {type: 'information', label: t('svg.fac.information', null, lang)},
    {type: 'ticket', label: t('svg.fac.ticket', null, lang)},
    {type: 'shop', label: t('svg.fac.shop', null, lang)},
    {type: 'metro', label: t('svg.fac.metro', null, lang)},
    {type: 'parking', label: t('svg.fac.parking', null, lang)},
    {type: 'cafe', label: t('svg.fac.cafe', null, lang)}
  ].filter(spec => facilityTypes.includes(spec.type));

  let facRow = '';
  if (facLegendSpecs.length) {
    const divY = bottomY + 8;
    const cols = [col1, col2];
    const itemsSvg = facLegendSpecs.map((spec, idx) => {
      const r = Math.floor(idx / 2);
      const c = idx % 2;
      const fx = cols[c];
      const ry = divY + 15 + r * 16;
      return `<g class="facility-badge hud-fac-badge facility-${escapeHtml(spec.type)}" transform="translate(${fx + 5.5} ${ry - 3.5}) scale(0.7)">${facilityBadgeGraphic(spec.type)}</g><text class="hud-legend-text hud-fac-label" x="${fx + 13.5}" y="${ry}">${escapeHtml(spec.label)}</text>`;
    }).join('');
    const numRows = Math.ceil(facLegendSpecs.length / 2);
    facRow = `<line class="hud-divider" x1="${padX}" y1="${divY}" x2="${x + width - 11}" y2="${divY}"/>${itemsSvg}`;
    bottomY = divY + 15 + (numRows - 1) * 16;
  }

  parts.push(`
    <g class="hud-legend" aria-label="${escapeHtml(t('svg.legendAria', null, lang))}">
      <g class="hud-pin hud-pin-dest" transform="translate(${col1 + 5} ${cursorY + 3}) scale(0.65)">
        <path d="M0 0 C-6.2 -7 -9.2 -12 -9.2 -17 A9.2 9.2 0 1 1 9.2 -17 C9.2 -12 6.2 -7 0 0 Z"/>
        <circle class="hud-pin-core" cx="0" cy="-17" r="4.8"/>
      </g>
      <text class="hud-legend-text" x="${col1 + 15}" y="${cursorY}">${escapeHtml(t('svg.hudDest', null, lang))}</text>
      <line class="hud-line-active" x1="${col2}" y1="${cursorY - 3.5}" x2="${col2 + 16}" y2="${cursorY - 3.5}"/>
      <text class="hud-legend-text" x="${col2 + 22}" y="${cursorY}">${escapeHtml(routeTargetLabel)}</text>

      <g class="hud-pin hud-pin-route" transform="translate(${col1 + 5} ${cursorY + 22}) scale(0.65)">
        <path d="M0 0 C-6.2 -7 -9.2 -12 -9.2 -17 A9.2 9.2 0 1 1 9.2 -17 C9.2 -12 6.2 -7 0 0 Z"/>
        <circle class="hud-pin-core" cx="0" cy="-17" r="4.8"/>
      </g>
      <text class="hud-legend-text" x="${col1 + 15}" y="${cursorY + 19}">${escapeHtml(t('svg.hudPlanned', null, lang))}</text>
      ${extraRight}
      ${extraRow}
      ${facRow}
    </g>
  `);
  const height = (bottomY + 12) - y;
  return {
    rect: {x, y, width, height},
    markup: `<g class="map-hud" data-hud-bounds="${x},${y},${width},${height}"><rect class="hud-card" x="${x}" y="${y}" width="${width}" height="${height}" rx="12"/><g clip-path="url(#map-hud-clip)">${parts.join('')}</g></g>`
  };
}

export function floorMapMarkup({
  floor,
  floorLabel,
  works,
  selectedId,
  navigation,
  roomNotices = [],
  routeWorkIds = null,
  optionalWorkIds = null,
  viewedIds = null,
  facilityFilter = 'none',
  highlightVerticalAccess = false,
  lang = getLang()
}) {
  const plan = floorGeoData.floors[String(floor)];
  if (!plan) throw new Error(`Unknown floor plan: ${floor}`);
  const routeWorkSet = Array.isArray(routeWorkIds) ? new Set(routeWorkIds) : null;
  const viewedSet = viewedIds instanceof Set ? viewedIds : Array.isArray(viewedIds) ? new Set(viewedIds) : null;
  const worksByRoom = new Map();
  works.filter(work => work.floor === floor && work.locationPrecision === 'room').forEach(work => {
    const key = String(work.room);
    if (!worksByRoom.has(key)) worksByRoom.set(key, []);
    worksByRoom.get(key).push(work);
  });

  let footprint = '';
  let rooms = '';
  if (plan.isCustomFloorPlan && plan.customPlan) {
    const cp = plan.customPlan;
    const cc = cp.courCarree;
    const ccCx = Math.round((cc.x + cc.width / 2) * 10) / 10;
    const ccCy = Math.round((cc.y + cc.height / 2) * 10) / 10;
    const pyr = cp.pyramid;
    const ps = pyr.size;
    const courCarreeDetail = `
      <g class="custom-cour-carree" aria-hidden="true">
        <rect class="cour-carree-frame" x="${cc.x}" y="${cc.y}" width="${cc.width}" height="${cc.height}"/>
        <line class="cour-axis" x1="${cc.x + 8}" y1="${ccCy}" x2="${cc.x + cc.width - 8}" y2="${ccCy}"/>
        <line class="cour-axis" x1="${ccCx}" y1="${cc.y + 8}" x2="${ccCx}" y2="${cc.y + cc.height - 8}"/>
        <circle class="cour-fountain" cx="${ccCx}" cy="${ccCy}" r="7.5"/>
        <circle class="cour-fountain-inner" cx="${ccCx}" cy="${ccCy}" r="2.6"/>
      </g>`;
    const pyramidDetail = `
      <g class="custom-pyramid-emblem" transform="translate(${pyr.cx} ${pyr.cy})" aria-hidden="true">
        <rect class="pyramid-base" x="${-ps}" y="${-ps}" width="${ps * 2}" height="${ps * 2}" rx="1.5"/>
        <line class="pyramid-rib" x1="${-ps}" y1="${-ps}" x2="${ps}" y2="${ps}"/>
        <line class="pyramid-rib" x1="${ps}" y1="${-ps}" x2="${-ps}" y2="${ps}"/>
        <polygon class="pyramid-facet" points="0,${-ps} ${ps},0 0,${ps} ${-ps},0"/>
        <circle class="pyramid-apex" cx="0" cy="0" r="2.2"/>
      </g>`;
    const underground = cp.undergroundOutline
      ? `<path class="custom-underground-base" d="${cp.undergroundOutline}"/>`
      : '';
    const courtyards = cp.courtyards
      .map(c => `<polygon class="custom-courtyard" points="${c.points}"/>`)
      .join('');
    const serviceHalls = cp.fusedServiceHalls
      ? `<g class="custom-service-shells" aria-hidden="true">${cp.serviceHalls.map(h => `<polygon class="custom-service-shell" points="${h.points}"/>`).join('')}</g><g class="custom-service-fills">${cp.serviceHalls.map(h => `<polygon class="custom-service-fill" points="${h.points}"/>`).join('')}</g>`
      : cp.serviceHalls.map(h => `<polygon class="custom-service-hall" points="${h.points}"/>`).join('');
    const restAreas = (cp.restAreas || [])
      .map(r => {
        const lbl = localizeMapText(r.label, lang);
        const sub = localizeMapText(r.sublabel, lang);
        return `<g class="custom-rest-area" aria-label="${escapeHtml(`${lbl} (${sub})`)}"><polygon class="rest-area-poly" points="${r.points}"/><text class="rest-area-label" x="${r.labelX}" y="${r.labelY - 3}" text-anchor="middle">${escapeHtml(lbl)}</text><text class="rest-area-sub" x="${r.labelX}" y="${r.labelY + 8}" text-anchor="middle">${escapeHtml(sub)}</text></g>`;
      })
      .join('');
    // Unified outer architectural wall shell behind rooms + passages so wings read as one cohesive space
    const wingShell = [
      ...cp.passages.map(p => `<polygon class="custom-wing-shell ${p.underConstruction ? 'is-construction ' : ''}wing-${escapeHtml(p.wing)}" points="${p.points}"/>`),
      ...plan.rooms.map(r => {
        const cls = `custom-wing-shell ${r.underConstruction ? 'is-construction ' : ''}${r.isExhibition ? 'is-exhibition ' : ''}wing-${escapeHtml(r.wing)}`;
        return r.path
          ? `<path class="${cls}" d="${r.path}" fill-rule="evenodd"/>`
          : `<polygon class="${cls}" points="${r.points}"/>`;
      })
    ].join('');
    const passages = cp.passages
      .map(p => `<polygon class="custom-passage ${p.underConstruction ? 'is-construction ' : ''}wing-${escapeHtml(p.wing)}" points="${p.points}"/>`)
      .join('');
    const dividers = (cp.dividers || [])
      .map(d => `<line class="custom-room-divider" x1="${d.x1}" y1="${d.y1}" x2="${d.x2}" y2="${d.y2}"/>`)
      .join('');
    const constructionNotices = (cp.constructionNotices || [])
      .map(n => {
        const txt = localizeMapText(n.text, lang);
        return `<g class="construction-badge" transform="translate(${n.x} ${n.y})" aria-label="${escapeHtml(txt)}"><rect x="-38" y="-9.5" width="76" height="19" rx="9.5"/><text x="0" y="3.5" text-anchor="middle">${escapeHtml(txt)}</text></g>`;
      })
      .join('');
    const exhibitionLabels = (cp.exhibitionLabels || [])
      .map(e => {
        const lbl = localizeMapText(e.label, lang);
        const sub = e.sublabel ? localizeMapText(e.sublabel, lang) : '';
        return `<g class="exhibition-label-group" aria-label="${escapeHtml(lbl)}"><text class="exhibition-label" x="${e.x}" y="${e.y - 2}" text-anchor="middle">${escapeHtml(lbl)}</text>${sub ? `<text class="exhibition-sub" x="${e.x}" y="${e.y + 9}" text-anchor="middle">${escapeHtml(sub)}</text>` : ''}</g>`;
      })
      .join('');
    const hallLabels = (cp.hallLabels || [])
      .map(h => `<text class="hall-landmark-label" x="${h.x}" y="${h.y + 3}" text-anchor="middle">${escapeHtml(localizeMapText(h.text, lang))}</text>`)
      .join('');
    footprint = `
      <path class="palace-footprint custom-palace-base" d="${cp.footprintPath}" fill-rule="evenodd"/>
      ${underground}
      ${courCarreeDetail}
      ${pyramidDetail}
      ${courtyards}
      ${serviceHalls}
      ${restAreas}`;
    rooms = `<g class="custom-wing-shells" aria-hidden="true">${wingShell}</g>${passages}${plan.rooms.map(item => roomMarkup(item, worksByRoom, selectedId, routeWorkSet)).join('')}<g class="custom-room-dividers" aria-hidden="true">${dividers}</g>${constructionNotices}${exhibitionLabels}${hallLabels}`;
  } else {
    footprint = floorGeoData.footprintPolys.map(points => `<polygon class="palace-footprint" points="${points}"/>`).join('');
    rooms = plan.rooms.map(item => roomMarkup(item, worksByRoom, selectedId, routeWorkSet)).join('');
  }
  const corridors = plan.corridors.map(item => `<polygon class="geo-corridor" points="${item.points}"/>`).join('');
  const walls = plan.walls.map(points => `<polyline class="geo-wall" points="${points}"/>`).join('');
  const doors = plan.doors.map(([x, y]) => `<circle class="geo-door" cx="${x}" cy="${y}" r="1.8"/>`).join('');
  const verticalPickupSet = highlightVerticalAccess
    ? pickVerticalAccessFacilities(plan.facilities, floor, navigation)
    : null;
  const sortedFacilities = [...plan.facilities].sort((a, b) => {
    const aPick = (verticalPickupSet?.has(a) ? 2 : 0) + ((facilityFilter === 'wc' && a.type === 'wc') || (facilityFilter === 'cafe' && a.type === 'cafe') ? 1 : 0);
    const bPick = (verticalPickupSet?.has(b) ? 2 : 0) + ((facilityFilter === 'wc' && b.type === 'wc') || (facilityFilter === 'cafe' && b.type === 'cafe') ? 1 : 0);
    return aPick - bPick;
  });
  const facilities = sortedFacilities.map(item => facilityIconMarkup(item, facilityFilter, lang, {
    tourVerticalPickup: Boolean(verticalPickupSet?.has(item))
  })).join('');

  // Place ONLY the wing names that actually exist on this floor, strictly outside the palace geometry
  const outerWings = plan.isCustomFloorPlan && plan.customPlan?.wingHeaders
    ? plan.customPlan.wingHeaders
    : floor === -2
      ? []
      : floor === 2
        ? [
            {label: 'リシュリュー翼', x: 370, y: 34},
            {label: 'シュリー翼', x: 740, y: 34}
          ]
        : [
            {label: 'リシュリュー翼', x: 370, y: 34},
            {label: 'シュリー翼', x: 740, y: 34},
            {label: 'ドゥノン翼', x: 320, y: 576}
          ];
  const wingLabels = outerWings.map(w => `<text class="wing-label" x="${w.x}" y="${w.y}" text-anchor="${plan.isCustomFloorPlan ? 'middle' : 'start'}">${escapeHtml(localizeMapText(w.label, lang))}</text>`).join('');

  // Room numbers FIRST (room numbers have highest priority; artwork pins automatically avoid them!)
  let roomLabels = '';
  const roomLabelBoxes = [];
  if (plan.uniformRoomLabels) {
    roomLabels = (plan.roomLabels || [])
      .map(lbl => {
        const yPos = Math.round((lbl.y + 3.2) * 10) / 10;
        roomLabelBoxes.push({x0: lbl.x - 11.5, y0: yPos - 8.5, x1: lbl.x + 11.5, y1: yPos + 2});
        return `<text class="room-number is-uniform-room" data-room-label="${escapeHtml(lbl.number)}" x="${lbl.x}" y="${yPos}">${escapeHtml(lbl.number)}</text>`;
      })
      .join('');
  } else {
    const placedRoomLabels = [];
    const candidateRooms = (plan.roomLabels || []).map(lbl => {
      const roomWorks = worksByRoom.get(lbl.number) || [];
      const isSelectedRoom = roomWorks.some(w => w.id === selectedId);
      const isRouteRoom = routeWorkSet ? roomWorks.some(w => routeWorkSet.has(w.id)) : false;
      const priority = isSelectedRoom ? 4 : isRouteRoom ? 3 : lbl.priority ? 2 : 1;
      return {roomNum: lbl.number, x: lbl.x, y: Math.round((lbl.y + 3) * 10) / 10, priority, emphasize: isSelectedRoom || isRouteRoom || lbl.priority};
    });
    candidateRooms.sort((a, b) => b.priority - a.priority);
    roomLabels = candidateRooms
      .filter(item => {
        const minDist = item.priority >= 3 ? 20 : 24;
        if (placedRoomLabels.some(([px, py]) => Math.hypot(px - item.x, py - item.y) < minDist)) return false;
        placedRoomLabels.push([item.x, item.y]);
        roomLabelBoxes.push({x0: item.x - 11, y0: item.y - 8, x1: item.x + 11, y1: item.y + 2});
        return true;
      })
      .map(item => `<text class="room-number ${item.emphasize ? 'is-anchor-room' : ''}" data-room-label="${escapeHtml(item.roomNum)}" x="${item.x}" y="${item.y}">${escapeHtml(item.roomNum)}</text>`)
      .join('');
  }

  const roomsByNumber = new Map();
  for (const room of plan.rooms || []) {
    if (room?.number) roomsByNumber.set(String(room.number), room);
  }
  const routeLayer = routeLayerMarkup(floor, navigation, roomLabelBoxes, lang, {highlightVerticalAccess});
  const artworks = artworkMarkup(plan.roomAnchors || {}, worksByRoom, selectedId, routeWorkIds, viewedSet, roomLabelBoxes, lang, routeLayer.avoidBoxes, optionalWorkIds, roomsByNumber);

  const alerts = roomNotices.filter(notice => notice.floor === floor).map(notice => {
    const anchor = plan.roomAnchors?.[String(notice.room)];
    if (!anchor) return '';
    return `<g class="room-alert" transform="translate(${anchor.x + 12} ${anchor.y - 26})" aria-label="${escapeHtml(notice.label)}"><path d="M0 14L8 0l8 14Z"/><text x="8" y="11" text-anchor="middle">!</text></g>`;
  }).join('');

  const continuationFloors = (navigation?.routeFloors ?? []).filter(routeFloor => routeFloor !== floor);
  const destinationRouteIndex = Array.isArray(routeWorkIds) && navigation?.destinationNode?.workId
    ? routeWorkIds.indexOf(navigation.destinationNode.workId)
    : -1;
  const facilityTypes = [...new Set(plan.facilities.map(f => f.type))];
  const hud = mapHudMarkup({
    floorLabel,
    continuationFloors,
    routeTargetNumber: destinationRouteIndex >= 0 ? destinationRouteIndex + 1 : null,
    hasConstruction: Boolean(plan.hasConstruction),
    hasRestArea: Boolean(plan.hasRestArea),
    hasExhibition: Boolean(plan.hasExhibition),
    facilityTypes,
    lang
  });
  const isFacilityPickMode = facilityFilter === 'wc' || facilityFilter === 'cafe';

  const svgDefs = `
    <filter id="pin-shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.8" stdDeviation="1.4" flood-color="#122126" flood-opacity="0.32"/></filter>
    <clipPath id="map-hud-clip"><rect x="${hud.rect.x}" y="${hud.rect.y}" width="${hud.rect.width}" height="${hud.rect.height}" rx="12"/></clipPath>
    <linearGradient id="palace-stone-grad" gradientUnits="userSpaceOnUse" x1="0" y1="108" x2="0" y2="490"><stop offset="0%" stop-color="#f1ece3"/><stop offset="100%" stop-color="#e8e1d5"/></linearGradient>
    <linearGradient id="wing-richelieu-grad" gradientUnits="userSpaceOnUse" x1="0" y1="115" x2="0" y2="250"><stop offset="0%" stop-color="#c3a390"/><stop offset="100%" stop-color="#b4927e"/></linearGradient>
    <linearGradient id="wing-sully-grad" gradientUnits="userSpaceOnUse" x1="0" y1="220" x2="0" y2="380"><stop offset="0%" stop-color="#88b0bc"/><stop offset="100%" stop-color="#769ea9"/></linearGradient>
    <linearGradient id="wing-denon-grad" gradientUnits="userSpaceOnUse" x1="0" y1="350" x2="0" y2="490"><stop offset="0%" stop-color="#cfa18e"/><stop offset="100%" stop-color="#be8d7a"/></linearGradient>
    <linearGradient id="studio-rest-grad" gradientUnits="userSpaceOnUse" x1="0" y1="145" x2="0" y2="230"><stop offset="0%" stop-color="#80b896"/><stop offset="100%" stop-color="#68a17e"/></linearGradient>
    <linearGradient id="exhibition-hall-grad" gradientUnits="userSpaceOnUse" x1="0" y1="265" x2="0" y2="340"><stop offset="0%" stop-color="#6fbbe0"/><stop offset="100%" stop-color="#52a1c9"/></linearGradient>
    <linearGradient id="stairs-both-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="50%" stop-color="#1565d8"/><stop offset="50%" stop-color="#0e9457"/></linearGradient>
    <pattern id="construction-stripe" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="7" height="7" fill="#f2cf5b"/>
      <line x1="0" y1="0" x2="0" y2="7" stroke="#dfb22a" stroke-width="2.6"/>
    </pattern>`;

  clampView(sharedView);
  const viewBoxAttr = `${sharedView.x} ${sharedView.y} ${sharedView.width} ${sharedView.height}`;
  const calloutScale = calloutScaleForView(sharedView);
  return `<svg id="floor-map" class="${isFacilityPickMode ? 'facility-pick-mode' : ''}${highlightVerticalAccess ? ' is-tour-vertical-highlight' : ''}${navigation?.complete ? ' is-route-complete' : ''} ${plan.isCustomFloorPlan ? 'is-custom-floor-plan' : ''}" viewBox="${viewBoxAttr}" style="--callout-scale:${calloutScale}" data-map-floor="${escapeHtml(String(floor))}" role="img" aria-labelledby="map-title map-description"><title id="map-title">${escapeHtml(t('svg.title', {floor: floorLabel}, lang))}</title><desc id="map-description">${escapeHtml(t('svg.desc', null, lang))}</desc><defs>${svgDefs}</defs><rect class="map-background" width="960" height="600"/><g class="map-layer layer-wings" data-layer="wings">${footprint}</g><g class="map-layer layer-rooms" data-layer="rooms">${rooms}</g><g class="map-layer layer-corridors" data-layer="corridors">${corridors}</g><g class="map-layer layer-connections" data-layer="connections">${walls}</g><g class="map-layer layer-doors" data-layer="doors">${doors}</g><g class="map-layer layer-alerts" data-layer="alerts">${alerts}</g><g class="map-layer layer-route" data-layer="route" aria-label="${escapeHtml(t('svg.routeLayerAria', null, lang))}">${routeLayer.passedMarkup}</g><g class="map-layer layer-facilities" data-layer="facilities">${facilities}</g><g class="map-layer layer-artworks ${isFacilityPickMode ? 'is-subdued' : ''}" data-layer="artworks">${artworks}</g><g class="map-layer layer-labels" data-layer="labels">${wingLabels}${roomLabels}</g><g class="map-layer layer-route-active" data-layer="route-active">${routeLayer.activeMarkup}</g><g class="map-layer layer-route-callouts" data-layer="route-callouts">${routeLayer.calloutsMarkup}</g>${hud.markup}</svg>`;
}

function clampView(view) {
  view.width = Math.min(BASE_VIEW.width, Math.max(MIN_VIEW_WIDTH, view.width));
  view.height = view.width * BASE_VIEW.height / BASE_VIEW.width;
  view.x = Math.min(BASE_VIEW.width - view.width, Math.max(0, view.x));
  view.y = Math.min(BASE_VIEW.height - view.height, Math.max(0, view.y));
}

export function wireFloorMap({onWorkSelect}) {
  const svg = document.querySelector('#floor-map');
  const frame = svg?.closest('.map-frame');
  if (!svg || !frame) return;
  // Restore the shared camera view so floor switches and re-renders keep the exact zoom level and area.
  const view = {...sharedView};
  const pointers = new Map();
  let lastDrag = null;
  let lastPinch = null;
  let pointerStart = null;
  let didDrag = false;
  let animRaf = 0;
  let dragVelocity = {vx: 0, vy: 0, lastAt: 0};
  let lastEmptyTap = null;
  const reduceMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const cancelMotion = () => {
    if (animRaf) {
      cancelAnimationFrame(animRaf);
      animRaf = 0;
    }
  };
  const status = frame.querySelector('[data-map-status]');
  const hud = svg.querySelector('.map-hud');
  const hudBounds = (hud?.dataset.hudBounds || '').split(',').map(Number);
  const pinHudToViewport = () => {
    if (!hud) return;
    const rect = svg.getBoundingClientRect();
    const fit = computeHudViewportTransform({
      rectWidth: rect.width,
      rectHeight: rect.height,
      view,
      hudBounds,
      marginPx: 10
    });
    if (!fit) return;
    hud.setAttribute('transform', `translate(${fit.translateX} ${fit.translateY}) scale(${fit.scale})`);
  };
  const hudResizeObserver = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => {
        if (!svg.isConnected) {
          hudResizeObserver.disconnect();
          return;
        }
        pinHudToViewport();
      })
    : null;
  hudResizeObserver?.observe(frame);
  const applyView = () => {
    clampView(view);
    svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.width} ${view.height}`);
    const zoom = BASE_VIEW.width / view.width;
    svg.style.setProperty('--callout-scale', String(calloutScaleForView(view)));
    pinHudToViewport();
    if (status) status.textContent = `${Math.round(zoom * 100)}%`;
    Object.assign(sharedView, view);
  };
  const computeZoomTarget = (factor, clientX, clientY) => {
    const rect = svg.getBoundingClientRect();
    const pointX = view.x + (clientX - rect.left) / rect.width * view.width;
    const pointY = view.y + (clientY - rect.top) / rect.height * view.height;
    const nextWidth = Math.min(BASE_VIEW.width, Math.max(MIN_VIEW_WIDTH, view.width * factor));
    const nextHeight = nextWidth * BASE_VIEW.height / BASE_VIEW.width;
    const ratio = nextWidth / view.width;
    const target = {
      x: pointX - (pointX - view.x) * ratio,
      y: pointY - (pointY - view.y) * ratio,
      width: nextWidth,
      height: nextHeight
    };
    clampView(target);
    return target;
  };
  const animateViewTo = (target, durationMs = 180) => {
    cancelMotion();
    if (reduceMotion() || durationMs <= 0) {
      Object.assign(view, target);
      applyView();
      return;
    }
    const start = {...view};
    const startedAt = performance.now();
    const step = now => {
      if (!svg.isConnected) { animRaf = 0; return; }
      const raw = Math.min(1, (now - startedAt) / durationMs);
      const t = 1 - Math.pow(1 - raw, 3);
      view.x = start.x + (target.x - start.x) * t;
      view.y = start.y + (target.y - start.y) * t;
      view.width = start.width + (target.width - start.width) * t;
      view.height = start.height + (target.height - start.height) * t;
      applyView();
      if (raw < 1) animRaf = requestAnimationFrame(step);
      else animRaf = 0;
    };
    animRaf = requestAnimationFrame(step);
  };
  const zoomAt = (factor, clientX, clientY, {smooth = false} = {}) => {
    const target = computeZoomTarget(factor, clientX, clientY);
    if (smooth) animateViewTo(target);
    else { cancelMotion(); Object.assign(view, target); applyView(); }
  };
  const reset = ({smooth = false} = {}) => {
    if (smooth) animateViewTo({...BASE_VIEW});
    else { cancelMotion(); Object.assign(view, BASE_VIEW); applyView(); }
  };

  frame.querySelectorAll('[data-map-action]').forEach(button => button.addEventListener('click', () => {
    const rect = svg.getBoundingClientRect();
    if (button.dataset.mapAction === 'reset') reset({smooth: true});
    else zoomAt(button.dataset.mapAction === 'in' ? 0.76 : 1.3, rect.left + rect.width / 2, rect.top + rect.height / 2, {smooth: true});
  }));
  svg.addEventListener('wheel', event => {
    event.preventDefault();
    zoomAt(event.deltaY < 0 ? 0.88 : 1.14, event.clientX, event.clientY);
  }, {passive:false});
  svg.addEventListener('pointerdown', event => {
    cancelMotion();
    if (event.target.closest('[data-map-work]')) {
      pointerStart = {x:event.clientX, y:event.clientY};
      didDrag = false;
      return;
    }
    svg.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, {x:event.clientX, y:event.clientY});
    lastDrag = {x:event.clientX, y:event.clientY};
    pointerStart = {x:event.clientX, y:event.clientY};
    dragVelocity = {vx: 0, vy: 0, lastAt: performance.now()};
    didDrag = false;
    svg.classList.add('is-dragging');
  });
  svg.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return;
    if (pointerStart && Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 8) {
      didDrag = true;
    }
    pointers.set(event.pointerId, {x:event.clientX, y:event.clientY});
    const active = [...pointers.values()];
    if (active.length === 2) {
      didDrag = true;
      dragVelocity = {vx: 0, vy: 0, lastAt: 0};
      const distance = Math.hypot(active[0].x - active[1].x, active[0].y - active[1].y);
      const midpoint = {x:(active[0].x + active[1].x) / 2, y:(active[0].y + active[1].y) / 2};
      if (lastPinch) zoomAt(lastPinch.distance / distance, midpoint.x, midpoint.y);
      lastPinch = {distance, midpoint};
      lastDrag = midpoint;
      return;
    }
    lastPinch = null;
    if (!lastDrag) return;
    const rect = svg.getBoundingClientRect();
    const dxMap = (event.clientX - lastDrag.x) / rect.width * view.width;
    const dyMap = (event.clientY - lastDrag.y) / rect.height * view.height;
    view.x -= dxMap;
    view.y -= dyMap;
    const now = performance.now();
    const dt = Math.max(8, now - (dragVelocity.lastAt || now));
    dragVelocity = {vx: -dxMap / dt * 16, vy: -dyMap / dt * 16, lastAt: now};
    lastDrag = {x:event.clientX, y:event.clientY};
    applyView();
  });
  const startInertia = () => {
    if (reduceMotion()) return;
    if (performance.now() - dragVelocity.lastAt > 80) return;
    let {vx, vy} = dragVelocity;
    if (Math.hypot(vx, vy) < 1.2) return;
    const step = () => {
      if (!svg.isConnected || pointers.size) { animRaf = 0; return; }
      view.x += vx;
      view.y += vy;
      applyView();
      vx *= 0.9;
      vy *= 0.9;
      if (Math.hypot(vx, vy) > 0.35) animRaf = requestAnimationFrame(step);
      else animRaf = 0;
    };
    animRaf = requestAnimationFrame(step);
  };
  const endPointer = event => {
    const wasSingleDrag = didDrag && pointers.size === 1 && !lastPinch;
    pointers.delete(event.pointerId);
    lastPinch = null;
    lastDrag = pointers.size ? [...pointers.values()][0] : null;
    if (!pointers.size) {
      svg.classList.remove('is-dragging');
      if (wasSingleDrag) startInertia();
    }
  };
  svg.addEventListener('pointerup', endPointer);
  svg.addEventListener('pointercancel', endPointer);
  // Tapping a "N件" group fans its pins out around it; tapping it again, an empty spot of the map, or Esc
  // closes the fan. The fan stays in place while zooming or panning (it is drawn in map coordinates).
  let openCluster = null;
  const closeSpider = () => {
    svg.querySelector('[data-spider-pins]')?.remove();
    if (openCluster) {
      openCluster.classList.remove('is-open');
      openCluster.setAttribute('aria-expanded', 'false');
    }
    openCluster = null;
  };
  const openSpider = marker => {
    closeSpider();
    const markup = clusterSpiderMarkup(Number(marker.dataset.cluster));
    if (!markup) return;
    const hud = svg.querySelector('.map-hud');
    if (hud) hud.insertAdjacentHTML('beforebegin', markup);
    else svg.insertAdjacentHTML('beforeend', markup);
    openCluster = marker;
    marker.classList.add('is-open');
    marker.setAttribute('aria-expanded', 'true');
    wireMarkers(svg.querySelector('[data-spider-pins]'));
  };
  const wireMarkers = (root = svg) => {
    root.querySelectorAll('[data-map-work]').forEach(marker => {
      const choose = event => {
        if (didDrag) { didDrag = false; return; }
        event?.stopPropagation?.();
        if (marker.dataset.cluster != null) {
          if (openCluster === marker) closeSpider();
          else openSpider(marker);
          return;
        }
        const roomWorks = (marker.dataset.roomWorks || '').split(',').filter(Boolean);
        onWorkSelect(marker.dataset.mapWork, roomWorks);
      };
      marker.addEventListener('click', choose);
      marker.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(event); }
      });
    });
  };
  svg.addEventListener('click', event => {
    if (didDrag || event.target.closest('[data-map-work]')) return;
    if (openCluster) {
      closeSpider();
      lastEmptyTap = null;
      return;
    }
    const now = performance.now();
    const isDoubleTap = lastEmptyTap
      && now - lastEmptyTap.at < 280
      && Math.hypot(event.clientX - lastEmptyTap.x, event.clientY - lastEmptyTap.y) < 28;
    if (isDoubleTap) {
      lastEmptyTap = null;
      const zoom = BASE_VIEW.width / view.width;
      if (zoom >= 2.2) reset({smooth: true});
      else zoomAt(0.62, event.clientX, event.clientY, {smooth: true});
    } else {
      lastEmptyTap = {at: now, x: event.clientX, y: event.clientY};
    }
  });
  svg.addEventListener('keydown', event => {
    if (event.key === 'Escape' && openCluster) { const marker = openCluster; closeSpider(); marker.focus(); }
  });
  wireMarkers();
  applyView();
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => { if (svg.isConnected) pinHudToViewport(); });
  }
}
