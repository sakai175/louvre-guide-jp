import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, '..');
const specPath = path.join(projectRoot, 'README.md');
const agentRulesPath = path.join(projectRoot, 'AGENTS.md');
const maxAgentRuleLines = 90;

const scopes = {
  deploy: {
    description: '検証、ビルド、GitHub Pages公開',
    note: '公開版は main への push で GitHub Actions が npm test、npm run build、GitHub Pages配信を実行する。',
    ranges: [['## 6.', null]],
  },
  architecture: {
    description: 'ファイル責務、ブランチ、生成物',
    ranges: [['## 1.', '## 3.']],
  },
  maps: {
    description: 'フロア形状、施設、ピン、表示規則',
    ranges: [['## 3.', '## 4.']],
  },
  routing: {
    description: '上下階リンク、経路探索、最適化',
    ranges: [['## 4.', '## 5.']],
  },
  ui: {
    description: '画面、文言、レスポンシブ、必須・不採用機能',
    ranges: [['## 5.', '### 5-1.']],
  },
  billing: {
    description: 'Web/iOS/Android、RevenueCat、端末制限',
    ranges: [['### 5-1.', '### 5-2.']],
  },
  audio: {
    description: 'R2音声、マニフェスト、同期',
    ranges: [['### 5-2.', '### 5-3.']],
  },
  onboarding: {
    description: '初回ガイドとデモ状態分離',
    ranges: [['### 5-3.', '## 6.']],
  },
  test: {
    description: 'テスト、安全運用',
    ranges: [['## 6.', null]],
  },
};

function printList() {
  console.log('利用可能なコンテキストスコープ:');
  for (const [name, scope] of Object.entries(scopes)) {
    console.log(`  ${name.padEnd(12)} ${scope.description}`);
  }
}

function findHeading(lines, prefix, from = 0) {
  return lines.findIndex((line, index) => index >= from && line.startsWith(prefix));
}

function resolveRange(lines, startPrefix, endPrefix) {
  const start = findHeading(lines, startPrefix);
  if (start < 0) throw new Error(`開始見出しが見つかりません: ${startPrefix}`);
  if (!endPrefix) return [start, lines.length];
  const end = findHeading(lines, endPrefix, start + 1);
  if (end < 0) throw new Error(`終了見出しが見つかりません: ${endPrefix}`);
  return [start, end];
}

if (!fs.existsSync(specPath)) {
  console.error(`READMEが見つかりません: ${specPath}`);
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('--list')) {
  printList();
  process.exit(0);
}

const lines = fs.readFileSync(specPath, 'utf8').split(/\r?\n/);

if (args.includes('--check')) {
  try {
    for (const scope of Object.values(scopes)) {
      for (const [start, end] of scope.ranges) resolveRange(lines, start, end);
    }
    const agentRuleLines = fs.readFileSync(agentRulesPath, 'utf8').split(/\r?\n/).length;
    if (agentRuleLines > maxAgentRuleLines) {
      throw new Error(`AGENTS.mdが${agentRuleLines}行です（上限${maxAgentRuleLines}行）`);
    }
    console.log(`agent context: ${Object.keys(scopes).length}スコープ検証成功、AGENTS.md ${agentRuleLines}行`);
  } catch (error) {
    console.error(`agent context: 検証失敗: ${error.message}`);
    process.exit(1);
  }
  process.exit(0);
}

const requested = [...new Set(args.filter((arg) => !arg.startsWith('-')))];
const unknown = requested.filter((name) => !scopes[name]);
if (unknown.length > 0) {
  console.error(`不明なスコープ: ${unknown.join(', ')}`);
  printList();
  process.exit(1);
}

const emitted = new Set();
for (const name of requested) {
  const scope = scopes[name];
  console.log(`\n# 作業コンテキスト: ${name}\n`);
  console.log(`対象: ${scope.description}`);
  if (scope.note) console.log(`\n${scope.note}`);
  for (const [startPrefix, endPrefix] of scope.ranges) {
    const key = `${startPrefix}|${endPrefix ?? ''}`;
    if (emitted.has(key)) continue;
    emitted.add(key);
    const [start, end] = resolveRange(lines, startPrefix, endPrefix);
    console.log(`\n${lines.slice(start, end).join('\n').trim()}\n`);
  }
}
