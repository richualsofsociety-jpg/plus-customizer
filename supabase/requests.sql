-- ════════════════════════════════════════════════════════════════════
--  P.L.U.S. — production requests (run AFTER site-schema.sql)
--
--  The "Start a production request" form on the site saves here.
--    • Anyone can send one, signed in or not.
--    • Signed-in customers can see their own requests.
--    • Only admins see everyone's, change the status and use the
--      sourcing sheet (suppliers, unit costs, internal notes), which
--      customers never see.
--    • Reference photos and artwork go in the private "requests" bucket.
--  Safe to run more than once.
-- ════════════════════════════════════════════════════════════════════

create table if not exists public.production_requests (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id) on delete set null,
  contact_name  text not null check (char_length(contact_name) between 1 and 200),
  contact_email text not null check (contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(contact_email) <= 320),
  contact_phone text check (char_length(contact_phone) <= 50),
  brand         text check (char_length(brand) <= 200),
  project_name  text check (char_length(project_name) <= 200),
  service       text check (char_length(service) <= 60),
  garment       text check (char_length(garment) <= 100),
  total_qty     integer check (total_qty between 0 and 1000000),
  deadline      date,
  budget        text check (char_length(budget) <= 100),
  spec          jsonb not null default '{}'::jsonb check (pg_column_size(spec) < 30000),
  files         jsonb not null default '[]'::jsonb check (pg_column_size(files) < 20000),
  status        text not null default 'new'
                check (status in ('new','reviewing','sourcing','quoted','approved','in_production','complete','declined')),
  quote_total   numeric check (quote_total >= 0),
  quote_message text check (char_length(quote_message) <= 5000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
-- Studio purchase orders: line items + turnaround (only admins can set these)
alter table public.production_requests add column if not exists quote_items jsonb not null default '[]'::jsonb;
alter table public.production_requests add column if not exists quote_turnaround text;
do $$ begin
  alter table public.production_requests add constraint production_requests_quote_items_chk
    check (jsonb_typeof(quote_items) = 'array' and jsonb_array_length(quote_items) <= 40 and pg_column_size(quote_items) < 20000);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.production_requests add constraint production_requests_quote_turnaround_chk
    check (char_length(quote_turnaround) <= 200);
exception when duplicate_object then null; end $$;
create index if not exists production_requests_status_idx on public.production_requests (status, created_at desc);
create index if not exists production_requests_user_idx on public.production_requests (user_id, created_at desc);
alter table public.production_requests enable row level security;

-- Clear any earlier rules on these tables; this file recreates the ones it needs
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename = any (array['production_requests','request_sourcing'])
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- Anyone can send a request; a signed-in sender can only attach it to themselves
create policy "requests: anyone can send" on public.production_requests
  for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());

create policy "requests: own or admin can read" on public.production_requests
  for select to authenticated
  using (user_id = auth.uid() or public.plus_is_admin());

create policy "requests: admin updates" on public.production_requests
  for update to authenticated
  using (public.plus_is_admin()) with check (public.plus_is_admin());

-- Column rights: senders can't set the status or a quote
revoke all on public.production_requests from anon, authenticated;
grant insert (id, user_id, contact_name, contact_email, contact_phone, brand, project_name, service,
              garment, total_qty, deadline, budget, spec, files)
  on public.production_requests to anon, authenticated;
grant select on public.production_requests to authenticated;
grant update (status, quote_total, quote_message, quote_items, quote_turnaround) on public.production_requests to authenticated;

create or replace function public.plus_touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists production_requests_touch on public.production_requests;
create trigger production_requests_touch before update on public.production_requests
  for each row execute function public.plus_touch_updated_at();


-- ── sourcing sheet (admin only, never visible to customers) ─────────
create table if not exists public.request_sourcing (
  request_id uuid primary key references public.production_requests(id) on delete cascade,
  lines      jsonb not null default '[]'::jsonb check (pg_column_size(lines) < 30000),
  margin_pct numeric not null default 35 check (margin_pct between 0 and 500),
  notes      text check (char_length(notes) <= 10000),
  updated_at timestamptz not null default now()
);
alter table public.request_sourcing enable row level security;
create policy "sourcing: admin only" on public.request_sourcing
  for all to authenticated
  using (public.plus_is_admin()) with check (public.plus_is_admin());
revoke all on public.request_sourcing from anon, authenticated;
grant select, insert, update on public.request_sourcing to authenticated;


-- ── reference photos and artwork ────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'requests', 'requests', false, 26214400,  -- 25 MB a file
  array['image/png','image/jpeg','image/webp','image/heic','image/heif','image/gif','image/svg+xml',
        'application/pdf','application/postscript','application/illustrator','image/vnd.adobe.photoshop',
        'application/x-photoshop','application/zip','application/octet-stream']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Anyone can upload (guests too); files are private
drop policy if exists "requests: anyone can upload" on storage.objects;
create policy "requests: anyone can upload" on storage.objects
  for insert to anon, authenticated with check (bucket_id = 'requests');

-- Only the person who uploaded it (if signed in) or an admin can open a file
drop policy if exists "requests: owner or admin can read" on storage.objects;
create policy "requests: owner or admin can read" on storage.objects
  for select to authenticated
  using (bucket_id = 'requests' and (owner_id = (select auth.uid()::text) or public.plus_is_admin()));

notify pgrst, 'reload schema';
