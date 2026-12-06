import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {INITIAL_MAP_CAMERA_VIEW, clusterSpiderMarkup, computeHudViewportTransform, floorMapMarkup, getMapCameraView, getMapZoomPercent, orthogonalizePoints, resetMapCameraView, setMapCameraView} from '../src/floor-map.js';
import {floorGeoData} from '../src/floor-map-geo.js';
import {buildNavigationView, indexNavigationGraph, navigationStateForSelection, navigationStateFromRoute} from '../src/navigation.js';
import {advanceOnRouteAudio} from '../src/route-progress.js';

const works = JSON.parse(await readFile(new URL('../src/works.json', import.meta.url), 'utf8'));
const navigationGraph = JSON.parse(await readFile(new URL('../src/navigation-graph.json', import.meta.url), 'utf8'));
const navigationIndex = indexNavigationGraph(navigationGraph);
const layers = ['wings', 'rooms', 'corridors', 'connections', 'doors', 'facilities', 'artworks', 'labels', 'alerts', 'route'];
const initialViewBox = `${INITIAL_MAP_CAMERA_VIEW.x} ${INITIAL_MAP_CAMERA_VIEW.y} ${INITIAL_MAP_CAMERA_VIEW.width} ${INITIAL_MAP_CAMERA_VIEW.height}`;
const floorMapSource = await readFile(new URL('../src/floor-map.js', import.meta.url), 'utf8');

assert.deepEqual(getMapCameraView(), INITIAL_MAP_CAMERA_VIEW, 'initial map camera must center the -2F Pyramid entrance');
assert.equal(getMapZoomPercent(), 160, 'initial map camera must use a readable medium 160% zoom');
assert.match(floorMapSource, /desiredWidthPx = Math\.min\(190, Math\.max\(132, rectWidth \* 0\.24\)\)/, 'map HUD must keep a responsive fixed visual size');
assert.match(floorMapSource, /hud\.setAttribute\('transform',[\s\S]*?translateX[\s\S]*?scale/, 'map HUD must be pinned to the visible viewport while panning and zooming');
assert.doesNotMatch(floorMapSource, /svg\.hudPassed|svg\.hudViewed|hud-line-passed|hud-dot-viewed/, 'map HUD must not explain passed or viewed states');
assert.match(floorMapSource, /class="hud-pin hud-pin-dest"[\s\S]*?class="hud-pin hud-pin-route"/, 'destination and planned artwork legend symbols must use map pin shapes');
assert.doesNotMatch(floorMapSource, /hud-dot-dest|hud-dot-route/, 'destination and planned artwork legend symbols must not use misleading dots');

function extractPins(svg) {
  return [...svg.matchAll(/data-pin-kind="([^"]+)" data-pin-pos="([0-9.-]+),([0-9.-]+)"(?: data-pin-dir="([^"]+)")?(?: data-pin-anchor="([0-9.-]+),([0-9.-]+)")?/g)]
    .map(m => {
      const k = m[1];
      const x = Number(m[2]);
      const y = Number(m[3]);
      const dir = m[4] || 'up';
      const ax = m[5] != null ? Number(m[5]) : x;
      const ay = m[6] != null ? Number(m[6]) : y;
      if (k === 'dest') {
        if (dir === 'down') return {k, dir, x, y, ax, ay, x0: x - 14.3, y0: y, x1: x + 14.3, y1: y + 40.3};
        if (dir === 'right') return {k, dir, x, y, ax, ay, x0: x, y0: y - 14.3, x1: x + 40.3, y1: y + 14.3};
        if (dir === 'left') return {k, dir, x, y, ax, ay, x0: x - 40.3, y0: y - 14.3, x1: x, y1: y + 14.3};
        return {k, dir, x, y, ax, ay, x0: x - 14.3, y0: y - 40.3, x1: x + 14.3, y1: y};
      }
      if (k === 'route') return {k, dir, x, y, ax, ay, x0: x - 11.7, y0: y - 33.8, x1: x + 11.7, y1: y};
      if (k === 'viewed') return {k, dir, x, y, ax, ay, x0: x - 12.35, y0: y - 20.15, x1: x + 12.35, y1: y + 4.55};
      if (k === 'cluster') return {k, dir, x, y, ax, ay, x0: x - 16, y0: y - 11.5, x1: x + 16, y1: y + 11.5};
      return {k, dir, x, y, ax, ay, x0: x - 6.5, y0: y - 6.5, x1: x + 6.5, y1: y + 6.5};
    });
}

function roomBounds(room) {
  const pts = room.points.trim().split(/\s+/).map(p => p.split(',').map(Number));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [rx, ry] of pts) {
    if (rx < x0) x0 = rx;
    if (rx > x1) x1 = rx;
    if (ry < y0) y0 = ry;
    if (ry > y1) y1 = ry;
  }
  return {x0, y0, x1, y1};
}

assert.equal(floorGeoData.footprintPolys.length, 0, 'unused OSM footprintPolys must not be shipped in floor-map-geo.js');
assert.doesNotMatch(String(floorGeoData.meta?.source || ''), /OpenStreetMap/i, 'floor-map-geo.js metadata must not declare unused OSM source');

