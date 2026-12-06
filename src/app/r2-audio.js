import {normalizeLang, WORK_LOCALE_LANGS} from '../i18n.js';
import {normalizeSearchText} from '../catalog.js';

export const DEFAULT_R2_PUBLIC_BASE_URL = 'https://pub-1a08689c58af4e748238d558d67d4c8f.r2.dev';

/**
 * Cloudflare R2 バケット内の言語別フォルダ名マッピング（正本）。
 * 実バケットの小文字英語フォルダ名を言語コードへ厳密に対応させる。
 */
export const R2_LANG_FOLDERS = Object.freeze({
  en: 'english',
  es: 'spanish',
  fr: 'french',
  de: 'german',
  it: 'italian',
  ja: 'japanese'
});

const FOLDER_TO_LANG = Object.freeze(
  Object.fromEntries(Object.entries(R2_LANG_FOLDERS).map(([code, folder]) => [folder, code]))
);

const AUDIO_EXT_RE = /\.(mp3|m4a|aac|ogg|wav|opus)$/i;

function normalizeR2Lang(lang) {
  const base = String(lang || '').trim().toLowerCase().split(/[-_]/)[0];
  if (Object.prototype.hasOwnProperty.call(R2_LANG_FOLDERS, base)) return base;
  return normalizeLang(lang);
}

export function resolveR2PublicBaseUrl(override = null) {
  if (typeof override === 'string' && override.trim()) return override.trim().replace(/\/+$/, '');
  try {
    const metaEnv = import.meta?.env;
    if (metaEnv?.VITE_R2_AUDIO_BASE_URL) return String(metaEnv.VITE_R2_AUDIO_BASE_URL).trim().replace(/\/+$/, '');
  } catch { /* ignore */ }
  try {
    const procEnv = globalThis.process?.env;
    if (procEnv?.VITE_R2_AUDIO_BASE_URL) return String(procEnv.VITE_R2_AUDIO_BASE_URL).trim().replace(/\/+$/, '');
  } catch { /* ignore */ }
  if (typeof globalThis.__LOUVRE_R2_BASE_URL__ === 'string' && globalThis.__LOUVRE_R2_BASE_URL__.trim()) {
    return globalThis.__LOUVRE_R2_BASE_URL__.trim().replace(/\/+$/, '');
  }
  return DEFAULT_R2_PUBLIC_BASE_URL;
}

/**
 * R2 オブジェクトキー（例: "日本語/モナ・リザ.mp3"）の各セグメントを安全に URL エンコードする。
 * 既にエンコード済みのセグメントの二重エンコードも防ぐ。
 */
export function encodeR2ObjectKey(objectKey) {
  const clean = String(objectKey ?? '').trim().replace(/^\/+/, '');
  if (!clean) return '';
  return clean
    .split('/')
    .filter(Boolean)
    .map(segment => {
      try {
        return encodeURIComponent(decodeURIComponent(segment));
      } catch {
        return encodeURIComponent(segment);
      }
    })
    .join('/');
}

/**
 * R2 オブジェクトキーまたは完全URLから、ブラウザ／Capacitor iOS／Android でそのまま再生可能な
 * 正しくエンコードされた公開HTTPS URLを生成する。
 */
export function buildR2AudioUrl(keyOrUrl, baseUrl = resolveR2PublicBaseUrl()) {
  const raw = String(keyOrUrl ?? '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      const encodedPath = encodeR2ObjectKey(parsed.pathname);
      return `${parsed.origin}/${encodedPath}${parsed.search || ''}`;
    } catch {
      return raw;
    }
  }
  const cleanBase = String(baseUrl || DEFAULT_R2_PUBLIC_BASE_URL).replace(/\/+$/, '');
  const encodedKey = encodeR2ObjectKey(raw);
  return encodedKey ? `${cleanBase}/${encodedKey}` : '';
}

/**
 * R2 バケット上のオブジェクトキーから、先頭フォルダに対応する言語コードとファイル名を抽出する。
 * 例: "japanese/mona_lisa_ja.mp3" -> { lang: 'ja', folder: 'japanese', filename: 'mona_lisa_ja.mp3', stem: 'mona_lisa_ja' }
 */
