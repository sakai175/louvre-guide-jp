import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(relativePath) {
  return fs.readFileSync(path.join(projectRoot, relativePath));
}

function hash(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 12);
}

function duplicates(values) {
  const seen = new Set();
  const duplicate = new Set();
  for (const value of values) {
    if (seen.has(value)) duplicate.add(value);
    seen.add(value);
  }
  return [...duplicate];
}

function countBy(values, keyOf) {
  const result = {};
  for (const value of values) {
    const key = String(keyOf(value) ?? 'unknown');
    result[key] = (result[key] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}

function findGit() {
  const direct = spawnSync('git', ['--version'], { encoding: 'utf8' });
  if (!direct.error) return 'git';
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return null;
  const root = path.join(process.env.LOCALAPPDATA, 'GitHubDesktop');
  if (!fs.existsSync(root)) return null;
  return fs.readdirSync(root).filter((name) => name.startsWith('app-')).sort().reverse()
    .map((name) => path.join(root, name, 'resources', 'app', 'git', 'cmd', 'git.exe'))
    .find((candidate) => fs.existsSync(candidate)) ?? null;
}

function headJson(relativePath) {
  const git = findGit();
  if (!git) return null;
  const result = spawnSync(git, ['show', `HEAD:${relativePath}`], {
    cwd: projectRoot,
    encoding: 'utf8',
    maxBuffer: 30 * 1024 * 1024,
  });
  if (result.status !== 0) return null;
  try {
    return JSON.parse(result.stdout);
  } catch {
    return null;
  }
}

function diffKeys(current, previous, keyOf) {
  if (!previous) return { added: '比較不可', changed: '比較不可', removed: '比較不可' };
  const currentMap = new Map(current.map((value) => [keyOf(value), JSON.stringify(value)]));
  const previousMap = new Map(previous.map((value) => [keyOf(value), JSON.stringify(value)]));
  return {
    added: [...currentMap.keys()].filter((key) => !previousMap.has(key)),
    changed: [...currentMap.keys()].filter((key) => previousMap.has(key) && currentMap.get(key) !== previousMap.get(key)),
    removed: [...previousMap.keys()].filter((key) => !currentMap.has(key)),
  };
}

function compactDiff(diff) {
  if (typeof diff.added === 'string') return diff;
  const compact = {};
  for (const [name, values] of Object.entries(diff)) {
    compact[name] = values.length <= 12 ? values : [...values.slice(0, 12), `…ほか${values.length - 12}件`];
  }
  return compact;
}

function inspectAudio() {
  const relativePath = 'src/r2-audio-manifest.json';
  const buffer = read(relativePath);
  const data = JSON.parse(buffer);
  const trackEntries = Object.entries(data.tracks ?? {});
  const urls = trackEntries.flatMap(([workId, languages]) =>
    Object.entries(languages).map(([language, url]) => ({ workId, language, url })));
  const previous = headJson(relativePath);
  return {
    file: relativePath,
    sha256: hash(buffer),
    works: trackEntries.length,
    tracks: urls.length,
    languages: countBy(urls, (item) => item.language),
    duplicateUrls: duplicates(urls.map((item) => item.url)),
    invalidUrls: urls.filter((item) => typeof item.url !== 'string' || !item.url.endsWith('.mp3'))
      .map((item) => `${item.workId}:${item.language}`),
    diffFromHead: compactDiff(diffKeys(
      trackEntries.map(([workId, languages]) => ({ workId, languages })),
      previous ? Object.entries(previous.tracks ?? {}).map(([workId, languages]) => ({ workId, languages })) : null,
      (item) => item.workId,
    )),
  };
}

function edgeKey(edge) {
  return `${edge.from}->${edge.to}:${edge.kind ?? 'unknown'}`;
}

function inspectNavigation() {
  const relativePath = 'src/navigation-graph.json';
  const buffer = read(relativePath);
  const data = JSON.parse(buffer);
  const nodes = data.nodes ?? [];
  const edges = data.edges ?? [];
  const previous = headJson(relativePath);
  return {
    file: relativePath,
    sha256: hash(buffer),
    nodes: nodes.length,
    edges: edges.length,
    nodesByFloor: countBy(nodes, (node) => node.floor),
    edgesByKind: countBy(edges, (edge) => edge.kind),
    unavailableEdges: edges.filter((edge) => edge.available === false).length,
    duplicateNodeIds: duplicates(nodes.map((node) => node.id)),
    duplicateEdges: duplicates(edges.map(edgeKey)),
    nodeDiffFromHead: compactDiff(diffKeys(nodes, previous?.nodes ?? null, (node) => node.id)),
    edgeDiffFromHead: compactDiff(diffKeys(edges, previous?.edges ?? null, edgeKey)),
  };
}

async function inspectFloorMap() {
  const relativePath = 'src/floor-map-geo.js';
  const buffer = read(relativePath);
  const moduleUrl = `${pathToFileURL(path.join(projectRoot, relativePath)).href}?inspect=${Date.now()}`;
  const { floorGeoData } = await import(moduleUrl);
  const floors = Object.entries(floorGeoData.floors ?? floorGeoData.floorData ?? {});
  const floorRows = floors.map(([floor, data]) => ({ floor, ...data }));
  return {
    file: relativePath,
    sha256: hash(buffer),
    floors: floorRows.length,
    rooms: floorRows.reduce((sum, floor) => sum + (floor.rooms?.length ?? 0), 0),
    facilities: floorRows.reduce((sum, floor) => sum + (floor.facilities?.length ?? 0), 0),
    verticalLinks: floorGeoData.verticalLinks?.length ?? 0,
  };
}

const requested = new Set(process.argv.slice(2).filter((arg) => !arg.startsWith('-')));
const includeAll = requested.size === 0 || requested.has('all');
const report = {};

if (includeAll || requested.has('audio')) report.audio = inspectAudio();
if (includeAll || requested.has('navigation')) report.navigation = inspectNavigation();
if (includeAll || requested.has('maps')) report.maps = await inspectFloorMap();

if (Object.keys(report).length === 0) {
  console.error('対象を指定してください: audio / navigation / maps / all');
  process.exit(1);
}

console.log(JSON.stringify(report, null, 2));