for (const floor of [2, 1, 0, -1, -2]) {
  const plan = floorGeoData.floors[String(floor)];
  assert.ok(plan, `floor ${floor} GeoJSON plan must exist`);
  assert.ok(floor === -2 ? plan.rooms.length >= 2 : plan.rooms.length > 10, `floor ${floor} must contain real architectural room polygons`);
  const markup = floorMapMarkup({floor, floorLabel:String(floor), works, selectedId:null});
  assert.ok(markup.includes(`viewBox="${initialViewBox}"`), `floor ${floor} needs the shared entrance-centered initial viewBox`);
  assert.match(markup, /role="img"/, `floor ${floor} needs an image role`);
  for (const layer of layers) {
    assert.ok(markup.includes(`data-layer="${layer}"`), `floor ${floor} is missing ${layer} layer`);
  }
  assert.match(markup, /class="palace-footprint(?:\s|")/, `floor ${floor} must render shared palace footprint`);
  if (floor === -2) {
    assert.match(markup, /is-exhibition/, 'floor -2 must render the light-blue temporary exhibition space');
    assert.match(markup, /企画展/, 'floor -2 must clearly label the light-blue space as 企画展');
    assert.match(markup, /出口/, 'floor -2 must label the Carrousel exit hall');
    assert.equal((markup.match(/data-facility-type="wc"/g) || []).length, 2, 'floor -2 must render both verified toilets');
    assert.equal((markup.match(/data-facility-type="elevator"/g) || []).length, 2, 'floor -2 must render both verified elevators');
    assert.equal((markup.match(/data-facility-type="stairs-up"/g) || []).length, 3, 'floor -2 must render all 3 pyramid upward stairs');
    assert.equal((markup.match(/data-facility-type="information"/g) || []).length, 1, 'floor -2 must render the red information desk');
    assert.equal((markup.match(/data-facility-type="ticket"/g) || []).length, 1, 'floor -2 must render the ticket office (T)');
    assert.equal((markup.match(/data-facility-type="shop"/g) || []).length, 1, 'floor -2 must render the shop (S)');
    assert.equal((markup.match(/data-facility-type="metro"/g) || []).length, 1, 'floor -2 must render the metro access (M)');
    assert.equal((markup.match(/data-facility-type="parking"/g) || []).length, 1, 'floor -2 must render the parking access (P)');
  }
  if (floor === -1) {
    assert.match(markup, /class="room-number is-uniform-room"/, 'floor -1 must render all room numbers at a uniform legible size');
    assert.doesNotMatch(markup, /class="room-number is-anchor-room"/, 'floor -1 must not mix different room number font sizes');
    assert.match(markup, /ステュディオ/, 'floor -1 must label the green Studio rest area');
    assert.match(markup, /休憩エリア/, 'floor -1 must indicate Studio is a rest area');
    assert.match(markup, /is-construction/, 'floor -1 must mark construction rooms 180, 181, 179, 175, 174');
    assert.match(markup, /工事中/, 'floor -1 must indicate that the yellow zone is under construction');
    for (const num of ['102', '104', '105', '101', '130', '131', '132', '137', '135', '133', '134', '164', '169', '160', '170', '183', '185', '180', '181', '179', '175', '174']) {
      assert.ok(markup.includes(`>${num}</text>`), `floor -1 must include uniform room label ${num}`);
    }
    assert.equal((markup.match(/data-facility-type="wc"/g) || []).length, 5, 'floor -1 must render all 5 open verified toilets');
    assert.equal((markup.match(/data-facility-type="elevator"/g) || []).length, 11, 'floor -1 must render all 11 open verified elevators');
    assert.equal((markup.match(/data-facility-type="escalator"/g) || []).length, 1, 'floor -1 must render the verified escalator');
    assert.equal((markup.match(/data-facility-type="stairs-down"/g) || []).length, 3, 'floor -1 must render all 3 downward stairs around pyramid');
    assert.equal((markup.match(/data-facility-type="stairs-up"/g) || []).length, 12, 'floor -1 must render all 12 upward stairs');
    assert.equal((markup.match(/data-facility-type="stairs-both"/g) || []).length, 2, 'floor -1 must render all 2 open bidirectional stairs');
    const routedM1 = floorMapMarkup({floor: -1, floorLabel: '−1階', works, selectedId: 'marly', routeWorkIds: ['marly'], viewedIds: []});
    const labelsM1 = [...routedM1.matchAll(/data-room-label="([^"]+)" x="([0-9.]+)" y="([0-9.]+)"/g)]
      .map(m => ({num: m[1], x0: Number(m[2]) - 11, y0: Number(m[3]) - 8, x1: Number(m[2]) + 11, y1: Number(m[3]) + 2}));
    const pinsM1 = extractPins(routedM1);
    assert.ok(pinsM1.length > 0, 'floor -1 must render artwork pins');
    for (const p of pinsM1) {
      for (const l of labelsM1) {
        const hit = !(p.x1 <= l.x0 || p.x0 >= l.x1 || p.y1 <= l.y0 || p.y0 >= l.y1);
        assert.equal(hit, false, `floor -1 pin (${p.k}) must not overlap room number ${l.num}`);
      }
    }
  }
  if (floor === 0) {
    assert.match(markup, /class="room-number is-uniform-room"/, 'floor 0 must render all room numbers at a uniform legible size');
    assert.doesNotMatch(markup, /class="room-number is-anchor-room"/, 'floor 0 must not mix different room number font sizes');
    assert.match(markup, /is-construction/, 'floor 0 must mark construction rooms 418, 417, 415');
    assert.match(markup, /工事中/, 'floor 0 must clearly indicate that the yellow zone is under construction');
    for (const num of ['212', '218', '206', '201', '200', '219', '226', '227', '230', '229', '236', '231', '305', '308', '300', '312', '316', '317', '321', '327', '328', '348', '345', '339', '338', '337', '347', '403', '406', '408', '400', '402', '405', '418', '419', '415', '417', '410', '413', '424', '422', '427']) {
      assert.ok(markup.includes(`>${num}</text>`), `floor 0 must include uniform room label ${num}`);
    }
    assert.equal((markup.match(/data-facility-type="wc"/g) || []).length, 3, 'floor 0 must render all 3 verified toilets');
    assert.equal((markup.match(/data-facility-type="elevator"/g) || []).length, 15, 'floor 0 must render all 15 open verified elevators');
    assert.equal((markup.match(/data-facility-type="escalator"/g) || []).length, 1, 'floor 0 must render the Richelieu central escalator');
    assert.equal((markup.match(/data-facility-type="stairs-up"/g) || []).length, 5, 'floor 0 must render all 5 upward-only stairs');
    assert.equal((markup.match(/data-facility-type="stairs-down"/g) || []).length, 7, 'floor 0 must render all 7 verified downward stairs');
    assert.equal((markup.match(/data-facility-type="stairs-both"/g) || []).length, 12, 'floor 0 must render all 12 open bidirectional stairs');
    assert.match(markup, /上り階段/, 'floor 0 HUD must label upward stairs');
    assert.match(markup, /下り階段/, 'floor 0 HUD must label downward stairs');
    assert.match(markup, /上下階段/, 'floor 0 HUD must label bidirectional stairs');
    assert.match(markup, /エスカレーター/, 'floor 0 HUD must label escalator');
    const routed0F = floorMapMarkup({floor: 0, floorLabel: '0階', works, selectedId: 'venus', routeWorkIds: ['venus', 'dying'], viewedIds: ['dying']});
    const labels0 = [...routed0F.matchAll(/data-room-label="([^"]+)" x="([0-9.]+)" y="([0-9.]+)"/g)]
      .map(m => ({num: m[1], x0: Number(m[2]) - 11, y0: Number(m[3]) - 8, x1: Number(m[2]) + 11, y1: Number(m[3]) + 2}));
    const pins0 = extractPins(routed0F);
    const venusPin = pins0.find(p => p.k === 'dest');
    const room345 = roomBounds(plan.rooms.find(r => String(r.number) === '345'));
    assert.ok(venusPin, 'floor 0 must render destination pin for venus');
    assert.ok(
      venusPin.ax >= room345.x0 && venusPin.ax <= room345.x1 && venusPin.ay >= room345.y0 && venusPin.ay <= room345.y1,
      `venus destination anchor (${venusPin.ax},${venusPin.ay}) must stay inside Room 345 (${room345.x0}..${room345.x1}, ${room345.y0}..${room345.y1})`
    );
    assert.ok(pins0.length > 0, 'floor 0 must render artwork pins');
    for (const p of pins0) {
      for (const l of labels0) {
        const hit = !(p.x1 <= l.x0 || p.x0 >= l.x1 || p.y1 <= l.y0 || p.y0 >= l.y1);
        assert.equal(hit, false, `floor 0 pin (${p.k}) must not overlap room number ${l.num}`);
      }
    }
  }
  if (floor === 1) {
    assert.match(markup, /class="room-number is-uniform-room"/, 'floor 1 must render all room numbers at a uniform legible size');
    assert.doesNotMatch(markup, /class="room-number is-anchor-room"/, 'floor 1 must not mix different room number font sizes');
    assert.match(markup, /is-construction/, 'floor 1 must mark construction rooms 564 and 558');
    assert.match(markup, /工事中/, 'floor 1 must clearly indicate that the yellow zone is under construction');
    for (const num of ['564', '558', '552', '557', '548', '544', '535', '505', '503', '500', '507', '517', '516', '531', '519', '528', '606', '605', '601', '600', '617', '632', '635', '636', '640', '663', '660', '661', '650', '656', '652', '641', '651', '700', '701', '702', '703', '715', '711', '709', '706', '705', '716', '712', '710', '708', '717', '718', '719', '726', '720', '734', '727']) {
      assert.ok(markup.includes(`>${num}</text>`), `floor 1 must include uniform room label ${num}`);
    }
    assert.equal((markup.match(/data-facility-type="wc"/g) || []).length, 6, 'floor 1 must render all 6 open verified toilets (excluding under-construction 564)');
    assert.equal((markup.match(/data-facility-type="elevator"/g) || []).length, 10, 'floor 1 must render all 10 verified elevators');
    assert.equal((markup.match(/data-facility-type="escalator"/g) || []).length, 1, 'floor 1 must render the verified escalator');
    assert.equal((markup.match(/data-facility-type="stairs-down"/g) || []).length, 5, 'floor 1 must render all 5 downward-only stairs');
    assert.equal((markup.match(/data-facility-type="stairs-up"/g) || []).length, 1, 'floor 1 must render the verified upward stairs');
    assert.equal((markup.match(/data-facility-type="stairs-both"/g) || []).length, 6, 'floor 1 must render all 6 bidirectional stairs (5 black + Sully SE)');
    assert.equal((markup.match(/data-facility-type="stairs"/g) || []).length, 1, 'floor 1 must render the 1 same-floor inter-room stair (535)');
    assert.match(markup, /下り階段/, 'floor 1 HUD must label downward stairs');
    assert.match(markup, /上り階段/, 'floor 1 HUD must label upward stairs');
    assert.match(markup, /上下階段/, 'floor 1 HUD must label bidirectional stairs');
    assert.match(markup, /同階階段/, 'floor 1 HUD must label same-floor stairs');
    assert.match(markup, /エスカレーター/, 'floor 1 HUD must label escalator');
    assert.equal(floorGeoData.verticalLinks?.length, 38, 'all 38 verified -2F..2F vertical links (14 EV + 1 escalator + 23 stairs) must be recorded');
    const routed1F = floorMapMarkup({floor: 1, floorLabel: '1階', works, selectedId: 'mona', routeWorkIds: ['victory', 'mona', 'liberty', 'scribe'], viewedIds: ['victory']});
    assert.doesNotMatch(routed1F, /is-cluster-catalog|pin-catalog|is-catalog-work/, 'floor map must not render yellow off-plan catalog pins or catalog clusters');
    const emptyPlan1F = floorMapMarkup({floor: 1, floorLabel: '1階', works, selectedId: null, routeWorkIds: [], viewedIds: []});
    assert.doesNotMatch(emptyPlan1F, /is-cluster-catalog|pin-catalog|artwork-marker/, 'empty explicit plan must not render off-plan yellow catalog markers');
    const labels1 = [...routed1F.matchAll(/data-room-label="([^"]+)" x="([0-9.]+)" y="([0-9.]+)"/g)]
      .map(m => ({num: m[1], x0: Number(m[2]) - 11, y0: Number(m[3]) - 8, x1: Number(m[2]) + 11, y1: Number(m[3]) + 2}));
    const pins1 = extractPins(routed1F);
    assert.ok(pins1.length > 0, 'floor 1 must render artwork pins');
    for (const p of pins1) {
      for (const l of labels1) {
        const hit = !(p.x1 <= l.x0 || p.x0 >= l.x1 || p.y1 <= l.y0 || p.y0 >= l.y1);
        assert.equal(hit, false, `floor 1 pin (${p.k}) must not overlap room number ${l.num}`);
      }
    }
  }
  if (floor === 2) {
    assert.doesNotMatch(markup, /ドゥノン翼/, 'floor 2 must not label Denon wing since Denon has no 2nd floor');
    assert.match(markup, /class="room-number is-uniform-room"/, 'floor 2 must render all room numbers at a uniform legible size');
    assert.doesNotMatch(markup, /class="room-number is-anchor-room"/, 'floor 2 must not mix different room number font sizes');
    for (const num of ['864', '848', '855', '845', '843', '836', '802', '801', '800', '803', '814', '825', '823', '818', '835', '830', '909', '912', '913', '902', '900', '952', '944', '940', '936', '931', '917', '924']) {
      assert.ok(markup.includes(`>${num}</text>`), `floor 2 must include uniform room label ${num}`);
    }
    assert.equal((markup.match(/data-facility-type="wc"/g) || []).length, 5, 'floor 2 must render all 5 verified toilets');
    assert.equal((markup.match(/data-facility-type="elevator"/g) || []).length, 5, 'floor 2 must render all 5 verified elevators');
    assert.equal((markup.match(/data-facility-type="stairs-down"/g) || []).length, 7, 'floor 2 must render all 7 verified downward stairs');
    assert.equal((markup.match(/data-facility-type="escalator"/g) || []).length, 1, 'floor 2 must render the verified escalator');
    assert.match(markup, /下り階段/, 'floor 2 HUD must label downward stairs');
    assert.match(markup, /エスカレーター/, 'floor 2 HUD must label escalator');
    // Verify artwork pins NEVER overlap room number bounding boxes on Floor 2
    const routed2F = floorMapMarkup({floor: 2, floorLabel: '2階', works, selectedId: 'lacemaker', routeWorkIds: ['lacemaker', 'money', 'cheat', 'bather'], viewedIds: ['money']});
    const labels = [...routed2F.matchAll(/data-room-label="([^"]+)" x="([0-9.]+)" y="([0-9.]+)"/g)]
      .map(m => ({num: m[1], x0: Number(m[2]) - 11, y0: Number(m[3]) - 8, x1: Number(m[2]) + 11, y1: Number(m[3]) + 2}));
    const pins = extractPins(routed2F);
    assert.ok(pins.length > 0, 'floor 2 must render artwork pins');
    for (const p of pins) {
      for (const l of labels) {
        const hit = !(p.x1 <= l.x0 || p.x0 >= l.x1 || p.y1 <= l.y0 || p.y0 >= l.y1);
        assert.equal(hit, false, `floor 2 pin (${p.k}) must not overlap room number ${l.num}`);
      }
    }
  }
  assert.doesNotMatch(markup, /class="map-heading"/, `floor ${floor} must place floor info inside SVG top-left instead of a separate header bar`);
  assert.doesNotMatch(markup, /class="facility-label|class="map-label|class="wing-range/, `floor ${floor} must keep map interior text minimal without cluttering labels`);
  const hudMatch = markup.match(/data-hud-bounds="([0-9.]+),([0-9.]+),([0-9.]+),([0-9.]+)"/);
  assert.ok(hudMatch, `floor ${floor} must render top-left SVG map HUD`);
  const [hx, hy, hw, hh] = hudMatch.slice(1).map(Number);
  assert.ok(hx + hw <= 202 && hy + hh <= 440, `floor ${floor} HUD (${hx},${hy},${hw}x${hh}) must stay inside the empty top-left void`);
  for (const scenario of [
    {label: 'desktop wide 100%', rectWidth: 1400, rectHeight: 600, view: {x: 0, y: 0, width: 960, height: 600}},
    {label: 'mobile portrait 100%', rectWidth: 360, rectHeight: 380, view: {x: 0, y: 0, width: 960, height: 600}},
    {label: 'desktop wide 160%', rectWidth: 1400, rectHeight: 600, view: INITIAL_MAP_CAMERA_VIEW},
    {label: 'mobile portrait 160%', rectWidth: 360, rectHeight: 380, view: INITIAL_MAP_CAMERA_VIEW}
  ]) {
    const fit = computeHudViewportTransform({
      rectWidth: scenario.rectWidth,
      rectHeight: scenario.rectHeight,
      view: scenario.view,
      hudBounds: [hx, hy, hw, hh],
      marginPx: 10
    });
    assert.ok(fit, `HUD viewport transform must compute for ${scenario.label}`);
    const letterboxX = (scenario.rectWidth - scenario.view.width * fit.pxPerUnit) / 2;
    const letterboxY = (scenario.rectHeight - scenario.view.height * fit.pxPerUnit) / 2;
    const screenLeft = letterboxX + ((hx * fit.scale + fit.translateX) - scenario.view.x) * fit.pxPerUnit;
    const screenTop = letterboxY + ((hy * fit.scale + fit.translateY) - scenario.view.y) * fit.pxPerUnit;
    assert.ok(Math.abs(screenLeft - 10) < 0.01, `${scenario.label}: HUD must pin to left=10px (got ${screenLeft})`);
    assert.ok(Math.abs(screenTop - 10) < 0.01, `${scenario.label}: HUD must pin to top=10px (got ${screenTop})`);
  }
  const fpVertices = [...String(plan.customPlan?.footprintPath || '').matchAll(/[ML]\s*([0-9.-]+)\s+([0-9.-]+)/g)].map(m => [Number(m[1]), Number(m[2])]);
  assert.ok(fpVertices.length > 10, `floor ${floor} customPlan footprintPath must define palace vertices`);
  for (const [px, py] of fpVertices) {
    assert.equal(px >= hx && px <= hx + hw && py >= hy && py <= hy + hh, false, `floor ${floor} HUD must never overlap palace geometry`);
  }
  assert.doesNotMatch(markup, /route-arrow|marker-end|pin-number/, `floor ${floor} must not render a dummy route`);
  assert.doesNotMatch(markup, /概略|検証用/, `floor ${floor} must not retain legacy schematic copy`);
}

