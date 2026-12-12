-- ════════════════════════════════════════════════════════════════════
--  P.L.U.S. marketplace site (public/index.html): tables + security
--
--  Run this in Supabase → SQL Editor AFTER supabase/schema.sql.
--  Safe to re-run: it creates what is missing and replaces the policies.
--
--  The site talks to these tables straight from the browser with the
--  public anon key, so Row Level Security below is the ONLY thing that
--  stops visitors from reading other people's emails, messages and
--  applications. site-fixes.js sends the signed-in user's token with
--  every request so these rules can tell who is asking.
-- ════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- Clear access rules left on these tables by any earlier setup: an old
-- "allow everyone" rule would quietly override the private ones below.
-- This file recreates every rule it needs.
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename = any (array['users','jobs','bids','contracts','messages','job_comments','contact_submissions','producer_applications','listings','reviews','ratings','collections','credit_log'])
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- ── helpers ─────────────────────────────────────────────────────────
-- Email of the signed-in user, lower-cased ('' when signed out).
create or replace function public.plus_me()
returns text language sql stable as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

-- ── users: public profile per account ───────────────────────────────
create table if not exists public.users (
  id             uuid primary key references auth.users (id) on delete cascade,
  name           text,
  email          text,
  role           text not null default 'creator' check (role in ('creator','producer','admin')),
  handle         text,
  studio         text,
  specialty      text,
  location       text,
  bio            text,
  avatar_url     text,
  services       jsonb,
  is_accepting   boolean not null default true,
  completed_jobs integer not null default 0,
  credits        integer not null default 0,
  credit_balance integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.users add column if not exists name text;
alter table public.users add column if not exists email text;
alter table public.users add column if not exists role text not null default 'creator' check (role in ('creator','producer','admin'));
alter table public.users add column if not exists handle text;
alter table public.users add column if not exists studio text;
alter table public.users add column if not exists specialty text;
alter table public.users add column if not exists location text;
alter table public.users add column if not exists bio text;
alter table public.users add column if not exists avatar_url text;
alter table public.users add column if not exists services jsonb;
alter table public.users add column if not exists is_accepting boolean not null default true;
alter table public.users add column if not exists completed_jobs integer not null default 0;
alter table public.users add column if not exists credits integer not null default 0;
alter table public.users add column if not exists credit_balance integer not null default 0;
alter table public.users add column if not exists created_at timestamptz not null default now();
alter table public.users add column if not exists updated_at timestamptz not null default now();

-- Is the signed-in user a site admin? (security definer so it can read
-- users without tripping the users policies.)
create or replace function public.plus_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where id = auth.uid() and role = 'admin')
$$;

-- New sign-ups get a users row automatically (also when email
-- confirmation is on and the browser has no session yet). Visitors can
-- only pick creator or producer; admin is granted by hand (see README).
create or replace function public.plus_handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.users (id, email, name, role, handle, studio, specialty, location)
  values (
    new.id, new.email,
    coalesce(nullif(m ->> 'name', ''), split_part(new.email, '@', 1)),
    case when m ->> 'role' = 'producer' then 'producer' else 'creator' end,
    m ->> 'handle', m ->> 'studio', m ->> 'specialty', m ->> 'location'
  )
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists plus_on_auth_user_created on auth.users;
create trigger plus_on_auth_user_created
  after insert on auth.users for each row execute function public.plus_handle_new_user();

-- Accounts made before this script ran get their row too
insert into public.users (id, email, name, role)
select id, email,
       coalesce(nullif(raw_user_meta_data ->> 'name', ''), split_part(email, '@', 1)),
       case when raw_user_meta_data ->> 'role' = 'producer' then 'producer' else 'creator' end
from auth.users
on conflict (id) do nothing;

