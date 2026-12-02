import {en} from './locales/en.js';
import {es} from './locales/es.js';
import {fr} from './locales/fr.js';
import {de} from './locales/de.js';
import {it} from './locales/it.js';
import {ja} from './locales/ja.js';

export const DEFAULT_LANG = 'ja';
export const BROWSER_FALLBACK_LANG = 'en';
export const AUDIO_LANGS = Object.freeze(['en', 'es', 'fr', 'ja']);
export const WORK_LOCALE_LANGS = Object.freeze(['en', 'es', 'fr']);

export const SUPPORTED_LANGS = Object.freeze([
  {code: 'en', label: 'English', shortLabel: 'EN'},
  {code: 'es', label: 'Español', shortLabel: 'ES'},
  {code: 'fr', label: 'Français', shortLabel: 'FR'},
  {code: 'de', label: 'Deutsch', shortLabel: 'DE'},
  {code: 'it', label: 'Italiano', shortLabel: 'IT'},
  {code: 'ja', label: '日本語', shortLabel: '日本語'}
]);

const DICTIONARIES = Object.freeze({en, es, fr, de, it, ja});

// Optional work-level translation overlay maps registered per language (lazy-loaded JSON packs).
const workLocaleOverrides = new Map();

// Fixed labels embedded in generated floor-map-geo.js
const MAP_TEXT_TRANSLATIONS = Object.freeze({
  en: Object.freeze({
    'リシュリュー翼': 'Richelieu Wing',
    'シュリー翼': 'Sully Wing',
    'ドゥノン翼': 'Denon Wing',
    '工事中（閉鎖）': 'Closed',
    '工事中': 'Closed',
    'ステュディオ': 'Studio',
    '休憩エリア': 'Rest Area',
    '企画展': 'Exhibition',
    '特別展示': 'Special',
    '出口': 'Exit',
    'ナポレオンホール': 'Hall Napoléon',
    'ピラミッド中央入口': 'Pyramid Entrance',
    'ナポレオン・ホール中央': 'Hall Napoléon Center'
  }),
  fr: Object.freeze({
    'リシュリュー翼': 'Aile Richelieu',
    'シュリー翼': 'Aile Sully',
    'ドゥノン翼': 'Aile Denon',
    '工事中（閉鎖）': 'Fermé',
    '工事中': 'Fermé',
    'ステュディオ': 'Le Studio',
    '休憩エリア': 'Espace repos',
    '企画展': 'Exposition',
    '特別展示': 'Expo temp.',
    '出口': 'Sortie',
    'ナポレオンホール': 'Hall Napoléon',
    'ピラミッド中央入口': 'Entrée Pyramide',
    'ナポレオン・ホール中央': 'Centre Hall Napoléon'
  }),
  de: Object.freeze({
    'リシュリュー翼': 'Richelieu-Flügel',
    'シュリー翼': 'Sully-Flügel',
    'ドゥノン翼': 'Denon-Flügel',
    '工事中（閉鎖）': 'Geschlossen',
    '工事中': 'Geschlossen',
    'ステュディオ': 'Studio',
    '休憩エリア': 'Ruhebereich',
    '企画展': 'Ausstellung',
    '特別展示': 'Sonderausst.',
    '出口': 'Ausgang',
    'ナポレオンホール': 'Hall Napoléon',
    'ピラミッド中央入口': 'Pyramiden-Eingang',
    'ナポレオン・ホール中央': 'Hall Napoléon Mitte'
  }),
  it: Object.freeze({
    'リシュリュー翼': 'Ala Richelieu',
    'シュリー翼': 'Ala Sully',
    'ドゥノン翼': 'Ala Denon',
    '工事中（閉鎖）': 'Chiuso',
    '工事中': 'Chiuso',
    'ステュディオ': 'Lo Studio',
    '休憩エリア': 'Area relax',
    '企画展': 'Mostra',
    '特別展示': 'Mostra temp.',
    '出口': 'Uscita',
    'ナポレオンホール': 'Hall Napoléon',
    'ピラミッド中央入口': 'Ingresso Piramide',
    'ナポレオン・ホール中央': 'Centro Hall Napoléon'
  }),
  es: Object.freeze({
    'リシュリュー翼': 'Ala Richelieu',
    'シュリー翼': 'Ala Sully',
    'ドゥノン翼': 'Ala Denon',
    '工事中（閉鎖）': 'Cerrado',
    '工事中': 'Cerrado',
    'ステュディオ': 'El Estudio',
    '休憩エリア': 'Zona de descanso',
    '企画展': 'Exposición',
    '特別展示': 'Expo temp.',
    '出口': 'Salida',
    'ナポレオンホール': 'Hall Napoléon',
    'ピラミッド中央入口': 'Entrada Pirámide',
    'ナポレオン・ホール中央': 'Centro Hall Napoléon'
  })
});