const firstFloor = floorMapMarkup({floor:1, floorLabel:'1階', works, selectedId:'mona'});
assert.match(firstFloor, /data-map-work="mona"/, 'verified artwork room marker should render');
assert.match(firstFloor, /class="artwork-pin\b/, 'artwork markers must render');
assert.match(firstFloor, /class="artwork-pin-core/, 'artwork markers need a high-contrast center');
assert.match(firstFloor, /pin-dest/, 'destination pin should use teardrop destination style');
assert.match(firstFloor, /room-node is-selected/, 'selected artwork room should use a non-colour outline state');

// Every room-mapped work's destination anchor must stay strictly inside its target room and never overlap room numbers
const checkedRooms = new Set();
for (const work of works) {
  const roomNum = work.room ? String(work.room) : '';
  if (!roomNum || typeof work.floor !== 'number') continue;
  const key = `${work.floor}:${roomNum}`;
  if (checkedRooms.has(key)) continue;
  const plan = floorGeoData.floors[String(work.floor)];
  const room = plan?.rooms?.find(r => String(r.number) === roomNum);
  if (!room) continue;
  checkedRooms.add(key);
  const svg = floorMapMarkup({floor: work.floor, floorLabel: `${work.floor}階`, works, selectedId: work.id, routeWorkIds: [work.id], viewedIds: []});
  const destPin = extractPins(svg).find(p => p.k === 'dest');
  assert.ok(destPin, `destination pin must render for ${work.id} (room ${roomNum})`);
  const rb = roomBounds(room);
  assert.ok(
    destPin.ax >= rb.x0 - 0.5 && destPin.ax <= rb.x1 + 0.5 && destPin.ay >= rb.y0 - 0.5 && destPin.ay <= rb.y1 + 0.5,
    `${work.id} (room ${roomNum}, floor ${work.floor}) destination anchor (${destPin.ax},${destPin.ay}) must stay inside room bounds`
  );
  const roomLabels = [...svg.matchAll(/data-room-label="([^"]+)" x="([0-9.]+)" y="([0-9.]+)"/g)]
    .map(m => ({num: m[1], x0: Number(m[2]) - 11, y0: Number(m[3]) - 8, x1: Number(m[2]) + 11, y1: Number(m[3]) + 2}));
  for (const l of roomLabels) {
    const hit = !(destPin.x1 <= l.x0 || destPin.x0 >= l.x1 || destPin.y1 <= l.y0 || destPin.y0 >= l.y1);
    assert.equal(hit, false, `${work.id} (room ${roomNum}, dir=${destPin.dir}) destination pin must not overlap room number ${l.num}`);
  }
}

const viewedFloor = floorMapMarkup({floor:1, floorLabel:'1階', works, selectedId:'mona', routeWorkIds:['victory','mona','liberty'], viewedIds:['victory']});
assert.match(viewedFloor, /pin-viewed/, 'viewed route stop must render green viewed pin');
assert.match(viewedFloor, /pin-check/, 'viewed route stop must render checkmark');
assert.match(viewedFloor, /pin-route/, 'unvisited route stop must render blue route pin');

const wcPickFloor = floorMapMarkup({floor:1, floorLabel:'1階', works, selectedId:null, facilityFilter:'wc'});
assert.match(wcPickFloor, /facility-pick-mode/, 'facility pickup mode should activate on SVG');
assert.match(wcPickFloor, /pick-wc/, 'toilet pickup mode should highlight WC markers');
assert.match(wcPickFloor, /is-picked/, 'matching facility markers must be marked as picked');
for (const mobType of ['elevator', 'escalator', 'stairs-up', 'stairs-down', 'stairs-both']) {
  assert.doesNotMatch(
    wcPickFloor,
    new RegExp(`facility-${mobType}[^"]*is-dimmed`),
    `${mobType} must remain always visible (not dimmed) even during WC pickup`
  );
}

const cafePickFloor = floorMapMarkup({floor:2, floorLabel:'2階', works, selectedId:null, facilityFilter:'cafe'});
assert.match(cafePickFloor, /facility-pick-mode/, 'cafe pickup mode should activate on SVG');

const warningFloor = floorMapMarkup({floor:1, floorLabel:'1階', works, selectedId:null, roomNotices:[{floor:1,room:'711',label:'重要情報'}]});
assert.match(warningFloor, /class="room-alert"/, 'a room-specific warning can render without adding a global map overlay');

const navigation = buildNavigationView(navigationIndex, {journeyStartNodeId:'work:victory', currentNodeId:'door:f1:703', destinationNodeId:'work:venus'});
const routedFloor = floorMapMarkup({floor:1, floorLabel:'1階', works, selectedId:'venus', navigation});
const destinationFloor = floorMapMarkup({floor:0, floorLabel:'地上階', works, selectedId:'venus', navigation});
assert.match(routedFloor, /class="route-active"/, 'active route should render');
assert.match(routedFloor, /class="route-passed"/, 'passed route should render');
assert.match(routedFloor, /class="floor-transition is-leaving"/, 'floor transition should render');
assert.match(routedFloor, /最後に確認した地点/, 'explicit non-GPS location label should render');
assert.match(destinationFloor, /class="route-destination"/, 'next artwork should render above the route line on its floor');

const routeIds = ['victory','mona','liberty'];
const initialProgress = navigationStateFromRoute(navigationIndex, routeIds);
const initialNavigation = buildNavigationView(navigationIndex, initialProgress);
const entranceFloor = floorMapMarkup({floor:-2, floorLabel:'−2階', works, selectedId:'victory', navigation:initialNavigation, routeWorkIds:routeIds});
assert.match(entranceFloor, /class="route-active"/, 'entrance to first work must be the active route');
const initialFirstFloor = floorMapMarkup({floor:1, floorLabel:'1階', works, selectedId:'victory', navigation:initialNavigation, routeWorkIds:routeIds});
assert.doesNotMatch(initialFirstFloor, /class="route-planned"/, 'future pale-blue route lines must not clutter the map');
assert.match(initialFirstFloor, /次の目的地/, 'the next destination must be visually identified');
assert.match(initialFirstFloor, /1作品目へ/, 'the blue route legend must identify the first displayed artwork');

const selectedSecondNavigation = buildNavigationView(navigationIndex, navigationStateForSelection(navigationIndex, routeIds, 'mona'));
const selectedSecondFloor = floorMapMarkup({floor:1, floorLabel:'1階', works, selectedId:'mona', navigation:selectedSecondNavigation, routeWorkIds:routeIds});
assert.match(selectedSecondFloor, /区間の開始地点/, 'selected leg must label its previous work as the start');
assert.match(selectedSecondFloor, /class="route-passed"/, 'legs before the selected work must be dotted');
assert.match(selectedSecondFloor, /class="route-active"/, 'the selected work leg must be emphasized');
assert.doesNotMatch(selectedSecondFloor, /class="route-planned"/, 'legs after the selected work must not draw pale-blue lines');
assert.match(selectedSecondFloor, /2作品目へ/, 'the blue route legend must follow the displayed artwork number');

const victoryProgress = advanceOnRouteAudio(navigationIndex, initialProgress, routeIds, 'victory').navigation;
const arrivedProgress = advanceOnRouteAudio(navigationIndex, victoryProgress, routeIds, 'mona').navigation;
const arrivedNavigation = buildNavigationView(navigationIndex, arrivedProgress);
const arrivedFloor = floorMapMarkup({floor:1, floorLabel:'1階', works, selectedId:'liberty', navigation:arrivedNavigation});
assert.match(arrivedFloor, /推定現在地/, 'audio arrival should change the location label');
assert.match(arrivedFloor, /class="route-passed"/, 'arrived leg should remain as a dotted route');
assert.match(arrivedFloor, /class="route-active"/, 'the newly calculated next leg should render');

console.log('floor map contract: passed');

// Pin grouping: rooms whose pins would overlap are drawn as one "N件" marker; tapping it fans the pins out
// around it (each with a dotted line to its room). Pins are drawn 1.3x so their numbers beat room numbers.
{
  const anchors1 = floorGeoData.floors['1'].roomAnchors;
  const mapped1 = works.filter(w => w.floor === 1 && w.locationPrecision === 'room' && anchors1[String(w.room)]);
  const markup = floorMapMarkup({floor: 1, floorLabel: '1階', works, selectedId: 'mona', routeWorkIds: mapped1.map(w => w.id)});
  assert.match(markup, /<svg id="floor-map"[^>]*data-map-floor="1"/, 'floor map SVG must store floor key in data-map-floor');
  assert.doesNotMatch(markup, /<svg id="floor-map"[^>]*\bdata-floor=/, 'floor map SVG must not reuse data-floor (reserved for floor tab buttons)');
  const groups = [...markup.matchAll(/data-pin-kind="cluster"[^>]*data-room-works="([^"]*)" data-cluster="(\d+)"/g)];
  assert.ok(groups.length > 0, 'overlapping pins must be grouped into "N件" markers');
  assert.match(markup, /data-pin-kind="dest"[^>]*data-map-work="mona"/, 'the destination pin must never be grouped');
  assert.match(markup, /class="cluster-count"[^>]*>\d+件</, 'a group must show how many works it holds');
  assert.match(markup, /data-pin-kind="route"[^>]*transform="translate\([0-9. ]+\) scale\(1\.3\)"|transform="translate\([0-9. ]+\) scale\(1\.3\)"[^>]*data-pin-kind="route"/, 'pins must be drawn 1.3x larger');
  const ids = [...markup.matchAll(/data-room-works="([^"]*)"/g)].flatMap(m => m[1].split(',').filter(Boolean));
  assert.equal(new Set(ids).size, ids.length, 'no work may appear in two markers');
  assert.equal(ids.length, mapped1.length, 'every mapped work must be reachable from exactly one marker');
  for (const [, groupIds, index] of groups) {
    const spider = clusterSpiderMarkup(Number(index));
    const spiderIds = [...spider.matchAll(/data-room-works="([^"]*)"/g)].flatMap(m => m[1].split(',').filter(Boolean));
    assert.deepEqual([...spiderIds].sort(), groupIds.split(',').sort(), `group ${index}: fanning out must show a pin for every work of the group`);
    const rooms = (spider.match(/data-map-work=/g) || []).length;
    assert.equal((spider.match(/class="spider-leg"/g) || []).length, rooms, `group ${index}: every fanned-out pin needs a line to its room`);
    for (const [, pxStr, pyStr] of spider.matchAll(/data-pin-pos="([0-9.-]+),([0-9.-]+)"/g)) {
      const px = Number(pxStr), py = Number(pyStr);
      assert.ok(px >= 14 && px <= 946 && py >= 40 && py <= 592, `group ${index}: fanned-out pin (${px},${py}) must stay inside viewBox`);
    }
  }
}

// Short route leg (e.g. 711 Mona Lisa -> adjacent Denon center elevator to Floor 0):
// Keep artwork pins anchored at their own rooms (no sideways jump/leader clutter); instead, draw active route
// + direction arrow + route callouts above artworks/labels, soften overlapping non-destination pins, and keep
// callouts non-overlapping and zoom-scaled via .callout-body.
{
  const shortNav = buildNavigationView(navigationIndex, {
    journeyStartNodeId: 'entrance:pyramid:fm2',
    currentNodeId: 'work:mona',
    destinationNodeId: 'work:venus',
    routeWorkIds: ['victory', 'liberty', 'mona', 'venus'],
    passedNodeGroups: [['entrance:pyramid:fm2', 'work:mona']],
    lastConfirmedMethod: 'audio'
  }, {preferElevator: true});
  const shortMarkup = floorMapMarkup({
    floor: 1,
    floorLabel: '1階',
    works,
    selectedId: 'venus',
    navigation: shortNav,
    routeWorkIds: ['victory', 'liberty', 'mona', 'venus']
  });
  assert.ok(
    shortMarkup.indexOf('layer-route-active') > shortMarkup.indexOf('layer-artworks')
      && shortMarkup.indexOf('layer-route-callouts') > shortMarkup.indexOf('layer-route-active')
      && shortMarkup.indexOf('layer-route-callouts') > shortMarkup.indexOf('layer-labels'),
    'active route and route callouts must render above artworks and room labels'
  );
  assert.match(shortMarkup, /class="route-dir-arrow callout-body"/, 'active route segment must render a zoom-scaled direction arrow');
  assert.match(shortMarkup, /<g class="callout-body">/, 'route callouts must wrap contents in .callout-body for zoom scaling');
  assert.doesNotMatch(shortMarkup, /class="pin-leader"/, 'pins must stay at their room without sideways leader lines');
  const parseBox = str => {
    const [x0, y0, x1, y1] = str.split(',').map(Number);
    return {x0, y0, x1, y1};
  };
  const overlap = (a, b) => !(a.x1 <= b.x0 || a.x0 >= b.x1 || a.y1 <= b.y0 || a.y0 >= b.y1);
  const currentBoxMatch = shortMarkup.match(/data-callout-kind="current" data-callout-box="([^"]+)"/);
  const transBoxMatch = shortMarkup.match(/data-callout-kind="transition" data-callout-box="([^"]+)"/);
  assert.ok(currentBoxMatch && transBoxMatch, 'both current and transition callout boxes must be rendered');
  const currentBox = parseBox(currentBoxMatch[1]);
  const transBox = parseBox(transBoxMatch[1]);
  assert.equal(overlap(currentBox, transBox), false, `現在地 pill and EV transition pill must not overlap: ${currentBoxMatch[1]} vs ${transBoxMatch[1]}`);
  const monaMarker = shortMarkup.match(/<g class="([^"]*)"[^>]*data-pin-pos="([0-9.-]+),([0-9.-]+)" data-map-work="mona"/);
  assert.ok(monaMarker, '711 pin must be rendered');
  const monaClasses = monaMarker[1];
  const mx = Number(monaMarker[2]);
  assert.ok(Math.abs(mx - 557.5) <= 20, `711 pin must stay near room 711 (x=557.5), got x=${mx}`);
  assert.match(monaClasses, /\bis-route-yielding\b/, 'non-destination pin overlapping active route/callouts must visually yield');
}

