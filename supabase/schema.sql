-- Louvre Audio Map — Supabase Schema (Auth + Cloud Sync + Future Plan Sharing)
-- Supabase Dashboard > SQL Editor に貼り付けて 1 回実行するだけでセットアップ完了します。

-- 1. ユーザー設定プロフィール（＋1アカウント1端末制限用のアクティブ端末ID）
create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  lang text not null default 'ja',
  prefer_elevator boolean not null default false,
  auto_play_next boolean not null default false,
  large_text boolean not null default false,
  duration integer not null default 60,
  playback_rate real not null default 1.0,
  active_device_id text,
  active_device_updated_at timestamptz,
  updated_at timestamptz not null default now()
);

-- 既存環境への安全なマイグレーション（同時ログイン1端末制限カラム）
alter table public.user_profiles
  add column if not exists active_device_id text;
alter table public.user_profiles
  add column if not exists active_device_updated_at timestamptz;

-- 2. ユーザーのマイプラン（将来の複数プラン・同行者共有用 slot / share_token / is_public を用意）
create table if not exists public.user_plans (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  slot text not null default 'default',
  title text not null default 'My Plan',
  work_ids text[] not null default '{}',
  plan_mode text not null default 'preset',
  route_id text not null default 'preset-90',
  minutes integer not null default 90,
  custom_timed_ids text[],
  custom_timed_minutes integer,
  route_edits jsonb not null default '{}'::jsonb,
  optional_work_ids jsonb not null default '{}'::jsonb,
  share_token text unique,
  is_public boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (owner_id, slot)
);

-- 既存環境への安全なマイグレーション（何度実行しても安全）
alter table public.user_plans
  add column if not exists route_edits jsonb not null default '{}'::jsonb;
alter table public.user_plans
  add column if not exists optional_work_ids jsonb not null default '{}'::jsonb;

-- 3. 鑑賞進捗（鑑賞済み作品ID・現在選択中の作品）
create table if not exists public.user_progress (
  user_id uuid primary key references auth.users (id) on delete cascade,
  viewed_ids text[] not null default '{}',
  selected_work_id text,
  floor integer not null default 1,
  updated_at timestamptz not null default now()
);

-- Row Level Security (RLS) 有効化
alter table public.user_profiles enable row level security;
alter table public.user_plans enable row level security;
alter table public.user_progress enable row level security;

-- ログイン済みユーザー向け権限付与（RLS により自分の行のみ操作可能）
grant select, insert, update, delete on table public.user_profiles to authenticated;
grant select, insert, update, delete on table public.user_plans to authenticated;
grant select on table public.user_plans to anon;
grant select, insert, update, delete on table public.user_progress to authenticated;

-- 自分のデータのみ読み書き可能
drop policy if exists "users manage own profile" on public.user_profiles;
create policy "users manage own profile"
  on public.user_profiles
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "users manage own plans" on public.user_plans;
create policy "users manage own plans"
  on public.user_plans
  for all
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

-- 将来の同行者プラン共有用: is_public = true かつ share_token 指定で閲覧のみ許可
drop policy if exists "anyone can read shared plans" on public.user_plans;
create policy "anyone can read shared plans"
  on public.user_plans
  for select
  using (is_public = true and share_token is not null);

drop policy if exists "users manage own progress" on public.user_progress;
create policy "users manage own progress"
  on public.user_progress
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 端末間の時計ずれで同期の勝ち負けが逆転しないよう、サーバー時刻で updated_at を統一
create or replace function public.set_server_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_user_profiles_updated_at on public.user_profiles;
create trigger trg_user_profiles_updated_at
  before insert or update on public.user_profiles
  for each row execute function public.set_server_updated_at();

drop trigger if exists trg_user_plans_updated_at on public.user_plans;
create trigger trg_user_plans_updated_at
  before insert or update on public.user_plans
  for each row execute function public.set_server_updated_at();

drop trigger if exists trg_user_progress_updated_at on public.user_progress;
create trigger trg_user_progress_updated_at
  before insert or update on public.user_progress
  for each row execute function public.set_server_updated_at();

