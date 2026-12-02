import {AUDIO_LANGS, audioRelativePath, normalizeLang, WORK_LOCALE_LANGS} from '../i18n.js';
import {normalizeSearchText} from '../catalog.js';

export const DEFAULT_R2_PUBLIC_BASE_URL = 'https://pub-1a08689c58af4e748238d558d67d4c8f.r2.dev';

/**
 * Cloudflare R2 バケット内の言語別フォルダ名マッピング（正本）。
 * 1つのバケット直下に日本語フォルダ名で6言語を格納する運用に対応する。
 */
export const R2_LANG_FOLDERS = Object.freeze({
  en: '英語',
  es: 'スペイン語',
  fr: 'フランス語',
  de: 'ドイツ語',
  it: 'イタリア語',
  ja: '日本語'
});

const FOLDER_TO_LANG = Object.freeze(
  Object.fromEntries(Object.entries(R2_LANG_FOLDERS).map(([code, folder]) => [folder, code]))
);

const AUDIO_EXT_RE = /\.(mp3|m4a|aac|ogg|wav|opus)$/i;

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
 * 例: "日本語/モナ・リザ.mp3" -> { lang: 'ja', folder: '日本語', filename: 'モナ・リザ.mp3', stem: 'モナ・リザ' }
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
    if (FOLDER_TO_LANG[first]) {
      lang = FOLDER_TO_LANG[first];
      folder = first;
    } else if (Object.prototype.hasOwnProperty.call(R2_LANG_FOLDERS, first.toLowerCase())) {
      lang = first.toLowerCase();
      folder = first;
    }
  }
  // バケット直下ファイル（例: "mona_lisa_ja.mp3"）の場合は末尾の _ja / _en 等から推定
  if (!lang) {
    const suffixMatch = filename.replace(AUDIO_EXT_RE, '').match(/(?:^|[_-])(en|es|fr|de|it|ja)$/i);
    if (suffixMatch) lang = suffixMatch[1].toLowerCase();
  }
  if (!lang) return null;

  const stem = filename.replace(AUDIO_EXT_RE, '');
  return {key: clean, lang, folder, filename, stem};
}

function cleanStemForMatch(stem) {
  return String(stem ?? '')
    // 先頭の連番プレフィックス（例: "001_", "12-", "03 "）を除去
    .replace(/^\d{1,3}[\s._-]+/, '')
    // 末尾の言語コードや長さサフィックス（例: "_ja", "-60", "_en_1m"）を除去
    .replace(/(?:[_-](?:en|es|fr|de|it|ja|jp|60|40|120|audio|guide))+$/ig, '')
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
 * 1. 正規化タイトル完全一致を最優先
 * 2. ファイル名に作品名が含まれる部分一致（最長トークン優先）を次点としてマッチ
 */
export function matchR2FilesToWorks({works = [], workLocales = {}, objectKeys = []} = {}) {
  const matchers = buildWorkMatchers(works, workLocales);
  const manifest = {};
  const matched = [];
  const unmatched = [];
  const duplicates = [];

  for (const rawKey of objectKeys) {
    const parsed = parseR2AudioKey(rawKey);
    if (!parsed) continue;
    const normFull = normalizeSearchText(parsed.stem);
    const normClean = normalizeSearchText(cleanStemForMatch(parsed.stem));
    const candidates = [normClean, normFull].filter(Boolean);

    let best = null;
    for (const {work, normalizedTokens} of matchers) {
      for (const token of normalizedTokens) {
        for (const cand of candidates) {
          if (cand === token) {
            const score = 10000 + token.length;
            if (!best || score > best.score) best = {work, score, matchType: 'exact', token};
          } else if (token.length >= 3 && (cand.includes(token) || token.includes(cand) && cand.length >= 4)) {
            const score = 1000 + Math.min(token.length, cand.length);
            if (!best || score > best.score) best = {work, score, matchType: 'contains', token};
          }
        }
      }
    }

    if (!best) {
      unmatched.push(parsed);
      continue;
    }

    const workId = best.work.id;
    if (!manifest[workId]) manifest[workId] = {};
    if (manifest[workId][parsed.lang]) {
      // 同一作品×同一言語に複数ファイルがある場合は、言語フォルダ配下のファイルを優先
      const prev = manifest[workId][parsed.lang];
      const prevInFolder = prev.includes('/');
      const nextInFolder = parsed.key.includes('/');
      duplicates.push({workId, lang: parsed.lang, existing: prev, incoming: parsed.key});
      if (!prevInFolder && nextInFolder) {
        manifest[workId][parsed.lang] = parsed.key;
      }
    } else {
      manifest[workId][parsed.lang] = parsed.key;
    }
    matched.push({
      workId,
      title: best.work.title,
      lang: parsed.lang,
      key: parsed.key,
      matchType: best.matchType
    });
  }

  return {manifest, matched, unmatched, duplicates};
}

/**
 * 作品 × 選択言語の音声再生ソースを一元解決する。
 * 優先順位：
 *   1. Cloudflare R2 マニフェスト（言語フォルダ自動紐付け結果）
 *   2. 作品データ直指定 `work.audioUrls[lang]`
 *   3. 既存のローカル音声（AUDIO_LANGS: en / es / fr / ja）
 *   4. 未実装（de / it 等で R2 未追加） -> available: false（クラッシュせず安全に「準備中」扱い）
 */
export function resolveWorkAudioSource({
  work,
  lang,
  r2Manifest = null,
  length = 60,
  appBase = null,
  baseUrl = null
} = {}) {
  const code = normalizeLang(lang);
  if (!work?.id) {
    return {available: false, status: 'unavailable', source: 'none', lang: code, url: ''};
  }

  const r2Entry = r2Manifest?.tracks?.[work.id]?.[code] || r2Manifest?.[work.id]?.[code] || null;
  if (typeof r2Entry === 'string' && r2Entry.trim()) {
    const resolvedBase = baseUrl || r2Manifest?.baseUrl || resolveR2PublicBaseUrl();
    return {
      available: true,
      status: 'ready',
      source: 'r2',
      lang: code,
      objectKey: r2Entry.trim(),
      url: buildR2AudioUrl(r2Entry.trim(), resolvedBase)
    };
  }

  const directUrl = work.audioUrls?.[code];
  if (typeof directUrl === 'string' && directUrl.trim()) {
    const resolvedBase = baseUrl || r2Manifest?.baseUrl || resolveR2PublicBaseUrl();
    return {
      available: true,
      status: 'ready',
      source: 'r2',
      lang: code,
      objectKey: directUrl.trim(),
      url: buildR2AudioUrl(directUrl.trim(), resolvedBase)
    };
  }

  if (AUDIO_LANGS.includes(code)) {
    const rel = audioRelativePath(work.id, length, code);
    const url = appBase ? new URL(rel, appBase).href : rel;
    return {
      available: true,
      status: 'ready',
      source: 'local',
      lang: code,
      objectKey: rel,
      url
    };
  }

  return {
    available: false,
    status: 'coming_soon',
    source: 'none',
    lang: code,
    url: ''
  };
}

export function expectedR2KeyForWork(work, lang, workLocales = {}) {
  const code = normalizeLang(lang);
  const folder = R2_LANG_FOLDERS[code];
  if (!folder || !work) return '';
  const localizedTitle = (code !== 'ja' && WORK_LOCALE_LANGS.includes(code) && workLocales?.[code]?.[work.id]?.title)
    ? workLocales[code][work.id].title
    : work.title;
  return `${folder}/${localizedTitle}.mp3`;
}
