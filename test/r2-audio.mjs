import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  DEFAULT_R2_PUBLIC_BASE_URL,
  R2_LANG_FOLDERS,
  buildR2AudioUrl,
  encodeR2ObjectKey,
  expectedR2KeyForWork,
  matchR2FilesToWorks,
  parseR2AudioKey,
  resolveWorkAudioSource
} from '../src/app/r2-audio.js';
import {audioRowsMarkup} from '../src/views/audio-tab.js';

const works = JSON.parse(fs.readFileSync(new URL('../src/works.json', import.meta.url), 'utf8'));
const workLocales = {
  en: JSON.parse(fs.readFileSync(new URL('../src/locales/works.en.json', import.meta.url), 'utf8')),
  es: JSON.parse(fs.readFileSync(new URL('../src/locales/works.es.json', import.meta.url), 'utf8')),
  fr: JSON.parse(fs.readFileSync(new URL('../src/locales/works.fr.json', import.meta.url), 'utf8'))
};
const manifest = JSON.parse(fs.readFileSync(new URL('../src/r2-audio-manifest.json', import.meta.url), 'utf8'));
const byId = Object.fromEntries(works.map(w => [w.id, w]));

// 1. 6言語の日本語フォルダ名マッピングが仕様通りであること
assert.deepEqual(R2_LANG_FOLDERS, {
  en: '英語',
  es: 'スペイン語',
  fr: 'フランス語',
  de: 'ドイツ語',
  it: 'イタリア語',
  ja: '日本語'
});

// 2. 日本語フォルダ・日本語作品名・フランス語アクセント記号が正しく URL エンコードされ、二重エンコードされないこと
const jpEncoded = encodeR2ObjectKey('日本語/モナ・リザ.mp3');
assert.equal(jpEncoded, `${encodeURIComponent('日本語')}/${encodeURIComponent('モナ・リザ.mp3')}`);
assert.equal(encodeR2ObjectKey(jpEncoded), jpEncoded, 'already-encoded segments must not be double-encoded');

const jpUrl = buildR2AudioUrl('日本語/モナ・リザ.mp3');
assert.equal(jpUrl, `${DEFAULT_R2_PUBLIC_BASE_URL}/${encodeURIComponent('日本語')}/${encodeURIComponent('モナ・リザ.mp3')}`);

const frUrl = buildR2AudioUrl('フランス語/La Vénus de Milo.mp3');
assert.equal(frUrl, `${DEFAULT_R2_PUBLIC_BASE_URL}/${encodeURIComponent('フランス語')}/${encodeURIComponent('La Vénus de Milo.mp3')}`);

// 3. キー解析と全200作品に対する「言語 × 作品名」自動照合テスト
assert.equal(parseR2AudioKey('日本語/モナ・リザ.mp3')?.lang, 'ja');
assert.equal(parseR2AudioKey('ドイツ語/Mona Lisa.mp3')?.lang, 'de');
assert.equal(parseR2AudioKey('イタリア語/Venere di Milo.mp3')?.lang, 'it');
assert.equal(parseR2AudioKey('mona_lisa_ja.mp3')?.lang, 'ja');
assert.equal(parseR2AudioKey('日本語/'), null);

const sampleKeys = [
  '日本語/001_モナ・リザ.mp3',
  '英語/Mona Lisa.mp3',
  'スペイン語/La Gioconda.mp3',
  'フランス語/La Joconde.mp3',
  'ドイツ語/Mona Lisa.mp3',
  'イタリア語/Venere di Milo.mp3',
  '日本語/サモトラケのニケ.mp3',
  '日本語/存在しない謎のファイル.mp3'
];
const matched = matchR2FilesToWorks({works, workLocales, objectKeys: sampleKeys});
assert.equal(matched.manifest.mona.ja, '日本語/001_モナ・リザ.mp3');
assert.equal(matched.manifest.mona.en, '英語/Mona Lisa.mp3');
assert.equal(matched.manifest.mona.es, 'スペイン語/La Gioconda.mp3');
assert.equal(matched.manifest.mona.fr, 'フランス語/La Joconde.mp3');
assert.equal(matched.manifest.mona.de, 'ドイツ語/Mona Lisa.mp3');
assert.equal(matched.manifest.venus.it, 'イタリア語/Venere di Milo.mp3');
assert.equal(matched.manifest.victory.ja, '日本語/サモトラケのニケ.mp3');
assert.equal(matched.unmatched.length, 1);
assert.equal(matched.unmatched[0].key, '日本語/存在しない謎のファイル.mp3');

