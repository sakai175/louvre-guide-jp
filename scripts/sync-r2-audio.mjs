import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  DEFAULT_R2_PUBLIC_BASE_URL,
  R2_LANG_FOLDERS,
  buildR2AudioUrl,
  matchR2FilesToWorks
} from '../src/app/r2-audio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const WORKS_PATH = path.join(ROOT_DIR, 'src', 'works.json');
const LOCALES_DIR = path.join(ROOT_DIR, 'src', 'locales');
const DEFAULT_MANIFEST_PATH = path.join(ROOT_DIR, 'src', 'r2-audio-manifest.json');

/**
 * `.env` / `.env.local` を簡易読み込みする（既に process.env に設定済みの値は上書きしない）。
 */
function loadDotEnvFiles() {
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.join(ROOT_DIR, filename);
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = val;
    }
  }
}

function parseCliArgs(argv) {
  const opts = {
    keys: [],
    fromFile: null,
    manifestPath: DEFAULT_MANIFEST_PATH,
    baseUrl: null,
    dryRun: false,
    help: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--from-file' && argv[i + 1]) {
      opts.fromFile = argv[++i];
    } else if (arg === '--keys' && argv[i + 1]) {
      const raw = argv[++i];
      for (const item of raw.split(/[\r\n,]+/)) {
        const clean = item.trim();
        if (clean) opts.keys.push(clean);
      }
    } else if (arg === '--base-url' && argv[i + 1]) {
      opts.baseUrl = argv[++i].trim().replace(/\/+$/, '');
    } else if (arg === '--manifest' && argv[i + 1]) {
      opts.manifestPath = path.resolve(argv[++i]);
    }
  }
  return opts;
}

function printHelp() {
  console.log(`
Louvre Audio Map — Cloudflare R2 音声自動照合・マニフェスト同期ツール

使い方:
  npm run sync:r2-audio                              # .env の R2 API キーでバケットを直接スキャン
  npm run sync:r2-audio -- --from-file keys.txt      # テキスト/JSON のファイル一覧から照合
  npm run sync:r2-audio -- --keys "japanese/mona_lisa_ja.mp3,english/mona_lisa_en.mp3"

オプション:
  --from-file <path>   オブジェクトキー一覧のテキスト（1行1キー）または JSON ファイル
  --keys <list>        カンマ/改行区切りでオブジェクトキーを直接指定
  --dry-run            マニフェストを書き換えずに照合結果のみ表示
  --base-url <url>     R2 公開ベースURLを上書き
  --manifest <path>    出力先マニフェストのパスを指定（既定: src/r2-audio-manifest.json）
  -h, --help           このヘルプを表示

必要な環境変数（バケット直接スキャン時、.env または環境変数へ設定）:
  R2_ACCOUNT_ID          Cloudflare アカウントID
  R2_BUCKET_NAME         R2 バケット名
  R2_ACCESS_KEY_ID       R2 S3互換 API アクセスキーID（読み取り権限のみで可）
  R2_SECRET_ACCESS_KEY   R2 S3互換 API シークレットアクセスキー
  VITE_R2_AUDIO_BASE_URL （任意）公開配信ベースURL（既定: ${DEFAULT_R2_PUBLIC_BASE_URL}）
`.trim());
}

