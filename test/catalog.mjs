import assert from 'node:assert/strict';
import fs from 'node:fs';
import {audioLengthsFor, catalogWorks, priorityTierFor} from '../src/catalog.js';
import {formatWorkLocation} from '../src/app-config.js';
import {AUDIO_LANGS, audioRelativePath} from '../src/i18n.js';

const works = JSON.parse(fs.readFileSync(new URL('../src/works.json', import.meta.url), 'utf8'));
assert.equal(works.length, 200, 'deduplicated catalog should contain 200 unique works');
assert.equal(new Set(works.map(work => work.id)).size, works.length);
assert.equal(new Set(works.map(work => work.title)).size, works.length, 'catalog must not contain duplicate titles');
const rankedCount = works.filter(work => Number.isInteger(work.catalogRank)).length;
assert.ok(rankedCount >= 199, 'almost all works should retain catalogRank');
assert.equal(new Set(works.filter(work => work.catalogRank).map(work => work.catalogRank)).size, rankedCount);
assert.ok(works.every(work => Boolean(work.author) && Boolean(work.year)), 'all 200 works must have author and year metadata');
assert.equal(works.find(work => work.title === 'モナ・リザ').id, 'mona');
const monaWork = works.find(work => work.id === 'mona');
assert.equal(monaWork.audioUrls, undefined, 'R2 audio mapping must be managed only by the scanned manifest');
assert.equal(
  monaWork.background,
  'レオナルド・ダ・ヴィンチが16年かけて制作した油彩画です。モデルはフィレンツェの商人妻リザ・ゲラルディーニとされています。最大の評価理由は、輪郭線を描かず厚さ数マイクロメートルの絵具を20〜30層重ねる「スフマート」技法です。筆跡を完全に消したこの明暗は人間の視覚構造を利用しており、口元を直視すると真顔に見え、目元へ視線をずらすと周辺視野によって口角の影が強調され、微笑んで見えます。さらに、体を斜めに向けつつ顔だけを正面に向けた構図で当時の肖像画の常識を覆したほか、左右で地平線の高さが異なる背景や遠くの山ほど青く霞ませる空気遠近法で奥行きを表現しています。1911年の盗難事件を経て世界的な知名度を得た作品です。ダ・ヴィンチが死の直前まで手元に置いて加筆し続けた特別な作品であり、その後フランス王フランソワ1世が購入し、ナポレオンが寝室に飾るなど、時代の権力者たちを魅了し続けました。',
  'Mona Lisa Japanese commentary text must match the updated copy'
);
assert.equal(monaWork.look, '', 'Mona Lisa Japanese look field must be empty so only the updated commentary renders');
assert.equal(works.find(work => work.title === 'ナポレオン一世の戴冠式').locationPrecision, 'room');
assert.equal(works.find(work => work.title === 'ナポレオン一世の戴冠式').room, '702');
assert.ok(works.filter(work => work.locationPrecision === 'room').length >= 155, 'official Louvre DB verification should resolve at least 155 room-verified works');
assert.equal(works.filter(work => formatWorkLocation(work) === '展示室：確認中').length, 0, 'no works should remain unverified after official Louvre DB check');
assert.match(formatWorkLocation(works.find(w => w.id === 'catalog-0023')), /貸出中/, 'loaned works must show loan status');
assert.match(formatWorkLocation(works.find(w => w.id === 'catalog-0010')), /非展示/, 'off-view works must show off-view status');
assert.deepEqual(audioLengthsFor(works.find(work => work.title === 'ナポレオン一世の戴冠式')), [60], 'all works must use the unified single audio length');

assert.deepEqual(priorityTierFor(works.find(w => w.id === 'mona')), {key: 'gold', label: '超有名', rank: 1});
assert.deepEqual(priorityTierFor(works.find(w => w.id === 'catalog-0009')), {key: 'silver', label: '有名', rank: 2});
assert.deepEqual(priorityTierFor(works.find(w => w.title === 'ケロスの頭部')), {key: 'bronze', label: '傑作', rank: 3});