const LOCATION_LABEL_TRANSLATIONS = Object.freeze({
  en: Object.freeze({
    '現在 非展示（公式収蔵DB）': 'Currently not on view (Louvre DB)',
    '現在 貸出中（ルーブル・アブダビ）': 'On loan (Louvre Abu Dhabi)',
    '現在 貸出中（アルル古代博物館）': 'On loan (Musée départemental Arles antique)',
    '現在 貸出中（フォンテーヌブロー宮殿）': 'On loan (Château de Fontainebleau)',
    '現在 貸出中（ルーブル・ランス）': 'On loan (Louvre-Lens)',
    '0階 · リシュリュー翼 · 偉人ギャラリー': 'Level 0 · Richelieu Wing · Galerie des Grands Hommes',
    '1階 · ドゥノン翼 · モリアン階段踊り場': 'Level 1 · Denon Wing · Mollien Staircase Landing',
    '現在 貸出中（バイヨンヌ・ボナ＝エリュー美術館）': 'On loan (Musée Bonnat-Helleu, Bayonne)',
    '現在 貸出中（シンガポール・アジア文明博物館）': 'On loan (Asian Civilisations Museum, Singapore)',
    '現在 貸出中（アラブ世界研究所）': 'On loan (Institut du Monde Arabe)',
    '現在 貸出中（メゾン＝ラフィット城）': 'On loan (Château de Maisons-Laffitte)'
  }),
  fr: Object.freeze({
    '現在 非展示（公式収蔵DB）': 'Non exposé actuellement (Louvre DB)',
    '現在 貸出中（ルーブル・アブダビ）': 'En prêt (Louvre Abou Dabi)',
    '現在 貸出中（アルル古代博物館）': 'En prêt (Musée départemental Arles antique)',
    '現在 貸出中（フォンテーヌブロー宮殿）': 'En prêt (Château de Fontainebleau)',
    '現在 貸出中（ルーブル・ランス）': 'En prêt (Louvre-Lens)',
    '0階 · リシュリュー翼 · 偉人ギャラリー': 'Niveau 0 · Aile Richelieu · Galerie des Grands Hommes',
    '1階 · ドゥノン翼 · モリアン階段踊り場': 'Niveau 1 · Aile Denon · Escalier Mollien',
    '現在 貸出中（バイヨンヌ・ボナ＝エリュー美術館）': 'En prêt (Musée Bonnat-Helleu, Bayonne)',
    '現在 貸出中（シンガポール・アジア文明博物館）': 'En prêt (Asian Civilisations Museum, Singapour)',
    '現在 貸出中（アラブ世界研究所）': 'En prêt (Institut du Monde Arabe)',
    '現在 貸出中（メゾン＝ラフィット城）': 'En prêt (Château de Maisons-Laffitte)'
  }),
  de: Object.freeze({
    '現在 非展示（公式収蔵DB）': 'Derzeit nicht ausgestellt (Louvre-DB)',
    '現在 貸出中（ルーブル・アブダビ）': 'Ausgeliehen (Louvre Abu Dhabi)',
    '現在 貸出中（アルル古代博物館）': 'Ausgeliehen (Musée départemental Arles antique)',
    '現在 貸出中（フォンテーヌブロー宮殿）': 'Ausgeliehen (Schloss Fontainebleau)',
    '現在 貸出中（ルーブル・ランス）': 'Ausgeliehen (Louvre-Lens)',
    '0階 · リシュリュー翼 · 偉人ギャラリー': 'Ebene 0 · Richelieu-Flügel · Galerie des Grands Hommes',
    '1階 · ドゥノン翼 · モリアン階段踊り場': 'Ebene 1 · Denon-Flügel · Treppenabsatz Mollien',
    '現在 貸出中（バイヨンヌ・ボナ＝エリュー美術館）': 'Ausgeliehen (Musée Bonnat-Helleu, Bayonne)',
    '現在 貸出中（シンガポール・アジア文明博物館）': 'Ausgeliehen (Asian Civilisations Museum, Singapur)',
    '現在 貸出中（アラブ世界研究所）': 'Ausgeliehen (Institut du Monde Arabe)',
    '現在 貸出中（メゾン＝ラフィット城）': 'Ausgeliehen (Schloss Maisons-Laffitte)'
  }),
  it: Object.freeze({
    '現在 非展示（公式収蔵DB）': 'Attualmente non esposta (BD Louvre)',
    '現在 貸出中（ルーブル・アブダビ）': 'In prestito (Louvre Abu Dhabi)',
    '現在 貸出中（アルル古代博物館）': 'In prestito (Musée départemental Arles antique)',
    '現在 貸出中（フォンテーヌブロー宮殿）': 'In prestito (Castello di Fontainebleau)',
    '現在 貸出中（ルーブル・ランス）': 'In prestito (Louvre-Lens)',
    '0階 · リシュリュー翼 · 偉人ギャラリー': 'Piano 0 · Ala Richelieu · Galerie des Grands Hommes',
    '1階 · ドゥノン翼 · モリアン階段踊り場': 'Piano 1 · Ala Denon · Pianerottolo Mollien',
    '現在 貸出中（バイヨンヌ・ボナ＝エリュー美術館）': 'In prestito (Musée Bonnat-Helleu, Bayonne)',
    '現在 貸出中（シンガポール・アジア文明博物館）': 'In prestito (Asian Civilisations Museum, Singapore)',
    '現在 貸出中（アラブ世界研究所）': 'In prestito (Institut du Monde Arabe)',
    '現在 貸出中（メゾン＝ラフィット城）': 'In prestito (Castello di Maisons-Laffitte)'
  }),
  es: Object.freeze({
    '現在 非展示（公式収蔵DB）': 'Actualmente no expuesta (BD Louvre)',
    '現在 貸出中（ルーブル・アブダビ）': 'En préstamo (Louvre Abu Dabi)',
    '現在 貸出中（アルル古代博物館）': 'En préstamo (Museo Departamental Arles Antiguo)',
    '現在 貸出中（フォンテーヌブロー宮殿）': 'En préstamo (Palacio de Fontainebleau)',
    '現在 貸出中（ルーブル・ランス）': 'En préstamo (Louvre-Lens)',
    '0階 · リシュリュー翼 · 偉人ギャラリー': 'Planta 0 · Ala Richelieu · Galería de los Grandes Hombres',
    '1階 · ドゥノン翼 · モリアン階段踊り場': 'Planta 1 · Ala Denon · Escalera Mollien',
    '現在 貸出中（バイヨンヌ・ボナ＝エリュー美術館）': 'En préstamo (Museo Bonnat-Helleu, Bayona)',
    '現在 貸出中（シンガポール・アジア文明博物館）': 'En préstamo (Museo de Civilizaciones Asiáticas, Singapur)',
    '現在 貸出中（アラブ世界研究所）': 'En préstamo (Instituto del Mundo Árabe)',
    '現在 貸出中（メゾン＝ラフィット城）': 'En préstamo (Castillo de Maisons-Laffitte)'
  })
});

