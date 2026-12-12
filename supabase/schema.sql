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

-- Read-only widget snapshot table (synced from app, read by Scriptable via get_widget_stats RPC)
create table if not exists public.widget_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stats_token text not null unique check (char_length(stats_token) >= 16),
  log_date text not null,
  smoked_today integer not null default 0 check (smoked_today between 0 and 200),
  today_limit integer not null default 0 check (today_limit between 0 and 200),
  days_smoke_free integer not null default 0 check (days_smoke_free between 0 and 36500),
  money_saved numeric(10, 2) not null default 0 check (money_saved >= 0),
  currency text not null default 'RM',
  cigarettes_avoided integer not null default 0 check (cigarettes_avoided >= 0),
  days_until_quit integer not null default 0 check (days_until_quit >= 0),
  next_milestone text not null default '24 Hours Free',
  updated_at timestamptz not null default now()
);

alter table public.widget_snapshots enable row level security;

create policy "Users select own widget snapshot" on public.widget_snapshots
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users insert own widget snapshot" on public.widget_snapshots
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users update own widget snapshot" on public.widget_snapshots
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete own widget snapshot" on public.widget_snapshots
  for delete to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.get_widget_stats(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.widget_snapshots%rowtype;
begin
  if p_token is null or char_length(p_token) < 16 then
    return null;
  end if;

  select * into v_row
  from public.widget_snapshots
  where stats_token = p_token
  limit 1;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'logDate', v_row.log_date,
    'smokedToday', v_row.smoked_today,
    'todayLimit', v_row.today_limit,
    'daysSmokeFree', v_row.days_smoke_free,
    'moneySaved', v_row.money_saved,
    'currency', v_row.currency,
    'cigarettesAvoided', v_row.cigarettes_avoided,
    'daysUntilQuit', v_row.days_until_quit,
    'nextMilestone', v_row.next_milestone,
    'updatedAt', v_row.updated_at
  );
end;
$$;

revoke all on function public.get_widget_stats(text) from public;
grant execute on function public.get_widget_stats(text) to anon, authenticated;

-- Explicit Data API grants (RLS still enforces per-user row isolation)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.checkins to authenticated;
grant select, insert, update, delete on public.craving_logs to authenticated;
grant select, insert, update, delete on public.widget_snapshots to authenticated;

-- Enable Realtime broadcasts for account-wide widget snapshot sync
alter publication supabase_realtime add table public.widget_snapshots;

-- Optional additive table for multi-device daily smoke log history sync
create table if not exists public.daily_logs (
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date text not null check (log_date ~ '^\d{4}-\d{2}-\d{2}$'),
  smoked boolean not null default false,
  count integer not null default 0 check (count between 0 and 200),
  updated_at timestamptz not null default now(),
  primary key (user_id, log_date)
);

alter table public.daily_logs enable row level security;

create policy "Users select own daily logs" on public.daily_logs
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users insert own daily logs" on public.daily_logs
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users update own daily logs" on public.daily_logs
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete own daily logs" on public.daily_logs
  for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.daily_logs to authenticated;
