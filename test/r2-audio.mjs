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
import {createAudioController} from '../src/app/audio-controller.js';
import {miniPlayerMarkup} from '../src/views/mini-player.js';
import {formatClock} from '../src/app/ui-helpers.js';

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
assert.equal(parseR2AudioKey('Japanese/Mona Lisa.mp3')?.lang, 'ja');
assert.equal(parseR2AudioKey('Japanese/Mona Lisa.mp3')?.folder, 'Japanese');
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
  'japanese/Liberty Leading the People (1).mp3',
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
assert.equal(result.manifest.liberty.ja, 'japanese/Liberty Leading the People (1).mp3');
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

const venusJa = resolveWorkAudioSource({work: byId.venus, lang: 'ja', r2Manifest: manifest, length: 60, appBase});
assert.equal(venusJa.available, true);
assert.equal(venusJa.source, 'r2');
assert.equal(venusJa.objectKey, 'japanese/Venus de Milo.mp3');
assert.equal(venusJa.url, `${DEFAULT_R2_PUBLIC_BASE_URL}/japanese/Venus%20de%20Milo.mp3`);

const coronationJa = resolveWorkAudioSource({work: byId['catalog-0001'], lang: 'ja', r2Manifest: manifest, length: 60, appBase});
assert.equal(coronationJa.available, true);
assert.equal(coronationJa.objectKey, 'japanese/The Coronation of Napoleon.mp3');
assert.equal(coronationJa.url, `${DEFAULT_R2_PUBLIC_BASE_URL}/japanese/The%20Coronation%20of%20Napoleon.mp3`);

const clubfootJa = resolveWorkAudioSource({work: byId.clubfoot, lang: 'ja', r2Manifest: manifest, length: 60, appBase});
assert.equal(clubfootJa.available, true);
assert.equal(clubfootJa.objectKey, 'japanese/The Clubfoot.mp3');
assert.equal(clubfootJa.url, `${DEFAULT_R2_PUBLIC_BASE_URL}/japanese/The%20Clubfoot.mp3`);

const clubfootEn = resolveWorkAudioSource({work: byId.clubfoot, lang: 'en', r2Manifest: manifest, length: 60, appBase});
assert.equal(clubfootEn.available, true);
assert.equal(clubfootEn.objectKey, 'english/le_pied_bot_en.mp3');
assert.equal(clubfootEn.url, `${DEFAULT_R2_PUBLIC_BASE_URL}/english/le_pied_bot_en.mp3`);

const jaTrackEntries = Object.entries(manifest.tracks || {}).filter(([, langs]) => typeof langs?.ja === 'string' && langs.ja.trim());
assert.equal(jaTrackEntries.length, works.length, 'every work in works.json must have a Japanese R2 audio track');
const uniqueJaKeys = new Set(jaTrackEntries.map(([, langs]) => langs.ja));
assert.equal(uniqueJaKeys.size, works.length, 'every work must map to a unique Japanese R2 object key');
for (const [workId] of jaTrackEntries) {
  assert.ok(byId[workId], `manifest workId must exist in works.json: ${workId}`);
  const resolved = resolveWorkAudioSource({work: byId[workId], lang: 'ja', r2Manifest: manifest, length: 60, appBase});
  assert.equal(resolved.available, true, `${workId} ja must resolve as available`);
  assert.match(resolved.url, /^https:\/\/.+\/japanese\/.+/, `${workId} ja URL must point to R2 japanese/`);
  assert.ok(Number.isFinite(resolved.duration) && resolved.duration > 0, `${workId} ja must have precomputed positive duration`);
}

const enTrackEntries = Object.entries(manifest.tracks || {}).filter(([, langs]) => typeof langs?.en === 'string' && langs.en.trim());
assert.equal(enTrackEntries.length, works.length, 'every work in works.json must have an English R2 audio track');
const uniqueEnKeys = new Set(enTrackEntries.map(([, langs]) => langs.en));
assert.equal(uniqueEnKeys.size, works.length, 'every work must map to a unique English R2 object key');
for (const [workId] of enTrackEntries) {
  assert.ok(byId[workId], `manifest workId must exist in works.json: ${workId}`);
  const resolved = resolveWorkAudioSource({work: byId[workId], lang: 'en', r2Manifest: manifest, length: 60, appBase});
  assert.equal(resolved.available, true, `${workId} en must resolve as available`);
  assert.match(resolved.url, /^https:\/\/.+\/english\/.+/, `${workId} en URL must point to R2 english/`);
  assert.ok(Number.isFinite(resolved.duration) && resolved.duration > 0, `${workId} en must have precomputed positive duration`);
}

