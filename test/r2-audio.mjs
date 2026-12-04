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
const byId = Object.fromEntries(works.map(work => [work.id, work]));

assert.deepEqual(R2_LANG_FOLDERS, {
  en: 'english',
  es: 'spanish',
  fr: 'french',
  de: 'german',
  it: 'italian',
  ja: 'japanese'
});

const jpKey = 'japanese/モナ・リザ.mp3';
const jpEncoded = encodeR2ObjectKey(jpKey);
assert.equal(jpEncoded, `japanese/${encodeURIComponent('モナ・リザ.mp3')}`);
assert.equal(encodeR2ObjectKey(jpEncoded), jpEncoded, 'encoded segments must not be encoded twice');
assert.equal(buildR2AudioUrl(jpKey), `${DEFAULT_R2_PUBLIC_BASE_URL}/${jpEncoded}`);

assert.equal(parseR2AudioKey('japanese/mona_lisa_ja.mp3')?.lang, 'ja');
assert.equal(parseR2AudioKey('german/Mona Lisa.mp3')?.lang, 'de');
assert.equal(parseR2AudioKey('italian/Venere di Milo.mp3')?.lang, 'it');
assert.equal(parseR2AudioKey('mona_lisa_ja.mp3'), null, 'bucket-root files must never infer a language');
assert.equal(parseR2AudioKey('日本語/モナ・リザ.mp3'), null, 'unknown folder labels must never infer a language');

const sampleKeys = [
  'japanese/001_mona_lisa_ja.mp3',
  'english/mona_lisa_en.mp3',
  'spanish/La_Gioconda_es.mp3',
  'french/La_Joconde_fr.mp3',
  'german/Mona_Lisa_de.mp3',
  'italian/Venere_di_Milo_it.mp3',
  'japanese/サモトラケのニケ.mp3',
  'english/lisa_en.mp3',
  'japanese/存在しない謎のファイル.mp3'
];
const result = matchR2FilesToWorks({works, workLocales, objectKeys: sampleKeys});
assert.equal(result.manifest.mona.ja, 'japanese/001_mona_lisa_ja.mp3');
assert.equal(result.manifest.mona.en, 'english/mona_lisa_en.mp3');
assert.equal(result.manifest.mona.es, 'spanish/La_Gioconda_es.mp3');
assert.equal(result.manifest.mona.fr, 'french/La_Joconde_fr.mp3');
assert.equal(result.manifest.mona.de, 'german/Mona_Lisa_de.mp3');
assert.equal(result.manifest.venus.it, 'italian/Venere_di_Milo_it.mp3');
assert.equal(result.manifest.victory.ja, 'japanese/サモトラケのニケ.mp3');
assert.equal(result.ambiguous.length, 1, 'partial matches must be held for confirmation');
assert.equal(result.ambiguous[0].key, 'english/lisa_en.mp3');
assert.equal(result.unmatched.length, 1);
assert.equal(result.unmatched[0].key, 'japanese/存在しない謎のファイル.mp3');

const duplicateResult = matchR2FilesToWorks({
  works,
  workLocales,
  objectKeys: ['english/mona_lisa_en.mp3', 'english/Mona Lisa.mp3']
});
assert.equal(duplicateResult.conflicts.length, 1);
assert.equal(duplicateResult.manifest.mona, undefined, 'duplicate files must leave the slot unassigned');

const appBase = new URL('https://sakai175.github.io/louvre-guide-jp/');
const monaJa = resolveWorkAudioSource({work: byId.mona, lang: 'ja', r2Manifest: manifest, length: 60, appBase});
assert.equal(monaJa.available, true);
assert.equal(monaJa.source, 'r2');
assert.equal(monaJa.objectKey, 'japanese/mona_lisa_ja.mp3');
assert.equal(monaJa.url, `${DEFAULT_R2_PUBLIC_BASE_URL}/japanese/mona_lisa_ja.mp3`);

for (const [workId, lang] of [['mona', 'en'], ['venus', 'ja'], ['mona', 'de'], ['venus', 'it']]) {
  const unavailable = resolveWorkAudioSource({work: byId[workId], lang, r2Manifest: manifest, length: 60, appBase});
  assert.equal(unavailable.available, false, `${lang}/${workId} must stay unavailable without an R2 object`);
  assert.equal(unavailable.status, 'coming_soon');
  assert.equal(unavailable.url, '');
}

assert.equal(expectedR2KeyForWork(byId.mona, 'ja', workLocales), 'japanese/モナ・リザ.mp3');
assert.equal(expectedR2KeyForWork(byId.mona, 'fr', workLocales), 'french/La Joconde.mp3');

const updatedManifest = {
  version: 2,
  baseUrl: DEFAULT_R2_PUBLIC_BASE_URL,
  tracks: {mona: {de: 'german/Mona_Lisa_de.mp3'}}
};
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
assert.match(html, /data-audio-play="mona"/);
assert.doesNotMatch(html, /data-audio-play="venus"/);
assert.match(html, /is-audio-preparing" disabled/);

console.log('R2 strict audio matching, URL encoding, and safe fallback tests passed.');
