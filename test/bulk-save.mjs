import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createAudioController} from '../src/app/audio-controller.js';
import {bulkSaveSheetMarkup} from '../src/views/plan-tab.js';
import {audioTabView, visibleAudioWorks} from '../src/views/audio-tab.js';
import {settingsTabView} from '../src/views/settings-tab.js';

globalThis.Audio = class { preload = ''; playbackRate = 1; };
globalThis.window = {caches: {}};
const fetched = [];
globalThis.fetch = async url => {
  fetched.push(url);
  return {ok: true, clone: () => ({})};
};
globalThis.caches = {open: async () => ({put: async () => {}})};

const works = [{id: 'mona'}, {id: 'venus'}, {id: 'victory'}];
const notices = [];
const ctx = {
  state: {
    lang: 'ja', playbackRate: 1, downloaded: new Set(), audioDurations: {},
    bulkDownload: {active: false, done: 0, total: 0}
  },
  planWorks: () => works,
  preferredLengthFor: () => 60,
  audioPath: (id, length, lang) => `/audio/${lang}/${id}-${length}.mp3`,
  render: () => {},
  setNotice: message => notices.push(message)
};
const audio = createAudioController(ctx);

await audio.downloadCurrentPlanAudio(['venus']);
assert.deepEqual(fetched, ['/audio/ja/venus-60.mp3'], 'only the selected artwork should be fetched');
assert.deepEqual([...ctx.state.downloaded], ['venus-60']);
assert.match(notices.at(-1), /1 \/ 1作品/);

await audio.downloadCurrentPlanAudio([]);
assert.equal(fetched.length, 1, 'an empty selection must never save the whole plan');

await audio.downloadCurrentPlanAudio(['mona', 'victory']);
assert.deepEqual(fetched.slice(1), ['/audio/ja/mona-60.mp3', '/audio/ja/victory-60.mp3']);

// Verify bulk save selection sheet renders from the shared overlay host so Settings tab can open it too
const sheetCtx = {
  state: {
    lang: 'ja',
    tab: 'settings',
    bulkSaveOpen: true,
    bulkSaveSelectedIds: new Set(['mona']),
    downloaded: new Set(['venus-60']),
    bulkDownload: {active: false, done: 0, total: 0},
    preferElevator: false,
    playbackRate: 1,
    autoPlayNext: false,
    largeText: false,
    duration: 60,
    offline: false,
    auth: {configured: false, user: null, status: 'idle', emailDraft: '', pending: false, message: '', error: ''}
  },
  artworkImages: {},
  sources: {checkedAt: '2026-11-21', officialMap: 'https://www.louvre.fr/', availability: 'https://www.louvre.fr/'},
  imageCredits: [],
  currentPlan: () => ({id: 'preset-90', label: '90分コース'}),
  planWorks: () => [
    {id: 'mona', title: 'モナ・リザ', wing: 'Denon', audioLengths: [60]},
    {id: 'venus', title: 'ミロのヴィーナス', wing: 'Sully', audioLengths: [60]}
  ],
  preferredLengthFor: () => 60
};
const sheetHtml = bulkSaveSheetMarkup(sheetCtx);
assert.match(sheetHtml, /class="bulk-save-sheet"/, 'bulk save sheet must render when open');
assert.match(sheetHtml, /data-bulk-save-work="mona"[^>]*checked/, 'selected artwork should be checked');
assert.match(sheetHtml, /data-bulk-save-work="venus"[^>]*disabled/, 'already saved artwork should be disabled');

const settingsHtml = settingsTabView(sheetCtx, false);
assert.match(settingsHtml, /data-bulk-download/, 'settings tab must provide the bulk save trigger');
assert.match(settingsHtml, /選んで保存/, 'settings bulk save wording should describe choosing artworks to save');

// Saved-only catalog filter and offline badge/access contract.
const catalogData = JSON.parse(await readFile(new URL('../src/works.json', import.meta.url), 'utf8'));
const savedCatalogCtx = {
  state: {
    lang: 'ja', audioQuery: '', audioSort: 'rank-asc', audioFilter: 'saved',
    myPlanIds: [], optionalWorkIds: {}, downloaded: new Set(['mona-60']),
    selected: null, playing: null, planMode: 'preset', offline: true
  },
  works: catalogData,
  routes: [],
  artworkImages: {},
  appBase: new URL('../', import.meta.url),
  currentPlan: () => ({id: 'preset-45', ids: [], isShared: false}),
  optionalIdsFor: () => [],
  preferredLengthFor: () => 60
};
assert.deepEqual(visibleAudioWorks(savedCatalogCtx).map(work => work.id), ['mona'], 'saved filter must expose the cached artwork while offline');
const savedCatalogHtml = audioTabView(savedCatalogCtx, false);
assert.match(savedCatalogHtml, /data-audio-filter="saved"[^>]*>[^<]*<svg[\s\S]*?保存済 \(1\)/, 'saved chip must show the live cached artwork count');
assert.match(savedCatalogHtml, /download-state saved[\s\S]*?download-complete-icon[\s\S]*?保存済/, 'saved artwork must render a visible download-complete badge');
assert.match(savedCatalogHtml, /data-audio-play="mona"/, 'saved artwork must keep its play action available offline');
savedCatalogCtx.state.downloaded.add('venus-60');
assert.match(audioTabView(savedCatalogCtx, false), /保存済 \(2\)/, 'saved chip count must update after another download completes');

const mainSrc = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const overlaySection = mainSrc.slice(mainSrc.indexOf('function overlaysMarkup('), mainSrc.indexOf('function wireOverlayHost('));
assert.match(overlaySection, /bulkSaveSheetMarkup\(ctx\)/, 'bulkSaveSheetMarkup must live in shared overlaysMarkup so Settings tab renders it');

console.log('selected bulk audio save: passed');