let currentLang = DEFAULT_LANG;

export function normalizeLang(value) {
  if (!value) return DEFAULT_LANG;
  const base = String(value).trim().toLowerCase().split(/[-_]/)[0];
  return Object.prototype.hasOwnProperty.call(DICTIONARIES, base) ? base : DEFAULT_LANG;
}

export function detectBrowserLang(explicitCandidates = null) {
  const candidates = Array.isArray(explicitCandidates)
    ? explicitCandidates
    : (typeof navigator !== 'undefined'
      ? (Array.isArray(navigator.languages) && navigator.languages.length
        ? navigator.languages
        : (navigator.language ? [navigator.language] : []))
      : []);
  if (!candidates.length) return DEFAULT_LANG;
  for (const candidate of candidates) {
    if (!candidate) continue;
    const base = String(candidate).trim().toLowerCase().split(/[-_]/)[0];
    if (Object.prototype.hasOwnProperty.call(DICTIONARIES, base)) return base;
  }
  return BROWSER_FALLBACK_LANG;
}

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  const next = normalizeLang(lang);
  currentLang = next;
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = next;
  }
  return next;
}

export function getLangMeta(lang = currentLang) {
  const code = normalizeLang(lang);
  return SUPPORTED_LANGS.find(item => item.code === code) || SUPPORTED_LANGS[0];
}

