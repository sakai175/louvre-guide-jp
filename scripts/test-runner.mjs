import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const logPath = path.join(projectRoot, 'tmp', 'test-results.log');
const cachePath = path.join(projectRoot, 'tmp', 'test-cache.json');

const tests = [
  ['map-contract', 'test/map-contract.mjs'],
  ['navigation', 'test/navigation.mjs'],
  ['route-progress', 'test/route-progress.mjs'],
  ['location-support', 'test/location-support.mjs'],
  ['my-plan', 'test/my-plan.mjs'],
  ['ui-contract', 'test/ui-contract.mjs'],
  ['catalog', 'test/catalog.mjs'],
  ['i18n', 'test/i18n.mjs'],
  ['cloud-sync', 'test/cloud-sync.mjs'],
  ['plan-share', 'test/plan-share.mjs'],
  ['bulk-save', 'test/bulk-save.mjs'],
  ['billing', 'test/billing.mjs'],
  ['r2-audio', 'test/r2-audio.mjs'],
];

const nonAppPatterns = [
  /^AGENTS\.md$/,
  /^README\.md$/,
  /^docs\//,
  /^\.github\/(?!workflows\/deploy-pages\.yml$)/,
  /^scripts\/(?:agent-context|inspect-generated-data)\.mjs$/,
  /^tmp\//,
];

const fullSuitePatterns = [
  /^package\.json$/,
  /^\.github\/workflows\/deploy-pages\.yml$/,
  /^scripts\/test-runner\.mjs$/,
];

function normalize(value) {
  return value.replaceAll('\\', '/').replace(/^\.\//, '');
}

function relativeToProject(absolutePath) {
  return normalize(path.relative(projectRoot, absolutePath));
}

function resolveRelative(fromFile, specifier) {
  const base = path.resolve(projectRoot, path.dirname(fromFile), specifier);
  const candidates = [base, `${base}.js`, `${base}.mjs`, `${base}.json`, path.join(base, 'index.js')];
  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) ?? null;
}

function templatePattern(fromFile, specifier) {
  const marker = specifier.indexOf('${');
  if (marker < 0) return null;
  const prefix = specifier.slice(0, marker);
  const suffix = specifier.slice(specifier.lastIndexOf('}') + 1);
  const absolutePrefix = path.resolve(projectRoot, path.dirname(fromFile), prefix);
  const relativePrefix = relativeToProject(absolutePrefix).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedSuffix = suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${relativePrefix}[^/]+${escapedSuffix}$`);
}

function dependencyInfo(testFile) {
  const files = new Set();
  const prefixes = new Set();
  const patterns = [];
  const visited = new Set();

  function addSpecifier(fromFile, specifier, traverse = true) {
    if (!specifier.startsWith('.')) return;
    const dynamicPattern = templatePattern(fromFile, specifier);
    if (dynamicPattern) {
      patterns.push(dynamicPattern);
      return;
    }
    const absolute = path.resolve(projectRoot, path.dirname(fromFile), specifier);
    if (specifier.endsWith('/') || (fs.existsSync(absolute) && fs.statSync(absolute).isDirectory())) {
      prefixes.add(`${relativeToProject(absolute).replace(/\/$/, '')}/`);
      return;
    }
    const resolved = resolveRelative(fromFile, specifier);
    if (!resolved) return;
    const relative = relativeToProject(resolved);
    files.add(relative);
    if (traverse && /\.(?:js|mjs)$/.test(relative)) walk(relative);
  }

  function walk(relativeFile) {
    if (visited.has(relativeFile)) return;
    visited.add(relativeFile);
    files.add(relativeFile);
    const absolute = path.join(projectRoot, relativeFile);
    if (!fs.existsSync(absolute) || !/\.(?:js|mjs)$/.test(relativeFile)) return;
    const source = fs.readFileSync(absolute, 'utf8');

    for (const match of source.matchAll(/\b(?:from|import)\s*['"]([^'"]+)['"]/g)) {
      addSpecifier(relativeFile, match[1]);
    }
    for (const match of source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      addSpecifier(relativeFile, match[1]);
    }
    for (const match of source.matchAll(/\bimport\(\s*`([^`]+)`\s*\)/g)) {
      addSpecifier(relativeFile, match[1]);
    }
    for (const match of source.matchAll(/new URL\(\s*(['"`])([\s\S]*?)\1\s*,\s*import\.meta\.url\s*\)/g)) {
      addSpecifier(relativeFile, match[2], false);
    }
  }

  walk(testFile);
  return { files, prefixes, patterns };
}

const dependencies = new Map(tests.map(([name, testFile]) => [name, dependencyInfo(testFile)]));

function dependsOn(testName, changedFile) {
  const dependency = dependencies.get(testName);
  return dependency.files.has(changedFile) ||
    [...dependency.prefixes].some((prefix) => changedFile.startsWith(prefix)) ||
    dependency.patterns.some((pattern) => pattern.test(changedFile));
}

function findGit() {
  const direct = spawnSync('git', ['--version'], { encoding: 'utf8' });
  if (!direct.error) return 'git';
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return null;
  const desktopRoot = path.join(process.env.LOCALAPPDATA, 'GitHubDesktop');
  if (!fs.existsSync(desktopRoot)) return null;
  return fs.readdirSync(desktopRoot)
    .filter((name) => name.startsWith('app-'))
    .sort()
    .reverse()
    .map((name) => path.join(desktopRoot, name, 'resources', 'app', 'git', 'cmd', 'git.exe'))
    .find((candidate) => fs.existsSync(candidate)) ?? null;
}

function gitLines(git, args) {
  const result = spawnSync(git, args, { cwd: projectRoot, encoding: 'utf8' });
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || 'git実行失敗').trim());
  return result.stdout.split(/\r?\n/).map(normalize).filter(Boolean);
}