// Camera preservation across floor switches: zooming/panning on floor 0 keeps the exact viewBox on floor 1 and -1
{
  setMapCameraView({x: 240, y: 150, width: 480, height: 300});
  const cam = getMapCameraView();
  assert.equal(getMapZoomPercent(), 200, 'zoom percent must reflect shared camera view');
  const expectedAttr = `viewBox="${cam.x} ${cam.y} ${cam.width} ${cam.height}"`;
  const floor0Svg = floorMapMarkup({floor: 0, floorLabel: '0階', works, selectedId: null, navigation: null});
  const floor1Svg = floorMapMarkup({floor: 1, floorLabel: '1階', works, selectedId: null, navigation: null});
  const floorM1Svg = floorMapMarkup({floor: -1, floorLabel: '−1階', works, selectedId: null, navigation: null});
  assert.ok(floor0Svg.includes(expectedAttr), 'floor 0 markup must render with preserved camera viewBox');
  assert.ok(floor1Svg.includes(expectedAttr), 'switching to floor 1 must preserve exact camera viewBox without reset');
  assert.ok(floorM1Svg.includes(expectedAttr), 'switching to floor -1 must preserve exact camera viewBox without reset');
  resetMapCameraView();
  assert.equal(getMapZoomPercent(), 100, 'resetMapCameraView must restore 100% view');
}