-- ==============================================================================
-- 4. 匿名音声ガイド再生・完聴・保存ログ（開発者向け利用統計）
--    - ゲスト・ログイン済みユーザーともに INSERT のみ許可（SELECT/UPDATE/DELETE 不可）
--    - 個人特定情報（氏名・メール・端末ID等）は一切保存しない
--    - event_id の一意制約によりオフライン再送時の重複カウントを防止
-- ==============================================================================
create table if not exists public.audio_play_events (
  id bigint generated always as identity primary key,
  event_id uuid not null unique,
  work_id text not null check (char_length(work_id) between 1 and 80),
  lang text not null check (lang in ('ja', 'en', 'fr', 'es', 'de', 'it', 'ko', 'zh')),
  event_type text not null check (event_type in ('play', 'complete', 'stop', 'save')),
  played_sec real not null default 0 check (played_sec >= 0 and played_sec <= 7200),
  duration_sec real not null default 0 check (duration_sec >= 0 and duration_sec <= 7200),
  completion_ratio real not null default 0 check (completion_ratio >= 0 and completion_ratio <= 1),
  platform text not null default 'web' check (platform in ('web', 'ios', 'android')),
  playback_rate real not null default 1.0 check (playback_rate >= 0.5 and playback_rate <= 3.0),
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_audio_play_events_work_lang_type
  on public.audio_play_events (work_id, lang, event_type);
create index if not exists idx_audio_play_events_occurred_at
  on public.audio_play_events (occurred_at desc);

alter table public.audio_play_events enable row level security;

-- 匿名・ログイン済みともにイベント送信（on_conflict 含む）を許可。
-- FOR SELECT ポリシーを設けないため、RLS によりクライアントからの読み取りは常に 0 件に制限されます。
grant usage on schema public to anon, authenticated;
grant select, insert on table public.audio_play_events to anon, authenticated;
grant usage, select on sequence public.audio_play_events_id_seq to anon, authenticated;

drop policy if exists "anyone can insert anonymous audio events" on public.audio_play_events;
create policy "anyone can insert anonymous audio events"
  on public.audio_play_events
  for insert
  to anon, authenticated
  with check (
    char_length(work_id) between 1 and 80
    and lang in ('ja', 'en', 'fr', 'es', 'de', 'it', 'ko', 'zh')
    and event_type in ('play', 'complete', 'stop', 'save')
    and played_sec >= 0 and played_sec <= 7200
    and duration_sec >= 0 and duration_sec <= 7200
    and completion_ratio >= 0 and completion_ratio <= 1
    and platform in ('web', 'ios', 'android')
    and playback_rate >= 0.5 and playback_rate <= 3.0
  );

-- 開発者用集計ビュー（security_invoker = true のため anon/authenticated からは閲覧不可。
-- Supabase Dashboard の Table Editor / SQL Editor からそのまま参照・CSV出力できます）

-- 4-1. 作品別 × 言語別の再生数・完聴率・平均聴取秒数・保存数
create or replace view public.audio_stats_by_work_lang
with (security_invoker = true) as
select
  work_id,
  lang,
  count(*) filter (where event_type = 'play') as play_count,
  count(*) filter (where event_type = 'complete') as complete_count,
  case
    when count(*) filter (where event_type = 'play') > 0
      then round(
        (count(*) filter (where event_type = 'complete')::numeric
          / count(*) filter (where event_type = 'play')::numeric) * 100,
        1
      )
    else 0
  end as completion_rate_pct,
  round(
    coalesce(
      avg(played_sec) filter (where event_type in ('complete', 'stop') and played_sec > 0),
      0
    )::numeric,
    1
  ) as avg_played_sec,
  count(*) filter (where event_type = 'save') as save_count,
  max(occurred_at) filter (where event_type = 'play') as last_played_at
from public.audio_play_events
group by work_id, lang
order by play_count desc, work_id asc, lang asc;

-- 4-2. 作品別の総合ランキング（全言語合計＋言語別再生数内訳）
create or replace view public.audio_stats_by_work
with (security_invoker = true) as
select
  work_id,
  count(*) filter (where event_type = 'play') as total_plays,
  count(*) filter (where event_type = 'play' and lang = 'ja') as ja_plays,
  count(*) filter (where event_type = 'play' and lang = 'en') as en_plays,
  count(*) filter (where event_type = 'play' and lang = 'fr') as fr_plays,
  count(*) filter (where event_type = 'complete') as complete_count,
  case
    when count(*) filter (where event_type = 'play') > 0
      then round(
        (count(*) filter (where event_type = 'complete')::numeric
          / count(*) filter (where event_type = 'play')::numeric) * 100,
        1
      )
    else 0
  end as completion_rate_pct,
  count(*) filter (where event_type = 'save') as save_count,
  max(occurred_at) filter (where event_type = 'play') as last_played_at
from public.audio_play_events
group by work_id
order by total_plays desc, work_id asc;

-- 4-3. 日別 × 言語別の推移
create or replace view public.audio_stats_daily
with (security_invoker = true) as
select
  date_trunc('day', occurred_at at time zone 'UTC')::date as day_utc,
  lang,
  count(*) filter (where event_type = 'play') as play_count,
  count(*) filter (where event_type = 'complete') as complete_count,
  count(*) filter (where event_type = 'save') as save_count
from public.audio_play_events
group by 1, 2
order by day_utc desc, lang asc;

-- ==============================================================================
-- 5. マルチプラットフォーム共通パス状態管理（Web / App Store / Google Play）
--    - 消耗型（Consumable）購入を unused（未開始）として登録し、購入から90日以内に有効化
--    - 初回有料音声再生または「パスを有効化する」押下で active へ遷移しカウント開始
--    - サーバー時刻（now()）基準で unused -> active -> expired を統一管理
-- ==============================================================================
create table if not exists public.user_passes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_id text not null check (plan_id in ('day1', 'day3', 'annual')),
  status text not null default 'unused' check (status in ('unused', 'active', 'expired')),
  platform text not null default 'web' check (platform in ('web', 'ios', 'android')),
  provider text not null default 'web',
  product_id text,
  store_transaction_id text,
  purchased_at timestamptz not null default now(),
  activation_deadline timestamptz not null default (now() + interval '90 days'),
  activated_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_passes_user_status
  on public.user_passes (user_id, status, purchased_at desc);

create unique index if not exists idx_user_passes_user_tx
  on public.user_passes (user_id, store_transaction_id)
  where store_transaction_id is not null;

alter table public.user_passes enable row level security;

grant select, insert, update on table public.user_passes to authenticated;

drop policy if exists "users read own passes" on public.user_passes;
create policy "users read own passes"
  on public.user_passes
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "users insert own passes" on public.user_passes;
create policy "users insert own passes"
  on public.user_passes
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "users update own passes" on public.user_passes;
create policy "users update own passes"
  on public.user_passes
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists trg_user_passes_updated_at on public.user_passes;
create trigger trg_user_passes_updated_at
  before insert or update on public.user_passes
  for each row execute function public.set_server_updated_at();

-- 5-1. 購入完了パスを unused（90日有効化期限）で登録（同一 store_transaction_id は冪等返却）
create or replace function public.register_user_pass(
  p_plan_id text,
  p_platform text default 'web',
  p_provider text default 'web',
  p_product_id text default null,
  p_store_transaction_id text default null
)
returns public.user_passes
language plpgsql
security invoker
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_row public.user_passes;
begin
  if v_uid is null then
    raise exception 'authentication required';
  end if;
  if p_plan_id not in ('day1', 'day3', 'annual') then
    raise exception 'invalid plan_id';
  end if;

  if p_store_transaction_id is not null and btrim(p_store_transaction_id) <> '' then
    select * into v_row
      from public.user_passes
      where user_id = v_uid and store_transaction_id = p_store_transaction_id
      limit 1;
    if found then
      return v_row;
    end if;
  end if;

  insert into public.user_passes (
    user_id, plan_id, status, platform, provider, product_id, store_transaction_id,
    purchased_at, activation_deadline, activated_at, expires_at
  )
  values (
    v_uid,
    p_plan_id,
    'unused',
    case when p_platform in ('web', 'ios', 'android') then p_platform else 'web' end,
    coalesce(nullif(btrim(p_provider), ''), 'web'),
    nullif(btrim(coalesce(p_product_id, '')), ''),
    nullif(btrim(coalesce(p_store_transaction_id, '')), ''),
    v_now,
    v_now + interval '90 days',
    null,
    null
  )
  returning * into v_row;

  return v_row;
end;
$$;

-- 5-2. 未開始（unused）パスをサーバー時刻基準で有効化（active）し、24h / 72h / 365日 の有効期限を確定
create or replace function public.activate_user_pass(p_pass_id uuid)
returns public.user_passes
language plpgsql
security invoker
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_row public.user_passes;
  v_duration interval;
begin
  if v_uid is null then
    raise exception 'authentication required';
  end if;

  select * into v_row
    from public.user_passes
    where id = p_pass_id and user_id = v_uid
    for update;

  if not found then
    raise exception 'pass not found';
  end if;

  if v_row.status = 'unused' then
    if v_row.activation_deadline <= v_now then
      update public.user_passes
        set status = 'expired'
        where id = v_row.id
        returning * into v_row;
      return v_row;
    end if;

    v_duration := case v_row.plan_id
      when 'day1' then interval '24 hours'
      when 'day3' then interval '72 hours'
      when 'annual' then interval '365 days'
      else interval '72 hours'
    end;

    update public.user_passes
      set status = 'active',
          activated_at = v_now,
          expires_at = v_now + v_duration
      where id = v_row.id
      returning * into v_row;
    return v_row;
  end if;

  if v_row.status = 'active' and v_row.expires_at is not null and v_row.expires_at <= v_now then
    update public.user_passes
      set status = 'expired'
      where id = v_row.id
      returning * into v_row;
  end if;

  return v_row;
end;
$$;

-- 5-3. 期限切れ判定をサーバー時刻基準で一括反映し、ユーザーの全パス一覧を返却
create or replace function public.sync_user_passes()
returns setof public.user_passes
language plpgsql
security invoker
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
begin
  if v_uid is null then
    return;
  end if;

  update public.user_passes
    set status = 'expired'
    where user_id = v_uid
      and (
        (status = 'unused' and activation_deadline <= v_now)
        or (status = 'active' and expires_at is not null and expires_at <= v_now)
      );

  return query
    select *
      from public.user_passes
      where user_id = v_uid
      order by
        case status when 'active' then 0 when 'unused' then 1 else 2 end,
        purchased_at desc;
end;
$$;

grant execute on function public.register_user_pass(text, text, text, text, text) to authenticated;
grant execute on function public.activate_user_pass(uuid) to authenticated;
grant execute on function public.sync_user_passes() to authenticated;