function decodeXmlEntities(str) {
  return String(str ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * 外部ライブラリなしで Cloudflare R2 の S3 互換 API（ListObjectsV2）を AWS SigV4 署名付きで呼び出す。
 */
async function listR2BucketKeys({accountId, bucketName, accessKeyId, secretAccessKey, endpoint = null}) {
  const host = endpoint
    ? new URL(endpoint).host
    : `${accountId}.r2.cloudflarestorage.com`;
  const protocol = endpoint ? new URL(endpoint).protocol : 'https:';
  const region = 'auto';
  const service = 's3';
  const emptyPayloadHash = sha256Hex('');
  const keys = [];

  let continuationToken = null;
  let pageCount = 0;

  while (true) {
    pageCount += 1;
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);

    const queryPairs = [['list-type', '2'], ['max-keys', '1000']];
    if (continuationToken) queryPairs.push(['continuation-token', continuationToken]);
    queryPairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

    const canonicalQuery = queryPairs
      .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
      .join('&');
    const canonicalUri = `/${encodeRfc3986(bucketName)}`;
    const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${emptyPayloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

    const canonicalRequest = [
      'GET',
      canonicalUri,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders,
      emptyPayloadHash
    ].join('\n');

    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest)
    ].join('\n');

    const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, region);
    const kService = hmacSha256(kRegion, service);
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

    const authHeader = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    const url = `${protocol}//${host}${canonicalUri}?${canonicalQuery}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Host: host,
        'x-amz-date': amzDate,
        'x-amz-content-sha256': emptyPayloadHash,
        Authorization: authHeader
      }
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`R2 ListObjectsV2 失敗 (HTTP ${res.status}): ${errText.slice(0, 400)}`);
    }

    const xml = await res.text();
    const keyMatches = xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g);
    for (const m of keyMatches) {
      const decoded = decodeXmlEntities(m[1]).trim();
      if (decoded) keys.push(decoded);
    }

    const truncated = /<IsTruncated>\s*true\s*<\/IsTruncated>/i.test(xml);
    const nextTokenMatch = xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/);
    if (!truncated || !nextTokenMatch) break;
    continuationToken = decodeXmlEntities(nextTokenMatch[1]).trim();
    if (pageCount > 200) break;
  }

  return keys;
}

function readKeysFromFile(filePath) {
  const absPath = path.resolve(filePath);
  const raw = fs.readFileSync(absPath, 'utf8').trim();
  if (!raw) return [];
  if (raw.startsWith('[') || raw.startsWith('{')) {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map(item => (typeof item === 'string' ? item : item?.key || item?.Key || '')).filter(Boolean);
    }
    const list = parsed.objects || parsed.Contents || parsed.keys || [];
    if (Array.isArray(list)) {
      return list.map(item => (typeof item === 'string' ? item : item?.key || item?.Key || '')).filter(Boolean);
    }
  }
  return raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
}

function loadWorksAndLocales() {
  const works = JSON.parse(fs.readFileSync(WORKS_PATH, 'utf8'));
  const workLocales = {};
  for (const lang of ['en', 'es', 'fr', 'de', 'it']) {
    const p = path.join(LOCALES_DIR, `works.${lang}.json`);
    if (fs.existsSync(p)) {
      workLocales[lang] = JSON.parse(fs.readFileSync(p, 'utf8'));
    }
  }
  return {works, workLocales};
}

function sortTracks(tracks) {
  const sorted = {};
  for (const workId of Object.keys(tracks).sort()) {
    const langMap = tracks[workId];
    if (!langMap || typeof langMap !== 'object') continue;
    const orderedLangs = {};
    for (const lang of ['en', 'es', 'fr', 'de', 'it', 'ja']) {
      if (langMap[lang]) orderedLangs[lang] = langMap[lang];
    }
    if (Object.keys(orderedLangs).length) sorted[workId] = orderedLangs;
  }
  return sorted;
}

async function main() {
  loadDotEnvFiles();
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  let objectKeys = [];
  let sourceLabel = '';

  if (opts.fromFile) {
    objectKeys = readKeysFromFile(opts.fromFile);
    sourceLabel = `ファイル (${opts.fromFile})`;
  } else if (opts.keys.length > 0) {
    objectKeys = opts.keys;
    sourceLabel = 'CLI引数 (--keys)';
  } else {
    const accountId = process.env.R2_ACCOUNT_ID || '';
    const bucketName = process.env.R2_BUCKET_NAME || '';
    const accessKeyId = process.env.R2_ACCESS_KEY_ID || '';
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || '';
    const endpoint = process.env.R2_ENDPOINT || null;

    if (!accountId || !bucketName || !accessKeyId || !secretAccessKey) {
      console.error('エラー: Cloudflare R2 の接続情報が不足しています。');
      console.error('以下のいずれかの方法で実行してください:');
      console.error('  1) .env に R2_ACCOUNT_ID / R2_BUCKET_NAME / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY を設定して実行');
      console.error('  2) --from-file <一覧ファイル> または --keys "japanese/mona_lisa_ja.mp3,..." を指定して実行');
      process.exitCode = 1;
      return;
    }
    objectKeys = await listR2BucketKeys({accountId, bucketName, accessKeyId, secretAccessKey, endpoint});
    sourceLabel = `Cloudflare R2 バケット (${bucketName})`;
  }

  const {works, workLocales} = loadWorksAndLocales();
  const result = matchR2FilesToWorks({works, workLocales, objectKeys});

  let existingManifest = null;
  if (fs.existsSync(opts.manifestPath)) {
    try {
      existingManifest = JSON.parse(fs.readFileSync(opts.manifestPath, 'utf8'));
    } catch {
      existingManifest = null;
    }
  }

  const baseUrl = opts.baseUrl
    || process.env.VITE_R2_AUDIO_BASE_URL
    || existingManifest?.baseUrl
    || DEFAULT_R2_PUBLIC_BASE_URL;

  const nextManifest = {
    version: 2,
    baseUrl: String(baseUrl).replace(/\/+$/, ''),
    folders: {...R2_LANG_FOLDERS},
    updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    tracks: sortTracks(result.manifest)
  };

  const countByLang = {en: 0, es: 0, fr: 0, de: 0, it: 0, ja: 0};
  for (const langMap of Object.values(nextManifest.tracks)) {
    for (const lang of Object.keys(langMap)) {
      if (lang in countByLang) countByLang[lang] += 1;
    }
  }

  console.log(`\n[R2音声照合] 参照元: ${sourceLabel}`);
  console.log(`  検出キー数     : ${objectKeys.length}`);
  console.log(`  照合成功       : ${result.matched.length} 件`);
  console.log(`  未一致ファイル : ${result.unmatched.length} 件`);
  console.log(`  曖昧なファイル : ${result.ambiguous.length} 件`);
  console.log(`  競合スロット   : ${result.conflicts.length} 件`);
  console.log('  言語別登録数   :', Object.entries(countByLang).map(([k, v]) => `${R2_LANG_FOLDERS[k]}(${k})=${v}`).join(' / '));

  if (result.matched.length) {
    console.log('\n  [照合サンプル（最大10件）]');
    for (const item of result.matched.slice(0, 10)) {
      const url = buildR2AudioUrl(item.key, nextManifest.baseUrl);
      console.log(`    - [${item.lang}] ${item.workId} (${item.title}) <- ${item.key} [${item.matchType}]`);
      console.log(`      URL: ${url}`);
    }
  }

  if (result.unmatched.length) {
    console.log('\n  [未一致ファイル一覧（自動登録しません）]');
    for (const item of result.unmatched) {
      console.log(`    - ${item.key} (${item.reason})`);
    }
  }

  if (result.ambiguous.length) {
    console.log('\n  [確認が必要な曖昧ファイル一覧（自動登録しません）]');
    for (const item of result.ambiguous) {
      const candidates = (item.candidates || []).map(candidate => `${candidate.workId}: ${candidate.title}`).join(' / ');
      console.log(`    - ${item.key} (${item.reason})${candidates ? ` -> ${candidates}` : ''}`);
    }
  }

  if (result.conflicts.length) {
    console.log('\n  [確認が必要な重複一覧（同一言語×同一作品を自動登録しません）]');
    for (const item of result.conflicts) {
      console.log(`    - [${item.lang}] ${item.workId}: ${item.keys.join(' / ')}`);
    }
  }

  if (opts.dryRun) {
    console.log('\n[--dry-run] マニフェストは更新せず終了しました。');
    if (result.unmatched.length || result.ambiguous.length || result.conflicts.length) {
      process.exitCode = 2;
    }
    return;
  }

  fs.writeFileSync(opts.manifestPath, `${JSON.stringify(nextManifest, null, 2)}\n`, 'utf8');
  console.log(`\nマニフェストを更新しました: ${path.relative(ROOT_DIR, opts.manifestPath)}`);
  if (result.unmatched.length || result.ambiguous.length || result.conflicts.length) {
    console.error('\n確認が必要なファイルがあるため、推測による紐付けは行いませんでした。上記一覧を確認してください。');
    process.exitCode = 2;
  }
}

main().catch(err => {
  console.error('[R2音声照合エラー]', err?.message || err);
  process.exitCode = 1;
});
