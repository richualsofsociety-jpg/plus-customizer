-- ════════════════════════════════════════════════════════════════════
--  P.L.U.S. — Asset Store (design assets sold by P.L.U.S.)
--  Run AFTER site-schema.sql and tokens.sql. Safe to run more than once.
--
--  • Admins add assets (title, price, preview image, the file to sell).
--  • Anyone can browse active assets and see the preview.
--  • Buy by card (create-payment → stripe-webhook) or with tokens.
--  • The file is in a PRIVATE bucket: only admins and people who bought
--    that asset can download it (the browser gets a short-lived link).
--  • Prices always come from the database, never from the browser.
-- ════════════════════════════════════════════════════════════════════

create table if not exists public.assets (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  title        text not null check (char_length(title) between 1 and 120),
  description  text check (char_length(description) <= 2000),
  category     text not null default 'graphics'
               check (category in ('graphics', 'tech_packs', 'mockups', 'patterns', 'brand_kits', 'other')),
  formats      text check (char_length(formats) <= 120),          -- e.g. "AI, PNG, PDF"
  price_cents  integer not null check (price_cents between 100 and 100000),   -- $1 to $1,000
  preview_path text check (char_length(preview_path) <= 300),     -- in the public asset-previews bucket
  file_path    text check (char_length(file_path) <= 300),        -- in the private asset-files bucket
  file_name    text check (char_length(file_name) <= 200),
  file_size    bigint,
  active       boolean not null default false,                    -- only active assets show in the store
  sort         integer not null default 0
);
create index if not exists assets_active_idx on public.assets (active, sort, created_at desc);

create table if not exists public.asset_purchases (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  asset_id    uuid not null references public.assets(id) on delete restrict,
  buyer_id    uuid not null references auth.users(id) on delete cascade,
  price_cents integer not null check (price_cents >= 0),
  method      text not null check (method in ('card', 'tokens', 'gift')),
  status      text not null default 'pending' check (status in ('pending', 'paid')),
  stripe_payment_intent text,
  paid_at     timestamptz
);
create unique index if not exists asset_purchases_once on public.asset_purchases (asset_id, buyer_id) where status = 'paid';
create index if not exists asset_purchases_buyer_idx on public.asset_purchases (buyer_id, created_at desc);

alter table public.assets enable row level security;
alter table public.asset_purchases enable row level security;

drop policy if exists "assets: browse active" on public.assets;
create policy "assets: browse active" on public.assets for select to anon, authenticated
  using (active or public.plus_is_admin());
drop policy if exists "assets: admins manage" on public.assets;
create policy "assets: admins manage" on public.assets for all to authenticated
  using (public.plus_is_admin()) with check (public.plus_is_admin());

drop policy if exists "purchases: own or admin" on public.asset_purchases;
create policy "purchases: own or admin" on public.asset_purchases for select to authenticated
  using (buyer_id = auth.uid() or public.plus_is_admin());

revoke all on public.assets, public.asset_purchases from anon, authenticated;
grant select on public.assets to anon, authenticated;
grant insert, update, delete on public.assets to authenticated;      -- the policy limits this to admins
grant select on public.asset_purchases to authenticated;              -- purchases are only made by the functions below

create or replace function public.plus_assets_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists assets_touch on public.assets;
create trigger assets_touch before update on public.assets for each row execute function public.plus_assets_touch();

-- does the signed-in person own this asset?
create or replace function public.plus_owns_asset(p_asset uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.asset_purchases where asset_id = p_asset and buyer_id = auth.uid() and status = 'paid')
$$;