assert.equal(catalogWorks(works, {query:'モナ・リザ'}).length, 1);
assert.ok(catalogWorks(works, {query:'モナリザ'}).some(work => work.id === 'mona'), 'search should ignore missing middle dot');
assert.ok(catalogWorks(works, {query:'もなりざ'}).some(work => work.id === 'mona'), 'search should match hiragana against katakana');
assert.ok(catalogWorks(works, {query:'ダビンチ'}).some(work => work.id === 'mona'), 'search should normalize ヴ and ビ variants');
assert.ok(catalogWorks(works, {query:'ふぇるめーる'}).some(work => work.id === 'lacemaker'), 'search should match author in hiragana');
assert.ok(catalogWorks(works, {query:'みんしゅうをみちびく'}).some(work => work.id === 'liberty'), 'hiragana query must match Kanji title 民衆を導く自由の女神');
assert.ok(catalogWorks(works, {query:'たいかんしき'}).some(work => work.id === 'catalog-0001'), 'hiragana query must match Kanji title ナポレオン一世の戴冠式');
assert.ok(catalogWorks(works, {query:'なぽれおん1せい'}).some(work => work.id === 'catalog-0001'), 'arabic numeral + hiragana query must match ナポレオン一世の戴冠式');
assert.ok(catalogWorks(works, {query:'いかだ'}).some(work => work.id === 'catalog-0002'), 'hiragana query must match メデューズ号の筏');
assert.ok(catalogWorks(works, {query:'かんぬき'}).some(work => work.id === 'catalog-0077'), 'hiragana query must match single-Kanji title 閂');
assert.ok(catalogWorks(works, {query:'てんもんがくしゃ'}).some(work => work.id === 'catalog-0021'), 'hiragana query must match 天文学者');
assert.ok(catalogWorks(works, {query:'がんくつのせいぼ'}).some(work => work.id === 'catalog-0013'), 'hiragana query must match 岩窟の聖母');
assert.ok(catalogWorks(works, {query:'れーすをあむおんな'}).some(work => work.id === 'lacemaker'), 'hiragana query must match レースを編む女');
assert.ok(catalogWorks(works, {query:'こだいえじぷと'}).some(work => work.id === 'scribe'), 'hiragana query must match Kanji author 古代エジプト');
assert.ok(catalogWorks(works, {query:'たんす'}).some(work => work.id === 'catalog-0185'), 'hiragana query must match 日本漆の箪笥');
for (const work of works) {
  if (/[\u4E00-\u9FFF]/.test(work.title)) {
    assert.ok(typeof work.titleReading === 'string' && work.titleReading.length > 0 && !/[\u4E00-\u9FFF]/.test(work.titleReading), `${work.id} must have Kanji-free titleReading`);
    const firstToken = work.titleReading.split(/\s+/)[0];
    assert.ok(catalogWorks(works, {query: firstToken}).some(item => item.id === work.id), `${work.id} must match its hiragana titleReading (${firstToken})`);
  }
}
assert.ok(catalogWorks(works, {query:'711'}).some(work => work.id === 'mona'));
assert.ok(catalogWorks(works, {query:'711'}).some(work => work.id === 'catalog-0003'), 'カナの婚礼 should match room 711');
assert.ok(catalogWorks(works, {query:'1830'}).some(work => work.id === 'liberty'), 'year search should match works');
assert.ok(catalogWorks(works, {filter:'mapped'}).every(work => work.locationPrecision === 'room'));
assert.ok(catalogWorks(works, {filter:'top'}).every(work => priorityTierFor(work).key === 'gold'));
assert.ok(catalogWorks(works, {filter:'famous'}).every(work => priorityTierFor(work).key === 'silver'));
assert.ok(catalogWorks(works, {filter:'masterpiece'}).every(work => priorityTierFor(work).key === 'bronze'));
assert.equal(catalogWorks(works, {filter:'myplan', myPlanIds:['mona', 'venus']}).length, 2);
assert.deepEqual(
  catalogWorks(works, {filter:'saved', savedWorkIds:new Set(['mona', 'venus'])}).map(work => work.id).sort(),
  ['mona', 'venus'],
  'saved filter must return only artworks with offline audio'
);

const ranked = catalogWorks(works, {sort:'rank-asc'});
assert.equal(ranked[0].id, 'mona');
for (let i = 1; i < ranked.length; i += 1) {
  assert.ok(priorityTierFor(ranked[i - 1]).rank <= priorityTierFor(ranked[i]).rank, 'rank-asc must sort 超有名 >> 有名 >> 傑作');
}

for (const sort of ['room-asc', 'room-desc']) {
  const ordered = catalogWorks(works, {sort});
  const rooms = ordered.filter(work => work.room != null).map(work => Number(work.room));
  assert.deepEqual(rooms, [...rooms].sort((a, b) => sort === 'room-asc' ? a - b : b - a));
  assert.ok(ordered.slice(rooms.length).every(work => work.room == null));
}
assert.notEqual(catalogWorks(works, {sort:'title-asc'})[0].id, catalogWorks(works, {sort:'title-desc'})[0].id);
let checkedTracks = 0;
for (const lang of AUDIO_LANGS) {
  for (const work of works) for (const length of audioLengthsFor(work)) {
    const rel = audioRelativePath(work.id, length, lang);
    const path = new URL(`../public/${rel}`, import.meta.url);
    assert.ok(fs.existsSync(path), `missing audio: ${rel}`);
    const stat = fs.statSync(path);
    assert.ok(stat.size >= 1500, `audio file too small: ${rel}`);
    const header = Buffer.alloc(3);
    const file = fs.openSync(path, 'r');
    try { fs.readSync(file, header, 0, 3, 0); } finally { fs.closeSync(file); }
    const isId3 = header.toString('ascii', 0, 3) === 'ID3';
    const isMpegSync = header[0] === 0xFF && (header[1] & 0xE0) === 0xE0;
    assert.ok(isId3 || isMpegSync, `invalid MP3 audio: ${rel}`);
    checkedTracks += 1;
  }
}
assert.equal(checkedTracks, AUDIO_LANGS.length * works.length, 'all implemented audio languages must have all 200 unified MP3 tracks');
console.log(`audio catalog (${AUDIO_LANGS.length} languages, ${checkedTracks} tracks): passed`);