function changedFiles() {
  const git = findGit();
  if (!git) throw new Error('git実行ファイルが見つかりません');
  return [...new Set([
    ...gitLines(git, ['diff', '--name-only', 'HEAD']),
    ...gitLines(git, ['diff', '--cached', '--name-only']),
    ...gitLines(git, ['ls-files', '--others', '--exclude-standard']),
  ])];
}

function expandedChanges(files) {
  const expanded = new Set(files);
  if (files.some((file) => file === 'scripts/build-floor-maps.mjs' || file.startsWith('scripts/map-builder/'))) {
    expanded.add('src/floor-map-geo.js');
    expanded.add('src/navigation-graph.json');
  }
  if (files.some((file) => file.startsWith('public/audio/'))) {
    expanded.add('src/r2-audio-manifest.json');
  }
  if (files.some((file) => file.startsWith('public/images/'))) {
    expanded.add('src/works.json');
  }
  return [...expanded];
}

function selectTests(files) {
  if (files.length === 0) return { selected: [], reason: '変更ファイルなし' };
  if (files.some((file) => fullSuitePatterns.some((pattern) => pattern.test(file)))) {
    return { selected: tests, reason: 'テスト実行基盤または公開設定の変更' };
  }
  const expanded = expandedChanges(files);
  const selected = tests.filter(([name, testFile]) =>
    files.includes(testFile) || expanded.some((file) => dependsOn(name, file)));
  const known = files.filter((file) =>
    nonAppPatterns.some((pattern) => pattern.test(file)) ||
    tests.some(([name, testFile]) => file === testFile || dependsOn(name, file)) ||
    expandedChanges([file]).some((expandedFile) =>
      tests.some(([name]) => dependsOn(name, expandedFile))));
  const unknown = files.filter((file) => !known.includes(file));
  if (unknown.length > 0) {
    return { selected: tests, reason: `未分類ファイルを検出: ${unknown.join(', ')}` };
  }
  return { selected, reason: `依存グラフで変更${files.length}ファイルから選択` };
}

function walkFiles(relativeDirectory) {
  const absoluteDirectory = path.join(projectRoot, relativeDirectory);
  if (!fs.existsSync(absoluteDirectory)) return [];
  return fs.readdirSync(absoluteDirectory, { withFileTypes: true }).flatMap((entry) => {
    const relative = normalize(path.join(relativeDirectory, entry.name));
    return entry.isDirectory() ? walkFiles(relative) : [relative];
  });
}

