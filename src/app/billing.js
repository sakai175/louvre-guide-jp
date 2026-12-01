export const BILLING_STORAGE_KEY = 'louvre-guide-billing-v1';

/**
 * 無料プランで利用可能な範囲の定数定義（一括買い切りモデル）
 * - 滞在時間：45分のみ（作品数は 3 / 4 / 5 作品）
 * - オーディオ再生：無料版45分コースに組み込まれている作品（3〜5作品すべて）を解放、プラン外はロック
 *   （コース未選択時のフォールバックは代表3作品：mona / victory / venus）
 * - 作品の追加・カスタマイズ / マイプラン（1から作成）：有料プランで解放
 */
export const FREE_ALLOWED_MINUTES = Object.freeze([45]);
export const FREE_DEFAULT_MINUTES = 45;
export const FREE_COUNT_BOUNDS = Object.freeze({minutes: 45, min: 3, recommended: 4, max: 5});
export const FREE_AUDIO_WORK_IDS = Object.freeze(['mona', 'victory', 'venus']);

const FREE_MINUTES_SET = new Set(FREE_ALLOWED_MINUTES);
const FREE_AUDIO_SET = new Set(FREE_AUDIO_WORK_IDS);

function readPersistedBilling(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(BILLING_STORAGE_KEY);
    if (!raw) return {isPaidUser: false, purchasedAt: null, provider: 'none'};
    const parsed = JSON.parse(raw);
    return {
      isPaidUser: Boolean(parsed?.isPaidUser),
      purchasedAt: typeof parsed?.purchasedAt === 'string' ? parsed.purchasedAt : null,
      provider: typeof parsed?.provider === 'string' ? parsed.provider : 'none'
    };
  } catch {
    return {isPaidUser: false, purchasedAt: null, provider: 'none'};
  }
}

function writePersistedBilling(record, storage = globalThis.localStorage) {
  try {
    storage?.setItem?.(BILLING_STORAGE_KEY, JSON.stringify({
      isPaidUser: Boolean(record.isPaidUser),
      purchasedAt: record.purchasedAt || null,
      provider: record.provider || 'none'
    }));
  } catch { /* ignore private mode quota errors */ }
}

/**
 * 課金状態と決済実行を集約する専用サービス（一括買い切りモデル）。
 * 将来的に本番決済（Stripe Checkout / 決済リンク / レシート検証等）へ移行する際は、
 * `executeCheckout()` の1箇所のみを本番決済処理へ差し替えることで全画面へ反映できる。
 */
export function createBillingService({storage = globalThis.localStorage, onChange = null, getFreePlanWorkIds = null} = {}) {
  let record = readPersistedBilling(storage);
  let freePlanWorkIdsProvider = typeof getFreePlanWorkIds === 'function' ? getFreePlanWorkIds : null;

  const notify = () => {
    if (typeof onChange === 'function') onChange(getStatus());
  };

  function setFreePlanWorkIdsProvider(provider) {
    freePlanWorkIdsProvider = typeof provider === 'function' ? provider : null;
  }

  function getStatus() {
    return {...record};
  }

  function isPaidUser() {
    return Boolean(record.isPaidUser);
  }

  function canUseDuration(minutes) {
    if (isPaidUser()) return true;
    return FREE_MINUTES_SET.has(Number(minutes));
  }

  function canPlayAudio(workId, allowedPlanIds = null) {
    if (isPaidUser()) return true;
    const target = String(workId || '');
    if (!target) return false;
    const rawPlanIds = Array.isArray(allowedPlanIds)
      ? allowedPlanIds
      : (freePlanWorkIdsProvider ? freePlanWorkIdsProvider() : null);
    if (Array.isArray(rawPlanIds) && rawPlanIds.length > 0) {
      const capped = rawPlanIds.slice(0, FREE_COUNT_BOUNDS.max).map(id => String(id || ''));
      return capped.includes(target);
    }
    return FREE_AUDIO_SET.has(target);
  }

  function canCustomizePlan() {
    return isPaidUser();
  }

  function canCreateCustomPlan() {
    return isPaidUser();
  }

  function canUseThemeCourse() {
    return isPaidUser();
  }

  function resolveDurationBounds(minutes, baseBounds) {
    if (isPaidUser()) return baseBounds;
    return {...FREE_COUNT_BOUNDS};
  }

  /**
   * 【本番決済差し替えポイント（単一メソッド）】
   * 現在は UAT 確認用の擬似決済として即時成功を返す。
   * 本番導入時はここを Stripe Checkout 等の決済実行＋検証処理へ差し替えるだけで移行可能。
   */
  async function executeCheckout({mode = 'uat'} = {}) {
    return {
      ok: true,
      provider: mode,
      purchasedAt: new Date().toISOString()
    };
  }

  async function purchaseOneTimePass(options = {}) {
    const result = await executeCheckout(options);
    if (!result?.ok) return {ok: false, isPaidUser: isPaidUser()};
    record = {
      isPaidUser: true,
      purchasedAt: result.purchasedAt || new Date().toISOString(),
      provider: result.provider || 'uat'
    };
    writePersistedBilling(record, storage);
    notify();
    return {ok: true, isPaidUser: true};
  }

  function resetToFree() {
    record = {isPaidUser: false, purchasedAt: null, provider: 'none'};
    writePersistedBilling(record, storage);
    notify();
    return {isPaidUser: false};
  }

  return {
    getStatus,
    isPaidUser,
    setFreePlanWorkIdsProvider,
    canUseDuration,
    canPlayAudio,
    canCustomizePlan,
    canCreateCustomPlan,
    canUseThemeCourse,
    resolveDurationBounds,
    executeCheckout,
    purchaseOneTimePass,
    resetToFree
  };
}