export function parseR2AudioKey(objectKey) {
  const clean = String(objectKey ?? '').trim().replace(/^\/+/, '');
  if (!clean || clean.endsWith('/') || !AUDIO_EXT_RE.test(clean)) return null;
  const parts = clean.split('/').filter(Boolean);
  let lang = null;
  let folder = '';
  let filename = parts[parts.length - 1];

  if (parts.length >= 2) {
    const first = parts[0];
    const lowerFirst = first.toLowerCase();
    if (FOLDER_TO_LANG[lowerFirst]) {
      lang = FOLDER_TO_LANG[lowerFirst];
      folder = first;
    }
  }
  if (!lang) return null;

  const stem = filename.replace(AUDIO_EXT_RE, '');
  return {key: clean, lang, folder, filename, stem};
}

function cleanStemForMatch(stem) {
  return String(stem ?? '')
    // 先頭の連番プレフィックス（例: "001_", "12-", "03 "）を除去
    .replace(/^\d{1,3}[\s._-]+/, '')
    // 末尾のダウンロード連番サフィックス（例: " (1)", " (2)"）を除去
    .replace(/\s*\(\d+\)\s*$/g, '')
    // 末尾の言語コードや長さサフィックス（例: "_ja", "-60", "_en_1m"）を除去
    .replace(/(?:[_-](?:en|es|fr|de|it|ja|jp|60|40|120|audio|guide))+$/ig, '')
    // R2ファイル名で単語区切りに使われるアンダースコアを空白として扱う
    .replace(/_+/g, ' ')
    .trim();
}

const KNOWN_WORK_ALIASES = Object.freeze({
  mona: ['mona lisa', 'monalisa', 'la joconde', 'la gioconda', 'モナリザ', 'モナ・リザ'],
  venus: ['venus de milo', 'vénus de milo', 'venere di milo', 'ミロのヴィーナス'],
  victory: ['winged victory', 'nike of samothrace', 'victoire de samothrace', 'サモトラケのニケ'],
  liberty: ['liberty leading the people', 'la liberté guidant le peuple', '民衆を導く自由の女神']
});

function buildWorkMatchers(works, workLocales = {}) {
  return works.map(work => {
    const rawTokens = new Set();
    if (work.title) rawTokens.add(work.title);
    // 短縮ID（mona / venus / victory など catalog-XXXX 以外の意味あるID）も照合対象に含める
    if (work.id && !/^catalog-\d+$/i.test(work.id)) rawTokens.add(work.id);
    for (const alias of (KNOWN_WORK_ALIASES[work.id] || [])) rawTokens.add(alias);
    for (const pack of Object.values(workLocales || {})) {
      const entry = pack?.[work.id];
      if (entry?.title) rawTokens.add(entry.title);
    }
    const normalizedTokens = [...rawTokens]
      .map(token => normalizeSearchText(token))
      .filter(token => token.length >= 2);
    return {work, normalizedTokens};
  });
}

/**
 * R2 バケット内の全オブジェクトキー一覧を、全200作品データと「言語 × 作品名」で自動照合する。
 * 正規化タイトルが唯一の完全一致になった場合だけ登録する。
 * 部分一致、複数候補、同一スロットの複数ファイルは確認対象として保留する。
 */
