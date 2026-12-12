-- ════════════════════════════════════════════════════════════════
--  PLUS Design Studio — Supabase setup
--  Paste this whole file into Supabase → SQL Editor → New query → Run.
--  Safe to run more than once.
-- ════════════════════════════════════════════════════════════════

-- Clear access rules left on these tables by any earlier setup: an old
-- "allow everyone" rule would quietly override the private ones below.
-- This file recreates every rule it needs.
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename = any (array['profiles','designs','quotes','quote_notes'])
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- ── PROFILES (one per customer account) ─────────────────────────
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  full_name  text,
  phone      text,
  is_admin   boolean not null default false,
  created_at timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.profiles add column if not exists full_name text;
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists is_admin boolean not null default false;
alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles enable row level security;

-- True when the signed-in user is a studio admin
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$;

drop policy if exists "profiles: read own or admin" on public.profiles;
create policy "profiles: read own or admin" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Customers may edit their name/phone but never is_admin
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

-- Create a profile automatically on sign-up
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, new.raw_user_meta_data->>'full_name')
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- Backfill profiles for any accounts that already exist
insert into public.profiles (id, full_name)
select id, raw_user_meta_data->>'full_name' from auth.users
on conflict (id) do nothing;


-- ── SAVED DESIGNS ───────────────────────────────────────────────
create table if not exists public.designs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text check (char_length(name) <= 200),
  data       jsonb not null check (pg_column_size(data) < 20000),
  created_at timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.designs add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete cascade;
alter table public.designs add column if not exists name text check (char_length(name) <= 200);
alter table public.designs add column if not exists data jsonb check (pg_column_size(data) < 20000);
alter table public.designs add column if not exists created_at timestamptz not null default now();
create index if not exists designs_user_idx on public.designs (user_id, created_at desc);
alter table public.designs enable row level security;

drop policy if exists "designs: owner only" on public.designs;
create policy "designs: owner only" on public.designs
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.designs from anon, authenticated;
grant select, insert, delete on public.designs to authenticated;


-- ── QUOTE REQUESTS ──────────────────────────────────────────────
create table if not exists public.quotes (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid references auth.users(id) on delete set null,
  contact_name      text not null check (char_length(contact_name) between 1 and 200),
  contact_email     text not null check (contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(contact_email) <= 320),
  contact_phone     text check (char_length(contact_phone) <= 50),
  notes             text check (char_length(notes) <= 5000),
  design            jsonb not null check (pg_column_size(design) < 20000),
  summary           jsonb not null default '{}'::jsonb check (pg_column_size(summary) < 20000),
  status            text not null default 'requested'
                    check (status in ('requested','quoted','deposit_paid','in_production','balance_paid','shipped','cancelled')),
  price_cents       integer check (price_cents >= 0),
  deposit_cents     integer check (deposit_cents >= 0),
  amount_paid_cents integer not null default 0 check (amount_paid_cents >= 0),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.quotes add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.quotes add column if not exists contact_name text check (char_length(contact_name) between 1 and 200);
alter table public.quotes add column if not exists contact_email text check (contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(contact_email) <= 320);
alter table public.quotes add column if not exists contact_phone text check (char_length(contact_phone) <= 50);
alter table public.quotes add column if not exists notes text check (char_length(notes) <= 5000);
alter table public.quotes add column if not exists design jsonb check (pg_column_size(design) < 20000);
alter table public.quotes add column if not exists summary jsonb not null default '{}'::jsonb check (pg_column_size(summary) < 20000);
alter table public.quotes add column if not exists status text not null default 'requested' check (status in ('requested','quoted','deposit_paid','in_production','balance_paid','shipped','cancelled'));
alter table public.quotes add column if not exists price_cents integer check (price_cents >= 0);
alter table public.quotes add column if not exists deposit_cents integer check (deposit_cents >= 0);
alter table public.quotes add column if not exists amount_paid_cents integer not null default 0 check (amount_paid_cents >= 0);
alter table public.quotes add column if not exists created_at timestamptz not null default now();
alter table public.quotes add column if not exists updated_at timestamptz not null default now();
create index if not exists quotes_user_idx on public.quotes (user_id, created_at desc);
create index if not exists quotes_status_idx on public.quotes (status, created_at desc);
alter table public.quotes enable row level security;

-- Anyone (guest or signed in) can send a request; they can only attach it to themselves
drop policy if exists "quotes: anyone can request" on public.quotes;
create policy "quotes: anyone can request" on public.quotes
  for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());

drop policy if exists "quotes: customer reads own, admin reads all" on public.quotes;
create policy "quotes: customer reads own, admin reads all" on public.quotes
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists "quotes: admin updates" on public.quotes;
create policy "quotes: admin updates" on public.quotes
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Column-level rights: customers can't set status/price on insert; only admin fields are updatable
revoke all on public.quotes from anon, authenticated;
grant insert (id, user_id, contact_name, contact_email, contact_phone, notes, design, summary)
  on public.quotes to anon, authenticated;
grant select on public.quotes to authenticated;
grant update (status, price_cents, deposit_cents, amount_paid_cents) on public.quotes to authenticated;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists quotes_touch on public.quotes;
create trigger quotes_touch before update on public.quotes
  for each row execute function public.touch_updated_at();


-- ── INTERNAL NOTES (admin only, never visible to customers) ─────
create table if not exists public.quote_notes (
  quote_id   uuid primary key references public.quotes(id) on delete cascade,
  notes      text,
  updated_at timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.quote_notes add column if not exists notes text;
alter table public.quote_notes add column if not exists updated_at timestamptz not null default now();
alter table public.quote_notes enable row level security;
drop policy if exists "quote_notes: admin only" on public.quote_notes;
create policy "quote_notes: admin only" on public.quote_notes
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.quote_notes from anon, authenticated;
grant select, insert, update on public.quote_notes to authenticated;


-- ── ARTWORK FILE STORAGE ────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'artwork', 'artwork', false, 52428800,  -- 50 MB
  array['image/png','image/jpeg','image/svg+xml','application/pdf','application/postscript',
        'application/illustrator','image/vnd.adobe.photoshop','application/x-photoshop',
        'image/x-eps','application/eps','application/octet-stream']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Anyone can upload artwork (guests too); files are private
drop policy if exists "artwork: anyone can upload" on storage.objects;
create policy "artwork: anyone can upload" on storage.objects
  for insert to anon, authenticated with check (bucket_id = 'artwork');

-- Only the uploader (if signed in) or an admin can view/download
drop policy if exists "artwork: owner or admin can read" on storage.objects;
create policy "artwork: owner or admin can read" on storage.objects
  for select to authenticated
  using (bucket_id = 'artwork' and (owner_id = (select auth.uid()::text) or public.is_admin()));


-- ════════════════════════════════════════════════════════════════
--  LAST STEP — make yourself an admin.
--  1) Create your account on the live site (Sign in → Sign up) and confirm your email.
--  2) Replace the email below with yours and run just this statement:
--
--  update public.profiles set is_admin = true
--  where id = (select id from auth.users where email = 'you@example.com');
-- ════════════════════════════════════════════════════════════════

-- Make the API see the new tables immediately
notify pgrst, 'reload schema';