const frTrackEntries = Object.entries(manifest.tracks || {}).filter(([, langs]) => typeof langs?.fr === 'string' && langs.fr.trim());
assert.equal(frTrackEntries.length, works.length, 'every work in works.json must have a French R2 audio track');
const uniqueFrKeys = new Set(frTrackEntries.map(([, langs]) => langs.fr));
assert.equal(uniqueFrKeys.size, works.length, 'every work must map to a unique French R2 object key');
for (const [workId] of frTrackEntries) {
  assert.ok(byId[workId], `manifest workId must exist in works.json: ${workId}`);
  const resolved = resolveWorkAudioSource({work: byId[workId], lang: 'fr', r2Manifest: manifest, length: 60, appBase});
  assert.equal(resolved.available, true, `${workId} fr must resolve as available`);
  assert.match(resolved.url, /^https:\/\/.+\/french\/.+/, `${workId} fr URL must point to R2 french/`);
  assert.ok(Number.isFinite(resolved.duration) && resolved.duration > 0, `${workId} fr must have precomputed positive duration`);
}

for (const [workId, lang] of [['venus', 'es'], ['mona', 'de'], ['venus', 'it']]) {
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

// 終了時間即時表示テスト：player.duration が NaN（ロード前）でも '--:--' に落ちず正確な終了時間を表示する
const prevAudioCtor = globalThis.Audio;
const prevDocument = globalThis.document;
try {
  class FakeAudio {
    constructor() {
      this.dataset = {};
      this.duration = Number.NaN;
      this.currentTime = 0;
      this.paused = true;
      this.ended = false;
      this.readyState = 0;
      this.playbackRate = 1;
      this.src = '';
    }
    pause() { this.paused = true; }
    removeAttribute(attr) { if (attr === 'src') this.src = ''; }
    addEventListener() {}
  }
  const totalEl = {dataset: {timeWork: 'mona'}, textContent: ''};
  const currentEl = {dataset: {timeWork: 'mona'}, textContent: ''};
  const seekEl = {dataset: {seekWork: 'mona'}, value: '0', style: {setProperty() {}}};
  globalThis.Audio = FakeAudio;
  globalThis.document = {
    querySelectorAll(sel) {
      if (sel === '[data-seek]') return [seekEl];
      if (sel === '[data-time-current]') return [currentEl];
      if (sel === '[data-time-total]') return [totalEl];
      return [];
    }
  };

  const audioCtx = {
    works,
    byId,
    artworkImages: {},
    appBase,
    state: {
      lang: 'ja',
      duration: 60,
      playbackRate: 1,
      playing: 'mona',
      audio: null,
      audioPositions: {},
      player: {workId: 'mona', mode: 'plan', sessionId: 1, hasStarted: false, arrivalHandled: false},
      viewed: new Set(),
      downloaded: new Set()
    },
    preferredLengthFor: () => 60,
    currentPlan: () => ({id: 'preset-45', ids: ['mona', 'venus'], isShared: false}),
    visibleAudioWorks: () => works,
    audioSourceFor: (id, len, lang) => resolveWorkAudioSource({work: byId[id], lang, r2Manifest: manifest, length: len, appBase}),
    persistState: () => {},
    render: () => {}
  };
  const controller = createAudioController(audioCtx);
  audioCtx.audio = controller;
  audioCtx.state.audio = controller.player;
  controller.player.dataset.audioLang = 'ja';
  controller.player.dataset.audioLength = '60';

  const expectedJa = formatClock(manifest.durations.mona.ja);
  const miniHtml = miniPlayerMarkup(audioCtx);
  assert.ok(miniHtml.includes(`>${expectedJa}<`), `mini player must immediately render known duration ${expectedJa} before metadata loads`);
  controller.syncSeekBars();
  assert.equal(totalEl.textContent, expectedJa, 'syncSeekBars must keep known duration instead of overwriting with --:-- while loading');

  audioCtx.state.lang = 'fr';
  controller.player.dataset.audioLang = 'fr';
  const expectedFr = formatClock(manifest.durations.mona.fr);
  controller.syncSeekBars();
  assert.equal(totalEl.textContent, expectedFr, 'syncSeekBars must switch immediately to French known duration');
} finally {
  if (prevAudioCtor === undefined) delete globalThis.Audio;
  else globalThis.Audio = prevAudioCtor;
  if (prevDocument === undefined) delete globalThis.document;
  else globalThis.document = prevDocument;
}

console.log('R2 strict audio matching, URL encoding, precomputed duration, and safe fallback tests passed.');