function testFingerprint() {
  const files = [
    ...walkFiles('src'),
    ...walkFiles('test'),
    ...walkFiles('scripts/map-builder'),
    ...walkFiles('supabase'),
    '.env.example',
    'index.html',
    'package.json',
    'public/sw.js',
    'scripts/build-floor-maps.mjs',
    'scripts/test-runner.mjs',
  ].filter((relative) => fs.existsSync(path.join(projectRoot, relative))).sort();
  const digest = crypto.createHash('sha256');
  for (const relative of files) {
    digest.update(relative);
    digest.update(fs.readFileSync(path.join(projectRoot, relative)));
  }
  return digest.digest('hex');
}

function cachedFullResult(fingerprint) {
  if (!fs.existsSync(cachePath)) return false;
  try {
    const cache = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    return cache.fingerprint === fingerprint && cache.passed === tests.length;
  } catch {
    return false;
  }
}

function failureExcerpt(output, maxLines = 30) {
  return output.split(/\r?\n/).filter((line) => line.trim()).slice(-maxLines).join('\n');
}

const args = process.argv.slice(2);
const changedMode = args.includes('--changed');
const planOnly = args.includes('--plan');
const noCache = args.includes('--no-cache');
const filesIndex = args.indexOf('--files');
let selected = tests;
let selectionReason = '全件実行';
let files = [];

if (changedMode) {
  try {
    files = filesIndex >= 0
      ? args.slice(filesIndex + 1).filter((arg) => !arg.startsWith('-')).map(normalize)
      : changedFiles();
    ({ selected, reason: selectionReason } = selectTests(files));
  } catch (error) {
    selectionReason = `差分取得失敗のため全件実行: ${error.message}`;
  }
}

if (planOnly) {
  console.log(`tests: ${selected.length} selected (${selectionReason})`);
  if (selected.length > 0) console.log(`targets: ${selected.map(([name]) => name).join(', ')}`);
  process.exit(0);
}

if (selected.length === 0) {
  console.log(`tests: 0 selected (${selectionReason})`);
  process.exit(0);
}

const isFullSuite = selected.length === tests.length;
const fingerprint = isFullSuite ? testFingerprint() : null;
if (isFullSuite && !noCache && cachedFullResult(fingerprint)) {
  console.log(`tests: ${tests.length}/${tests.length} passed (cached; source unchanged)`);
  console.log(`details: ${path.relative(projectRoot, logPath).replaceAll('\\', '/')}`);
  process.exit(0);
}

fs.mkdirSync(path.dirname(logPath), { recursive: true });
const startedAt = Date.now();
const logs = [`selection: ${selectionReason}`, `files: ${files.join(', ') || '(all)'}`, ''];
let passed = 0;

for (const [name, testFile] of selected) {
  const result = spawnSync(process.execPath, [testFile], {
    cwd: projectRoot,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  logs.push(`## ${name} (exit ${result.status ?? 1})`, output.trim(), '');
  if (result.status === 0) {
    passed += 1;
    continue;
  }
  fs.writeFileSync(logPath, `${logs.join('\n')}\n`, 'utf8');
  console.error(`tests: ${passed}/${selected.length} passed; failed: ${name}`);
  console.error(failureExcerpt(output));
  console.error(`details: ${path.relative(projectRoot, logPath).replaceAll('\\', '/')}`);
  process.exit(result.status ?? 1);
}

fs.writeFileSync(logPath, `${logs.join('\n')}\n`, 'utf8');
if (isFullSuite) {
  fs.writeFileSync(cachePath, `${JSON.stringify({ fingerprint, passed, completedAt: new Date().toISOString() }, null, 2)}\n`, 'utf8');
}
const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
console.log(`tests: ${passed}/${selected.length} passed (${seconds}s; ${selectionReason})`);
console.log(`details: ${path.relative(projectRoot, logPath).replaceAll('\\', '/')}`);