// 4. 音声ソース解決の優先順位と未追加言語・作品の安全なフォールバック
const appBase = new URL('https://sakai175.github.io/louvre-guide-jp/');

// 4a. 現行マニフェストで日本語モナ・リザが R2 から解決されること
const monaJa = resolveWorkAudioSource({work: byId.mona, lang: 'ja', r2Manifest: manifest, length: 60, appBase});
assert.equal(monaJa.available, true);
assert.equal(monaJa.source, 'r2');
assert.match(monaJa.url, /^https:\/\/pub-1a08689c58af4e748238d558d67d4c8f\.r2\.dev\//);

// 4b. 未追加のドイツ語（de）・イタリア語（it）はクラッシュせず available: false / status: 'coming_soon' を返すこと
const monaDeBefore = resolveWorkAudioSource({work: byId.mona, lang: 'de', r2Manifest: manifest, length: 60, appBase});
assert.equal(monaDeBefore.available, false);
assert.equal(monaDeBefore.status, 'coming_soon');
assert.equal(monaDeBefore.url, '');

const venusItBefore = resolveWorkAudioSource({work: byId.venus, lang: 'it', r2Manifest: manifest, length: 60, appBase});
assert.equal(venusItBefore.available, false);
assert.equal(venusItBefore.status, 'coming_soon');

// 4c. R2マニフェストにドイツ語モナ・リザが追加されたら即座にR2再生対象へ昇格すること
const updatedManifest = {
  version: 1,
  baseUrl: DEFAULT_R2_PUBLIC_BASE_URL,
  tracks: matched.manifest
};
const monaDeAfter = resolveWorkAudioSource({work: byId.mona, lang: 'de', r2Manifest: updatedManifest, length: 60, appBase});
assert.equal(monaDeAfter.available, true);
assert.equal(monaDeAfter.source, 'r2');
assert.equal(monaDeAfter.url, `${DEFAULT_R2_PUBLIC_BASE_URL}/${encodeURIComponent('ドイツ語')}/${encodeURIComponent('Mona Lisa.mp3')}`);

// 4d. 既存の4言語（en/es/fr/ja）で R2 未登録作品は既存ローカル音声へフォールバックすること
const venusEn = resolveWorkAudioSource({work: byId.venus, lang: 'en', r2Manifest: manifest, length: 60, appBase});
assert.equal(venusEn.available, true);
assert.equal(venusEn.source, 'local');
assert.equal(venusEn.url, 'https://sakai175.github.io/louvre-guide-jp/audio/en/venus-60.mp3');

// 5. 想定キー生成ヘルパーの検証
assert.equal(expectedR2KeyForWork(byId.mona, 'ja', workLocales), '日本語/モナ・リザ.mp3');
assert.equal(expectedR2KeyForWork(byId.mona, 'fr', workLocales), 'フランス語/La Joconde.mp3');

// 6. UIフォールバック：音声未追加作品が「準備中」無効ボタンとして安全に描画されること
const fakeCtx = {
  state: {
    lang: 'de',
    selected: null,
    playing: null,
    downloaded: new Set(),
    myPlanIds: [],
    optionalWorkIds: {}
  },
  artworkImages: {},
  preferredLengthFor: () => 60,
  hasAudioFor: (id, lang) => resolveWorkAudioSource({work: byId[id], lang, r2Manifest: updatedManifest, length: 60, appBase}).available,
  currentPlan: () => ({id: 'preset-45', ids: ['mona', 'venus'], isShared: false}),
  optionalIdsFor: () => []
};
const html = audioRowsMarkup(fakeCtx, [byId.mona, byId.venus]);
assert.match(html, /data-audio-play="mona"/, 'German Mona Lisa in R2 should have an active play button');
assert.doesNotMatch(html, /data-audio-play="venus"/, 'German Venus not in R2 should not expose a clickable play trigger');
assert.match(html, /is-audio-preparing" disabled/, 'Unavailable work must render disabled preparing button');

console.log('R2 audio auto-matching, URL encoding & safe fallback tests passed.');