export function matchR2FilesToWorks({works = [], workLocales = {}, objectKeys = []} = {}) {
  const matchers = buildWorkMatchers(works, workLocales);
  const manifest = {};
  const matched = [];
  const unmatched = [];
  const ambiguous = [];
  const conflicts = [];
  const pending = [];

  for (const rawKey of objectKeys) {
    const parsed = parseR2AudioKey(rawKey);
    if (!parsed) {
      const clean = String(rawKey ?? '').trim();
      if (clean && AUDIO_EXT_RE.test(clean)) {
        unmatched.push({key: clean, reason: 'invalid_language_folder'});
      }
      continue;
    }
    const normFull = normalizeSearchText(parsed.stem);
    const normClean = normalizeSearchText(cleanStemForMatch(parsed.stem));
    const candidates = [normClean, normFull].filter(Boolean);

    const exactMatches = new Map();
    const possibleMatches = new Map();
    for (const {work, normalizedTokens} of matchers) {
      for (const token of normalizedTokens) {
        for (const cand of candidates) {
          if (cand === token) {
            exactMatches.set(work.id, {work, token});
          } else if (token.length >= 3 && cand.length >= 3 && (cand.includes(token) || token.includes(cand))) {
            possibleMatches.set(work.id, {work, token});
          }
        }
      }
    }

    if (exactMatches.size !== 1) {
      if (exactMatches.size > 1) {
        ambiguous.push({
          ...parsed,
          reason: 'multiple_exact_matches',
          candidates: [...exactMatches.values()].map(item => ({workId: item.work.id, title: item.work.title}))
        });
      } else if (possibleMatches.size) {
        ambiguous.push({
          ...parsed,
          reason: 'partial_match_only',
          candidates: [...possibleMatches.values()].map(item => ({workId: item.work.id, title: item.work.title}))
        });
      } else {
        unmatched.push({...parsed, reason: 'no_exact_match'});
      }
      continue;
    }

    const exact = [...exactMatches.values()][0];
    pending.push({
      parsed,
      workId: exact.work.id,
      title: exact.work.title,
      lang: parsed.lang,
      key: parsed.key,
      matchType: 'exact'
    });
  }

  const slots = new Map();
  for (const item of pending) {
    const slot = `${item.workId}:${item.lang}`;
    if (!slots.has(slot)) slots.set(slot, []);
    slots.get(slot).push(item);
  }

  for (const items of slots.values()) {
    if (items.length !== 1) {
      conflicts.push({
        workId: items[0].workId,
        title: items[0].title,
        lang: items[0].lang,
        reason: 'multiple_files_for_same_slot',
        keys: items.map(item => item.key)
      });
      continue;
    }
    const item = items[0];
    if (!manifest[item.workId]) manifest[item.workId] = {};
    manifest[item.workId][item.lang] = item.key;
    matched.push({
      workId: item.workId,
      title: item.title,
      lang: item.lang,
      key: item.key,
      matchType: item.matchType
    });
  }

  return {manifest, matched, unmatched, ambiguous, conflicts, duplicates: conflicts};
}

/**
 * 作品 × 選択言語の音声再生ソースを一元解決する。
 * Cloudflare R2 のスキャン済みマニフェストだけを再生対象とする。
 * R2未配置の「言語 × 作品」は available: false として安全に「準備中」扱いにする。
 */
export function resolveWorkAudioSource({
  work,
  lang,
  r2Manifest = null,
  length = 60,
  appBase = null,
  baseUrl = null
} = {}) {
  const code = normalizeR2Lang(lang);
  if (!work?.id) {
    return {available: false, status: 'unavailable', source: 'none', lang: code, url: '', duration: null};
  }

  const r2Entry = r2Manifest?.tracks?.[work.id]?.[code] || r2Manifest?.[work.id]?.[code] || null;
  if (typeof r2Entry === 'string' && r2Entry.trim()) {
    const resolvedBase = baseUrl || r2Manifest?.baseUrl || resolveR2PublicBaseUrl();
    const rawDuration = r2Manifest?.durations?.[work.id]?.[code];
    const duration = Number.isFinite(Number(rawDuration)) && Number(rawDuration) > 0
      ? Number(rawDuration)
      : null;
    return {
      available: true,
      status: 'ready',
      source: 'r2',
      lang: code,
      objectKey: r2Entry.trim(),
      url: buildR2AudioUrl(r2Entry.trim(), resolvedBase),
      duration
    };
  }

  return {
    available: false,
    status: 'coming_soon',
    source: 'none',
    lang: code,
    url: '',
    duration: null
  };
}

export function expectedR2KeyForWork(work, lang, workLocales = {}) {
  const code = normalizeR2Lang(lang);
  const folder = R2_LANG_FOLDERS[code];
  if (!folder || !work) return '';
  const localizedTitle = (code !== 'ja' && WORK_LOCALE_LANGS.includes(code) && workLocales?.[code]?.[work.id]?.title)
    ? workLocales[code][work.id].title
    : work.title;
  return `${folder}/${localizedTitle}.mp3`;
}