-- Members may edit their profile, but not their role, email, credits or
-- job count. Becoming a producer goes through the application → admin.
create or replace function public.plus_users_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.plus_is_admin() or auth.uid() is null then  -- admin, or SQL editor / service role
    new.updated_at := now();
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.email := coalesce(auth.jwt() ->> 'email', new.email);
    if new.role not in ('creator','producer') then new.role := 'creator'; end if;
    new.credits := 0; new.credit_balance := 0; new.completed_jobs := 0;
  else
    -- a creator may switch to producer once (the site's "switch role"); nobody may self-promote to admin
    if new.role is distinct from old.role and not (old.role = 'creator' and new.role = 'producer') then
      new.role := old.role;
    end if;
    new.email := old.email;
    new.credits := old.credits;
    new.credit_balance := old.credit_balance;
    new.completed_jobs := old.completed_jobs;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists plus_users_guard on public.users;
create trigger plus_users_guard before insert or update on public.users
  for each row execute function public.plus_users_guard();

alter table public.users enable row level security;
drop policy if exists users_read on public.users;
create policy users_read on public.users for select
  using (id = auth.uid() or role = 'producer' or public.plus_is_admin());
drop policy if exists users_insert_self on public.users;
create policy users_insert_self on public.users for insert to authenticated
  with check (id = auth.uid());
drop policy if exists users_update on public.users;
create policy users_update on public.users for update to authenticated
  using (id = auth.uid() or public.plus_is_admin())
  with check (id = auth.uid() or public.plus_is_admin());

-- ── jobs: the public job board ──────────────────────────────────────
create table if not exists public.jobs (
  id              uuid primary key default gen_random_uuid(),
  creator_id      uuid references auth.users (id) on delete set null default auth.uid(),
  customer_name   text,
  customer_email  text,
  title           text,
  garment         text,
  qty             integer,
  method          text,
  timeline        text,
  budget          text,
  color_hex       text,
  color_name      text,
  notes           text,
  description     text,
  country         text,
  currency        text default 'USD',
  status          text not null default 'open',
  producer_name   text,
  accepted_bid_id uuid,
  bid_count       integer not null default 0,
  deposit_paid_at timestamptz,
  posted_at       timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.jobs add column if not exists creator_id uuid references auth.users (id) on delete set null default auth.uid();
alter table public.jobs add column if not exists customer_name text;
alter table public.jobs add column if not exists customer_email text;
alter table public.jobs add column if not exists title text;
alter table public.jobs add column if not exists garment text;
alter table public.jobs add column if not exists qty integer;
alter table public.jobs add column if not exists method text;
alter table public.jobs add column if not exists timeline text;
alter table public.jobs add column if not exists budget text;
alter table public.jobs add column if not exists color_hex text;
alter table public.jobs add column if not exists color_name text;
alter table public.jobs add column if not exists notes text;
alter table public.jobs add column if not exists description text;
alter table public.jobs add column if not exists country text;
alter table public.jobs add column if not exists currency text default 'USD';
alter table public.jobs add column if not exists status text not null default 'open';
alter table public.jobs add column if not exists producer_name text;
alter table public.jobs add column if not exists accepted_bid_id uuid;
alter table public.jobs add column if not exists bid_count integer not null default 0;
alter table public.jobs add column if not exists deposit_paid_at timestamptz;
alter table public.jobs add column if not exists posted_at timestamptz not null default now();
alter table public.jobs add column if not exists updated_at timestamptz not null default now();
create index if not exists jobs_posted_idx on public.jobs (posted_at desc);

alter table public.jobs enable row level security;
drop policy if exists jobs_read on public.jobs;
create policy jobs_read on public.jobs for select using (true);
drop policy if exists jobs_insert on public.jobs;
create policy jobs_insert on public.jobs for insert to authenticated
  with check (creator_id = auth.uid());
drop policy if exists jobs_owner_write on public.jobs;
create policy jobs_owner_write on public.jobs for update to authenticated
  using (creator_id = auth.uid() or lower(customer_email) = public.plus_me() or public.plus_is_admin());
drop policy if exists jobs_owner_delete on public.jobs;
create policy jobs_owner_delete on public.jobs for delete to authenticated
  using (creator_id = auth.uid() or public.plus_is_admin());

-- ── bids: producers bidding on jobs ─────────────────────────────────
create table if not exists public.bids (
  id               uuid primary key default gen_random_uuid(),
  job_id           uuid references public.jobs (id) on delete cascade,
  bidder_id        uuid references auth.users (id) on delete set null default auth.uid(),
  producer_name    text,
  producer_contact text,
  price_per_unit   numeric,
  turnaround_days  integer,
  note             text,
  status           text not null default 'pending',
  submitted_at     timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.bids add column if not exists job_id uuid references public.jobs (id) on delete cascade;
alter table public.bids add column if not exists bidder_id uuid references auth.users (id) on delete set null default auth.uid();
alter table public.bids add column if not exists producer_name text;
alter table public.bids add column if not exists producer_contact text;
alter table public.bids add column if not exists price_per_unit numeric;
alter table public.bids add column if not exists turnaround_days integer;
alter table public.bids add column if not exists note text;
alter table public.bids add column if not exists status text not null default 'pending';
alter table public.bids add column if not exists submitted_at timestamptz not null default now();
create index if not exists bids_job_idx on public.bids (job_id);

alter table public.bids enable row level security;
drop policy if exists bids_read on public.bids;
create policy bids_read on public.bids for select using (
  bidder_id = auth.uid()
  or lower(producer_contact) = public.plus_me()
  or exists (select 1 from public.jobs j where j.id = job_id
             and (j.creator_id = auth.uid() or lower(j.customer_email) = public.plus_me()))
  or public.plus_is_admin()
);
drop policy if exists bids_insert on public.bids;
create policy bids_insert on public.bids for insert to authenticated
  with check (bidder_id = auth.uid());
drop policy if exists bids_update on public.bids;
create policy bids_update on public.bids for update to authenticated using (
  bidder_id = auth.uid()
  or exists (select 1 from public.jobs j where j.id = job_id
             and (j.creator_id = auth.uid() or lower(j.customer_email) = public.plus_me()))
  or public.plus_is_admin()
);

-- Keep jobs.bid_count current so the board can show counts without
-- exposing other people's bids.
create or replace function public.plus_bid_count()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.jobs set bid_count = (select count(*) from public.bids where job_id = coalesce(new.job_id, old.job_id))
   where id = coalesce(new.job_id, old.job_id);
  return null;
end $$;
drop trigger if exists plus_bid_count on public.bids;
create trigger plus_bid_count after insert or delete on public.bids
  for each row execute function public.plus_bid_count();

-- ── contracts: an accepted bid ──────────────────────────────────────
create table if not exists public.contracts (
  id              uuid primary key default gen_random_uuid(),
  job_id          uuid references public.jobs (id) on delete set null,
  bid_id          uuid references public.bids (id) on delete set null,
  client_id       uuid references auth.users (id) on delete set null default auth.uid(),
  client_name     text,
  client_email    text,
  producer_name   text,
  producer_email  text,
  garment         text,
  qty             integer,
  method          text,
  price_per_unit  numeric,
  total_amount    numeric,
  deposit_amount  numeric,
  balance_amount  numeric,
  currency        text default 'USD',
  status          text not null default 'pending_deposit',
  created_at      timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.contracts add column if not exists job_id uuid references public.jobs (id) on delete set null;
alter table public.contracts add column if not exists bid_id uuid references public.bids (id) on delete set null;
alter table public.contracts add column if not exists client_id uuid references auth.users (id) on delete set null default auth.uid();
alter table public.contracts add column if not exists client_name text;
alter table public.contracts add column if not exists client_email text;
alter table public.contracts add column if not exists producer_name text;
alter table public.contracts add column if not exists producer_email text;
alter table public.contracts add column if not exists garment text;
alter table public.contracts add column if not exists qty integer;
alter table public.contracts add column if not exists method text;
alter table public.contracts add column if not exists price_per_unit numeric;
alter table public.contracts add column if not exists total_amount numeric;
alter table public.contracts add column if not exists deposit_amount numeric;
alter table public.contracts add column if not exists balance_amount numeric;
alter table public.contracts add column if not exists currency text default 'USD';
alter table public.contracts add column if not exists status text not null default 'pending_deposit';
alter table public.contracts add column if not exists created_at timestamptz not null default now();
alter table public.contracts enable row level security;
drop policy if exists contracts_read on public.contracts;
create policy contracts_read on public.contracts for select to authenticated using (
  client_id = auth.uid() or lower(client_email) = public.plus_me()
  or lower(producer_email) = public.plus_me() or public.plus_is_admin()
);
drop policy if exists contracts_insert on public.contracts;
create policy contracts_insert on public.contracts for insert to authenticated
  with check (client_id = auth.uid());
drop policy if exists contracts_update on public.contracts;
create policy contracts_update on public.contracts for update to authenticated using (
  client_id = auth.uid() or lower(producer_email) = public.plus_me() or public.plus_is_admin()
);

-- ── messages: private job/bid conversations ─────────────────────────
create table if not exists public.messages (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid references public.jobs (id) on delete cascade,
  bid_id      uuid references public.bids (id) on delete set null,
  sender_id   uuid references auth.users (id) on delete set null default auth.uid(),
  from_name   text,
  from_email  text,
  to_email    text,
  message     text not null,
  read        boolean not null default false,
  created_at  timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.messages add column if not exists job_id uuid references public.jobs (id) on delete cascade;
alter table public.messages add column if not exists bid_id uuid references public.bids (id) on delete set null;
alter table public.messages add column if not exists sender_id uuid references auth.users (id) on delete set null default auth.uid();
alter table public.messages add column if not exists from_name text;
alter table public.messages add column if not exists from_email text;
alter table public.messages add column if not exists to_email text;
alter table public.messages add column if not exists message text;
alter table public.messages add column if not exists read boolean not null default false;
alter table public.messages add column if not exists created_at timestamptz not null default now();
-- the sender is always the signed-in account, whatever the form said
create or replace function public.plus_message_sender()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then
    new.sender_id := auth.uid();
    new.from_email := auth.jwt() ->> 'email';
  end if;
  return new;
end $$;
drop trigger if exists plus_message_sender on public.messages;
create trigger plus_message_sender before insert on public.messages
  for each row execute function public.plus_message_sender();

alter table public.messages enable row level security;
drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select to authenticated using (
  sender_id = auth.uid() or lower(from_email) = public.plus_me()
  or lower(to_email) = public.plus_me() or public.plus_is_admin()
);
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid());
drop policy if exists messages_mark_read on public.messages;
create policy messages_mark_read on public.messages for update to authenticated
  using (lower(to_email) = public.plus_me() or public.plus_is_admin());

-- ── job_comments: public questions on a job ─────────────────────────
create table if not exists public.job_comments (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid references public.jobs (id) on delete cascade,
  author_id    uuid references auth.users (id) on delete set null default auth.uid(),
  author_name  text,
  author_email text,
  message      text not null,
  created_at   timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.job_comments add column if not exists job_id uuid references public.jobs (id) on delete cascade;
alter table public.job_comments add column if not exists author_id uuid references auth.users (id) on delete set null default auth.uid();
alter table public.job_comments add column if not exists author_name text;
alter table public.job_comments add column if not exists author_email text;
alter table public.job_comments add column if not exists message text;
alter table public.job_comments add column if not exists created_at timestamptz not null default now();
-- comments are public: don't publish the commenter's email address
create or replace function public.plus_comment_author()
returns trigger language plpgsql as $$
begin
  new.author_id := auth.uid();
  new.author_email := null;
  return new;
end $$;
drop trigger if exists plus_comment_author on public.job_comments;
create trigger plus_comment_author before insert on public.job_comments
  for each row execute function public.plus_comment_author();

alter table public.job_comments enable row level security;
drop policy if exists comments_read on public.job_comments;
create policy comments_read on public.job_comments for select using (true);
drop policy if exists comments_insert on public.job_comments;
create policy comments_insert on public.job_comments for insert to authenticated with check (true);
drop policy if exists comments_delete on public.job_comments;
create policy comments_delete on public.job_comments for delete to authenticated
  using (author_id = auth.uid() or public.plus_is_admin());

-- ── contact_submissions: the contact form ───────────────────────────
create table if not exists public.contact_submissions (
  id           uuid primary key default gen_random_uuid(),
  name         text,
  email        text,
  garment      text,
  qty          text,
  method       text,
  timeline     text,
  message      text,
  submitted_at timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.contact_submissions add column if not exists name text;
alter table public.contact_submissions add column if not exists email text;
alter table public.contact_submissions add column if not exists garment text;
alter table public.contact_submissions add column if not exists qty text;
alter table public.contact_submissions add column if not exists method text;
alter table public.contact_submissions add column if not exists timeline text;
alter table public.contact_submissions add column if not exists message text;
alter table public.contact_submissions add column if not exists submitted_at timestamptz not null default now();
alter table public.contact_submissions enable row level security;
drop policy if exists contact_insert on public.contact_submissions;
create policy contact_insert on public.contact_submissions for insert with check (true);
drop policy if exists contact_admin on public.contact_submissions;
create policy contact_admin on public.contact_submissions for select using (public.plus_is_admin());

-- ── producer_applications: "Join as producer" ───────────────────────
create table if not exists public.producer_applications (
  id              uuid primary key default gen_random_uuid(),
  studio_name     text,
  contact_name    text,
  email           text,
  phone           text,
  instagram       text,
  location        text,
  country         text,
  website         text,
  bio             text,
  services        text,
  min_qty         integer,
  max_qty         integer,
  turnaround_days integer,
  price_range     text,
  currency        text,
  portfolio_links text,
  notes           text,
  status          text not null default 'pending',
  submitted_at    timestamptz not null default now(),
  reviewed_at     timestamptz
);
-- (older copies of this table get any missing columns)
alter table public.producer_applications add column if not exists studio_name text;
alter table public.producer_applications add column if not exists contact_name text;
alter table public.producer_applications add column if not exists email text;
alter table public.producer_applications add column if not exists phone text;
alter table public.producer_applications add column if not exists instagram text;
alter table public.producer_applications add column if not exists location text;
alter table public.producer_applications add column if not exists country text;
alter table public.producer_applications add column if not exists website text;
alter table public.producer_applications add column if not exists bio text;
alter table public.producer_applications add column if not exists services text;
alter table public.producer_applications add column if not exists min_qty integer;
alter table public.producer_applications add column if not exists max_qty integer;
alter table public.producer_applications add column if not exists turnaround_days integer;
alter table public.producer_applications add column if not exists price_range text;
alter table public.producer_applications add column if not exists currency text;
alter table public.producer_applications add column if not exists portfolio_links text;
alter table public.producer_applications add column if not exists notes text;
alter table public.producer_applications add column if not exists status text not null default 'pending';
alter table public.producer_applications add column if not exists submitted_at timestamptz not null default now();
alter table public.producer_applications add column if not exists reviewed_at timestamptz;
alter table public.producer_applications enable row level security;
drop policy if exists apps_insert on public.producer_applications;
create policy apps_insert on public.producer_applications for insert
  with check (status = 'pending');
drop policy if exists apps_read on public.producer_applications;
create policy apps_read on public.producer_applications for select
  using (public.plus_is_admin() or (auth.uid() is not null and lower(email) = public.plus_me()));
drop policy if exists apps_admin_update on public.producer_applications;
create policy apps_admin_update on public.producer_applications for update
  using (public.plus_is_admin());

-- ── listings: the design marketplace ────────────────────────────────
create table if not exists public.listings (
  id           uuid primary key default gen_random_uuid(),
  seller_id    uuid references auth.users (id) on delete set null default auth.uid(),
  seller_name  text,
  seller_email text,
  title        text not null,
  description  text,
  type         text,
  category     text,
  price        numeric,
  images       jsonb,
  status       text not null default 'active',
  created_at   timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.listings add column if not exists seller_id uuid references auth.users (id) on delete set null default auth.uid();
alter table public.listings add column if not exists seller_name text;
alter table public.listings add column if not exists seller_email text;
alter table public.listings add column if not exists title text;
alter table public.listings add column if not exists description text;
alter table public.listings add column if not exists type text;
alter table public.listings add column if not exists category text;
alter table public.listings add column if not exists price numeric;
alter table public.listings add column if not exists images jsonb;
alter table public.listings add column if not exists status text not null default 'active';
alter table public.listings add column if not exists created_at timestamptz not null default now();
alter table public.listings enable row level security;
drop policy if exists listings_read on public.listings;
create policy listings_read on public.listings for select
  using (status = 'active' or seller_id = auth.uid() or public.plus_is_admin());
drop policy if exists listings_insert on public.listings;
create policy listings_insert on public.listings for insert to authenticated
  with check (seller_id = auth.uid());
drop policy if exists listings_owner on public.listings;
create policy listings_owner on public.listings for update to authenticated
  using (seller_id = auth.uid() or public.plus_is_admin());
drop policy if exists listings_owner_delete on public.listings;
create policy listings_owner_delete on public.listings for delete to authenticated
  using (seller_id = auth.uid() or public.plus_is_admin());

-- ── reviews / ratings ───────────────────────────────────────────────
create table if not exists public.reviews (
  id             uuid primary key default gen_random_uuid(),
  contract_id    uuid,
  job_id         uuid,
  reviewer_id    uuid references auth.users (id) on delete set null default auth.uid(),
  producer_name  text,
  producer_id    text,
  reviewer_name  text,
  reviewer_email text,
  rating         integer check (rating between 1 and 5),
  comment        text,
  created_at     timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.reviews add column if not exists contract_id uuid;
alter table public.reviews add column if not exists job_id uuid;
alter table public.reviews add column if not exists reviewer_id uuid references auth.users (id) on delete set null default auth.uid();
alter table public.reviews add column if not exists producer_name text;
alter table public.reviews add column if not exists producer_id text;
alter table public.reviews add column if not exists reviewer_name text;
alter table public.reviews add column if not exists reviewer_email text;
alter table public.reviews add column if not exists rating integer check (rating between 1 and 5);
alter table public.reviews add column if not exists comment text;
alter table public.reviews add column if not exists created_at timestamptz not null default now();
alter table public.reviews enable row level security;
drop policy if exists reviews_read on public.reviews;
create policy reviews_read on public.reviews for select using (true);
drop policy if exists reviews_insert on public.reviews;
create policy reviews_insert on public.reviews for insert to authenticated
  with check (reviewer_id = auth.uid());

create table if not exists public.ratings (
  id          uuid primary key default gen_random_uuid(),
  job_id      text,
  reviewer_id uuid references auth.users (id) on delete set null default auth.uid(),
  target_role text,
  review      jsonb,
  created_at  timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.ratings add column if not exists job_id text;
alter table public.ratings add column if not exists reviewer_id uuid references auth.users (id) on delete set null default auth.uid();
alter table public.ratings add column if not exists target_role text;
alter table public.ratings add column if not exists review jsonb;
alter table public.ratings add column if not exists created_at timestamptz not null default now();
alter table public.ratings enable row level security;
drop policy if exists ratings_read on public.ratings;
create policy ratings_read on public.ratings for select using (true);
drop policy if exists ratings_insert on public.ratings;
create policy ratings_insert on public.ratings for insert to authenticated
  with check (reviewer_id = auth.uid());

-- ── collections ─────────────────────────────────────────────────────
create table if not exists public.collections (
  id          text primary key,
  user_id     uuid references public.users (id) on delete cascade default auth.uid(),
  name        text,
  season      text,
  manifesto   text,
  bg          text,
  color1      text,
  color2      text,
  font        text,
  visibility  text not null default 'public',
  pieces      jsonb,
  palette     jsonb,
  tags        jsonb,
  featured    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.collections add column if not exists user_id uuid references public.users (id) on delete cascade default auth.uid();
alter table public.collections add column if not exists name text;
alter table public.collections add column if not exists season text;
alter table public.collections add column if not exists manifesto text;
alter table public.collections add column if not exists bg text;
alter table public.collections add column if not exists color1 text;
alter table public.collections add column if not exists color2 text;
alter table public.collections add column if not exists font text;
alter table public.collections add column if not exists visibility text not null default 'public';
alter table public.collections add column if not exists pieces jsonb;
alter table public.collections add column if not exists palette jsonb;
alter table public.collections add column if not exists tags jsonb;
alter table public.collections add column if not exists featured boolean not null default false;
alter table public.collections add column if not exists created_at timestamptz not null default now();
alter table public.collections add column if not exists updated_at timestamptz not null default now();
alter table public.collections enable row level security;
drop policy if exists collections_read on public.collections;
create policy collections_read on public.collections for select
  using (visibility = 'public' or user_id = auth.uid() or public.plus_is_admin());
drop policy if exists collections_own on public.collections;
create policy collections_own on public.collections for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ── credit_log ──────────────────────────────────────────────────────
create table if not exists public.credit_log (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users (id) on delete cascade default auth.uid(),
  type          text,
  amount        integer,
  reference_id  text,
  balance_after integer,
  created_at    timestamptz not null default now()
);
-- (older copies of this table get any missing columns)
alter table public.credit_log add column if not exists user_id uuid references auth.users (id) on delete cascade default auth.uid();
alter table public.credit_log add column if not exists type text;
alter table public.credit_log add column if not exists amount integer;
alter table public.credit_log add column if not exists reference_id text;
alter table public.credit_log add column if not exists balance_after integer;
alter table public.credit_log add column if not exists created_at timestamptz not null default now();
alter table public.credit_log enable row level security;
drop policy if exists credit_log_own on public.credit_log;
create policy credit_log_own on public.credit_log for select
  using (user_id = auth.uid() or public.plus_is_admin());
drop policy if exists credit_log_insert on public.credit_log;
create policy credit_log_insert on public.credit_log for insert to authenticated
  with check (user_id = auth.uid());

-- ── public homepage numbers ─────────────────────────────────────────
create or replace function public.plus_stats()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'open_jobs', (select count(*) from public.jobs where status = 'open'),
    'bids',      (select count(*) from public.bids),
    'producers', (select count(*) from public.users where role = 'producer')
  )
$$;
grant execute on function public.plus_stats() to anon, authenticated;

-- Live job-board updates (the site subscribes to changes on jobs)
do $$ begin
  alter publication supabase_realtime add table public.jobs;
exception when others then null; end $$;

-- Make the API see the new tables immediately
notify pgrst, 'reload schema';