export function t(key, params = null, lang = currentLang) {
  const code = normalizeLang(lang);
  const dict = DICTIONARIES[code] || DICTIONARIES[DEFAULT_LANG];
  let template = Object.prototype.hasOwnProperty.call(dict, key)
    ? dict[key]
    : Object.prototype.hasOwnProperty.call(DICTIONARIES[DEFAULT_LANG], key)
      ? DICTIONARIES[DEFAULT_LANG][key]
      : key;
  if (params && typeof template === 'string') {
    for (const [k, v] of Object.entries(params)) {
      template = template.replaceAll(`{${k}}`, String(v ?? ''));
    }
  }
  return template;
}

export function getFloorName(floor, lang = currentLang) {
  const key = `floor.${String(floor)}`;
  const dict = DICTIONARIES[normalizeLang(lang)] || DICTIONARIES[DEFAULT_LANG];
  return Object.prototype.hasOwnProperty.call(dict, key)
    ? dict[key]
    : t('floor.generic', {floor}, lang);
}

export function getFloorNavName(floor, lang = currentLang) {
  const key = `floorNav.${String(floor)}`;
  const dict = DICTIONARIES[normalizeLang(lang)] || DICTIONARIES[DEFAULT_LANG];
  return Object.prototype.hasOwnProperty.call(dict, key)
    ? dict[key]
    : t('floor.generic', {floor}, lang);
}

export function getWingName(wing, lang = currentLang) {
  if (!wing) return '';
  const key = `wing.${String(wing)}`;
  const dict = DICTIONARIES[normalizeLang(lang)] || DICTIONARIES[DEFAULT_LANG];
  return Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : String(wing);
}

export function formatWingLocalized(wing, lang = currentLang) {
  if (!wing) return '';
  return t('wing.formatted', {wing: getWingName(wing, lang)}, lang);
}

export function localizeMapText(text, lang = currentLang) {
  const code = normalizeLang(lang);
  if (code === DEFAULT_LANG || !text) return String(text ?? '');
  const table = MAP_TEXT_TRANSLATIONS[code];
  if (table && Object.prototype.hasOwnProperty.call(table, text)) return table[text];
  return String(text);
}

export function localizeLocationLabel(label, lang = currentLang) {
  const code = normalizeLang(lang);
  if (code === DEFAULT_LANG || !label) return String(label ?? '');
  const table = LOCATION_LABEL_TRANSLATIONS[code];
  if (table && Object.prototype.hasOwnProperty.call(table, label)) return table[label];
  return String(label);
}

