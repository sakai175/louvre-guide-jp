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
