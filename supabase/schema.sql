-- Cigma Supabase Postgres Schema (with Row Level Security)
-- Run this in Supabase Dashboard -> SQL Editor

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null default 'Friend',
  cigarettes_per_day integer not null default 12 check (cigarettes_per_day between 1 and 100),
  years_smoked integer not null default 0 check (years_smoked >= 0),
  price_per_pack numeric(10, 2) not null default 12 check (price_per_pack > 0),
  currency text not null default 'RM',
  triggers text[] not null default '{}',
  why_quitting text not null default '',
  approach text not null default 'cold_turkey' check (approach in ('cold_turkey', 'gradual', 'undecided')),
  quit_date timestamptz not null default now(),
  stats_token text not null unique,
  updated_at timestamptz not null default now()
);

create table if not exists public.checkins (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  mood text not null,
  craving_level smallint not null check (craving_level between 1 and 10),
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.craving_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trigger text not null,
  intensity smallint not null check (intensity between 1 and 10),
  outcome text not null check (outcome in ('passed', 'slipped', 'distracted')),
  duration_minutes integer not null default 1,
  created_at timestamptz not null default now()
);

-- Indexes on foreign keys and query paths
create index if not exists idx_checkins_user_created on public.checkins (user_id, created_at desc);
create index if not exists idx_craving_logs_user_created on public.craving_logs (user_id, created_at desc);

-- Enable Row Level Security
alter table public.profiles enable row level security;
alter table public.checkins enable row level security;
alter table public.craving_logs enable row level security;

-- RLS Policies using (select auth.uid()) for initPlan caching
create policy "Users manage own profile" on public.profiles
  for all using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage own checkins" on public.checkins
  for all using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage own craving logs" on public.craving_logs
  for all using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