export function localizeRoute(route, lang = currentLang) {
  if (!route) return route;
  const code = normalizeLang(lang);
  const dict = DICTIONARIES[code] || DICTIONARIES[DEFAULT_LANG];
  const labelKey = `routes.${route.id}.label`;
  const subKey = `routes.${route.id}.subtitle`;
  const shortKey = `routes.${route.id}.short`;
  return {
    ...route,
    label: Object.prototype.hasOwnProperty.call(dict, labelKey) ? dict[labelKey] : route.label,
    subtitle: Object.prototype.hasOwnProperty.call(dict, subKey) ? dict[subKey] : route.subtitle,
    shortLabel: Object.prototype.hasOwnProperty.call(dict, shortKey)
      ? dict[shortKey]
      : (route.kind === 'theme' ? route.label.replace(/＆.*/, '').replace(/タイムトラベル/, '') : `${route.minutes}${t('course.minUnit', null, code)}`)
  };
}

export function registerWorkLocale(lang, entries) {
  const code = normalizeLang(lang);
  workLocaleOverrides.set(code, entries && typeof entries === 'object' ? entries : {});
}

export function hasWorkLocale(lang = currentLang) {
  const code = normalizeLang(lang);
  if (code === DEFAULT_LANG) return true;
  const packCode = WORK_LOCALE_LANGS.includes(code) ? code : BROWSER_FALLBACK_LANG;
  return workLocaleOverrides.has(code) || workLocaleOverrides.has(packCode);
}

const pendingWorkLocales = new Map();

export async function ensureWorkLocale(lang, appBase) {
  const code = normalizeLang(lang);
  if (code === DEFAULT_LANG) return true;
  const packCode = WORK_LOCALE_LANGS.includes(code) ? code : BROWSER_FALLBACK_LANG;
  if (workLocaleOverrides.has(packCode)) return true;
  if (pendingWorkLocales.has(packCode)) return pendingWorkLocales.get(packCode);
  const promise = (async () => {
    try {
      const url = new URL(`src/locales/works.${packCode}.json`, appBase);
      const response = await fetch(url);
      if (!response.ok) return false;
      const data = await response.json();
      registerWorkLocale(packCode, data);
      return true;
    } catch {
      return false;
    } finally {
      pendingWorkLocales.delete(packCode);
    }
  })();
  pendingWorkLocales.set(packCode, promise);
  return promise;
}

export function localizeWork(work, lang = currentLang) {
  if (!work) return work;
  const code = normalizeLang(lang);
  if (code === DEFAULT_LANG) return work;
  const packCode = WORK_LOCALE_LANGS.includes(code) ? code : BROWSER_FALLBACK_LANG;
  const override = workLocaleOverrides.get(code)?.[work.id] || workLocaleOverrides.get(packCode)?.[work.id];
  const nextLocationLabel = work.locationLabel ? localizeLocationLabel(work.locationLabel, code) : work.locationLabel;
  if (!override && nextLocationLabel === work.locationLabel) return work;
  return {
    ...work,
    ...(override || {}),
    ...(nextLocationLabel !== undefined ? {locationLabel: nextLocationLabel} : {})
  };
}

export function resolveAudioLang(lang = currentLang) {
  const code = normalizeLang(lang);
  if (AUDIO_LANGS.includes(code)) return code;
  return BROWSER_FALLBACK_LANG;
}

export function hasNativeAudio(lang = currentLang) {
  return AUDIO_LANGS.includes(normalizeLang(lang));
}

export function audioRelativePath(id, length, lang = currentLang) {
  const code = resolveAudioLang(lang);
  return code === DEFAULT_LANG ? `audio/${id}-${length}.mp3` : `audio/${code}/${id}-${length}.mp3`;
}

export function getDictionaries() {
  return DICTIONARIES;
}