-- buy with tokens (1 token = 10¢)
create or replace function public.plus_buy_asset_with_tokens(p_asset uuid)
returns json language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.assets;
begin
  if uid is null then raise exception 'Please sign in.'; end if;
  select * into a from public.assets where id = p_asset and active;
  if not found then raise exception 'That asset isn''t available.'; end if;
  if public.plus_owns_asset(p_asset) then raise exception 'You already own this asset. Download it from your Asset Store library.'; end if;
  perform public.plus_token_lock(uid);
  if public.plus_token_cents(uid) < a.price_cents then raise exception 'Not enough tokens for this asset.'; end if;
  insert into public.token_ledger (user_id, cents, kind, ref, note)
  values (uid, -a.price_cents, 'order_payment', a.id, 'Asset: ' || left(a.title, 100));
  insert into public.asset_purchases (asset_id, buyer_id, price_cents, method, status, paid_at)
  values (a.id, uid, a.price_cents, 'tokens', 'paid', now());
  return json_build_object('paid', round(a.price_cents / 10.0, 1), 'balance', round(public.plus_token_cents(uid) / 10.0, 1));
end $$;

-- card payments: called by the stripe-webhook (service role only)
create or replace function public.plus_asset_paid(p_purchase uuid, p_amount integer, p_currency text, p_intent text)
returns text language plpgsql security definer set search_path = public as $$
declare pu public.asset_purchases;
begin
  select * into pu from public.asset_purchases where id = p_purchase for update;
  if not found then return 'not found'; end if;
  if pu.status = 'paid' then return 'already paid'; end if;
  if p_amount < pu.price_cents or lower(p_currency) <> 'usd' then return 'amount mismatch'; end if;
  if exists (select 1 from public.asset_purchases where asset_id = pu.asset_id and buyer_id = pu.buyer_id and status = 'paid') then
    -- paid twice for the same asset: keep the record, admins can refund in Stripe
    update public.asset_purchases set stripe_payment_intent = p_intent where id = pu.id;
    return 'already owned';
  end if;
  update public.asset_purchases set status = 'paid', paid_at = now(), stripe_payment_intent = p_intent where id = pu.id;
  return 'ok';
end $$;

revoke all on function public.plus_owns_asset(uuid), public.plus_buy_asset_with_tokens(uuid), public.plus_asset_paid(uuid, integer, text, text) from public, anon;
grant execute on function public.plus_owns_asset(uuid), public.plus_buy_asset_with_tokens(uuid) to authenticated;
revoke all on function public.plus_asset_paid(uuid, integer, text, text) from authenticated;

-- ── storage ─────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('asset-previews', 'asset-previews', true, 10485760,   -- 10 MB previews
        array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit)
values ('asset-files', 'asset-files', false, 524288000)        -- 500 MB files, any type
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit;

drop policy if exists "asset previews: admins upload" on storage.objects;
create policy "asset previews: admins upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'asset-previews' and public.plus_is_admin());
drop policy if exists "asset previews: admins change" on storage.objects;
create policy "asset previews: admins change" on storage.objects for update to authenticated
  using (bucket_id = 'asset-previews' and public.plus_is_admin());
drop policy if exists "asset previews: admins delete" on storage.objects;
create policy "asset previews: admins delete" on storage.objects for delete to authenticated
  using (bucket_id = 'asset-previews' and public.plus_is_admin());

drop policy if exists "asset files: admins upload" on storage.objects;
create policy "asset files: admins upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'asset-files' and public.plus_is_admin());
drop policy if exists "asset files: admins change" on storage.objects;
create policy "asset files: admins change" on storage.objects for update to authenticated
  using (bucket_id = 'asset-files' and public.plus_is_admin());
drop policy if exists "asset files: admins delete" on storage.objects;
create policy "asset files: admins delete" on storage.objects for delete to authenticated
  using (bucket_id = 'asset-files' and public.plus_is_admin());
-- download: admins, or someone who bought the asset this file belongs to
drop policy if exists "asset files: buyers download" on storage.objects;
create policy "asset files: buyers download" on storage.objects for select to authenticated
  using (bucket_id = 'asset-files' and (
    public.plus_is_admin() or exists (
      select 1 from public.asset_purchases pu join public.assets a on a.id = pu.asset_id
      where pu.buyer_id = auth.uid() and pu.status = 'paid' and a.file_path = storage.objects.name)));

notify pgrst, 'reload schema';