// Orthogonal route geometry: every rendered route polyline edge must be strictly horizontal or vertical
{
  const diagonal = orthogonalizePoints([[520, 370], [558, 369], [558, 290], [634, 220]]);
  assert.ok(diagonal.length >= 3, 'orthogonalized route must contain right-angle segments');
  assert.deepEqual(diagonal[0], [520, 370], 'route start anchor must stay exact');
  assert.deepEqual(diagonal.at(-1), [634, 220], 'route end anchor must stay exact');
  for (let i = 0; i < diagonal.length - 1; i += 1) {
    const [x1, y1] = diagonal[i];
    const [x2, y2] = diagonal[i + 1];
    assert.ok(x1 === x2 || y1 === y2, `segment ${i} must be strictly horizontal or vertical: (${x1},${y1})->(${x2},${y2})`);
  }
  const f0Nav = buildNavigationView(navigationIndex, navigationStateForSelection(navigationIndex, ['venus', 'victory', 'mona'], 'victory'));
  const f0Markup = floorMapMarkup({floor: 0, floorLabel: '0階', works, selectedId: 'victory', navigation: f0Nav, routeWorkIds: ['venus', 'victory', 'mona']});
  for (const match of f0Markup.matchAll(/<polyline class="route-(?:active|passed)" points="([^"]+)"/g)) {
    const pts = match[1].trim().split(/\s+/).map(pair => pair.split(',').map(Number));
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[i + 1];
      assert.ok(x1 === x2 || y1 === y2, `rendered floor-0 route edge must be orthogonal: (${x1},${y1})->(${x2},${y2})`);
    }
  }
}
