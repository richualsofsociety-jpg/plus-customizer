-- ════════════════════════════════════════════════════════════════════
--  P.L.U.S. Tokens (run AFTER payments.sql)
--
--  1 token = $1.00 of P.L.U.S. credit. Balances are stored in cents.
--    • Buy tokens by card (Stripe) for yourself, or as a gift.
--    • Send a gift from your balance: a note, a card style and an
--      optional Design Studio design. The recipient claims it with a
--      private link/code.
--    • Spend tokens on order deposits and balances.
--
--  Every change to a balance is a row in token_ledger, written only by the
--  functions below (never by the browser), so nobody can give themselves
--  tokens. Card purchases are only credited by the Stripe webhook.
--  Safe to run more than once.
-- ════════════════════════════════════════════════════════════════════

-- ── ledger: one row per balance change ──────────────────────────────
create table if not exists public.token_ledger (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  cents      integer not null check (cents <> 0),
  kind       text not null check (kind in ('purchase','gift_sent','gift_received','gift_returned','order_payment','grant','adjustment')),
  ref        uuid,
  note       text check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists token_ledger_user_idx on public.token_ledger (user_id, created_at desc);
-- a purchase, a claim or a return can only ever be credited once
create unique index if not exists token_ledger_once on public.token_ledger (kind, ref)
  where ref is not null and kind in ('purchase','gift_sent','gift_received','gift_returned');
create unique index if not exists token_ledger_order_once on public.token_ledger (ref, note)
  where kind = 'order_payment';

-- ── gifts ───────────────────────────────────────────────────────────
create table if not exists public.token_gifts (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique default upper(substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 4) || '-' ||
                                                  substr(md5(gen_random_uuid()::text), 1, 4) || '-' ||
                                                  substr(md5(gen_random_uuid()::text), 1, 4) || '-' ||
                                                  substr(md5(gen_random_uuid()::text), 1, 4)),
  sender_id       uuid references auth.users(id) on delete set null,
  sender_name     text check (char_length(sender_name) <= 100),
  recipient_name  text check (char_length(recipient_name) <= 100),
  recipient_email text not null check (recipient_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(recipient_email) <= 320),
  cents           integer not null check (cents between 10 and 300000),
  message         text check (char_length(message) <= 500),
  design          jsonb check (design is null or pg_column_size(design) < 4000),
  theme           text not null default 'cement' check (theme in ('cement','black','paper','blueprint')),
  funded_by       text not null check (funded_by in ('card','balance','studio')),
  status          text not null default 'pending_payment' check (status in ('pending_payment','sent','claimed','cancelled')),
  claimed_by      uuid references auth.users(id) on delete set null,
  claimed_at      timestamptz,
  sent_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists token_gifts_sender_idx on public.token_gifts (sender_id, created_at desc);
create index if not exists token_gifts_recipient_idx on public.token_gifts (lower(recipient_email));

-- ── card purchases (one per Stripe payment) ─────────────────────────
create table if not exists public.token_orders (
  id                    uuid primary key default gen_random_uuid(),
  buyer_id              uuid not null references auth.users(id) on delete cascade,
  cents                 integer not null check (cents between 500 and 200000),   -- what the card paid
  bonus_cents           integer not null default 0 check (bonus_cents between 0 and 60000),  -- extra credit on big packs
  gift_id               uuid references public.token_gifts(id) on delete set null,
  status                text not null default 'pending' check (status in ('pending','paid','failed')),
  stripe_payment_intent text,
  paid_at               timestamptz,
  created_at            timestamptz not null default now()
);
create index if not exists token_orders_buyer_idx on public.token_orders (buyer_id, created_at desc);
-- 1 token = 10 cents. Values are stored in cents; tokens = cents / 10.
-- Re-running on a database made by an older copy of this file:
alter table public.token_orders add column if not exists bonus_cents integer not null default 0;
do $$ begin
  alter table public.token_orders add constraint token_orders_bonus_chk check (bonus_cents between 0 and 60000);
exception when duplicate_object then null; end $$;
alter table public.token_gifts drop constraint if exists token_gifts_cents_check;
alter table public.token_gifts add constraint token_gifts_cents_check check (cents between 10 and 300000);

-- ── who can see what (nobody writes these tables directly) ──────────
alter table public.token_ledger enable row level security;
alter table public.token_gifts  enable row level security;
alter table public.token_orders enable row level security;
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename = any (array['token_ledger','token_gifts','token_orders'])
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;
create policy "ledger: own or admin" on public.token_ledger for select to authenticated
  using (user_id = auth.uid() or public.plus_is_admin());
create policy "gifts: sender, recipient or admin" on public.token_gifts for select to authenticated
  using (sender_id = auth.uid() or claimed_by = auth.uid()
         or (status <> 'pending_payment' and lower(recipient_email) = public.plus_me())
         or public.plus_is_admin());
create policy "orders: own or admin" on public.token_orders for select to authenticated
  using (buyer_id = auth.uid() or public.plus_is_admin());
revoke all on public.token_ledger, public.token_gifts, public.token_orders from anon, authenticated;
grant select on public.token_ledger, public.token_gifts, public.token_orders to authenticated;


-- ════════════════════════════════════════════════════════════════════
--  Functions
-- ════════════════════════════════════════════════════════════════════

-- one balance change at a time per person
create or replace function public.plus_token_lock(p_user uuid)
returns void language sql as $$ select pg_advisory_xact_lock(hashtextextended('plus_tokens:' || p_user::text, 0)) $$;

create or replace function public.plus_token_cents(p_user uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(cents), 0) from public.token_ledger where user_id = p_user
$$;

-- Your balance, in cents
create or replace function public.plus_token_balance()
returns bigint language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then 0 else public.plus_token_cents(auth.uid()) end
$$;

-- Send a gift from your balance
create or replace function public.plus_send_gift(
  p_email text, p_name text, p_tokens integer, p_message text, p_design jsonb, p_theme text, p_sender_name text)
returns json language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g public.token_gifts;
begin
  if uid is null then raise exception 'Please sign in to send tokens.'; end if;
  if p_tokens is null or p_tokens < 10 or p_tokens > 30000 then raise exception 'Send between 10 and 30,000 tokens.'; end if;
  if coalesce(trim(p_email), '') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email for who it''s for.'; end if;
  if lower(trim(p_email)) = public.plus_me() then raise exception 'That''s your own email: pick someone else to gift.'; end if;
  perform public.plus_token_lock(uid);
  if public.plus_token_cents(uid) < p_tokens * 10 then raise exception 'Not enough tokens. Top up or pay by card.'; end if;
  insert into public.token_gifts (sender_id, sender_name, recipient_name, recipient_email, cents, message, design, theme, funded_by, status, sent_at)
  values (uid, left(nullif(trim(p_sender_name), ''), 100), left(nullif(trim(p_name), ''), 100), lower(trim(p_email)), p_tokens * 10,
          left(nullif(trim(p_message), ''), 500), p_design, coalesce(nullif(p_theme, ''), 'cement'), 'balance', 'sent', now())
  returning * into g;
  insert into public.token_ledger (user_id, cents, kind, ref, note)
  values (uid, -g.cents, 'gift_sent', g.id, 'Gift to ' || coalesce(g.recipient_name, g.recipient_email));
  return json_build_object('id', g.id, 'code', g.code);
end $$;

-- What a gift link shows before it's claimed (works signed out, by code only)
create or replace function public.plus_gift_preview(p_code text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('tokens', round(cents / 10.0, 1), 'sender_name', coalesce(sender_name, 'Someone at P.L.U.S.'),
                           'recipient_name', recipient_name, 'message', message, 'design', design, 'theme', theme,
                           'status', status)
  from public.token_gifts
  where code = upper(trim(p_code)) and status <> 'pending_payment'
$$;

-- Claim a gift into your balance
create or replace function public.plus_claim_gift(p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g public.token_gifts;
begin
  if uid is null then raise exception 'Please sign in to claim your tokens.'; end if;
  select * into g from public.token_gifts where code = upper(trim(p_code)) for update;
  if not found or g.status = 'pending_payment' then raise exception 'That gift code wasn''t found. Check it and try again.'; end if;
  if g.status = 'claimed' then
    if g.claimed_by = uid then raise exception 'You already claimed this gift.'; end if;
    raise exception 'This gift has already been claimed.';
  end if;
  if g.status = 'cancelled' then raise exception 'This gift was cancelled by the sender.'; end if;
  if g.sender_id = uid then raise exception 'You can''t claim your own gift. Cancel it from your history to get the tokens back.'; end if;
  perform public.plus_token_lock(uid);
  update public.token_gifts set status = 'claimed', claimed_by = uid, claimed_at = now() where id = g.id;
  insert into public.token_ledger (user_id, cents, kind, ref, note)
  values (uid, g.cents, 'gift_received', g.id, 'Gift from ' || coalesce(g.sender_name, 'P.L.U.S.'));
  return json_build_object('tokens', round(g.cents / 10.0, 1), 'balance', round(public.plus_token_cents(uid) / 10.0, 1));
end $$;

-- Take back a gift nobody has claimed yet (tokens return to the sender)
create or replace function public.plus_cancel_gift(p_id uuid)
returns json language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); g public.token_gifts;
begin
  select * into g from public.token_gifts where id = p_id for update;
  if not found or g.sender_id is distinct from uid then raise exception 'Gift not found.'; end if;
  if g.status <> 'sent' then raise exception 'Only unclaimed gifts can be cancelled.'; end if;
  perform public.plus_token_lock(uid);
  update public.token_gifts set status = 'cancelled' where id = g.id;
  insert into public.token_ledger (user_id, cents, kind, ref, note)
  values (uid, g.cents, 'gift_returned', g.id, 'Cancelled gift to ' || coalesce(g.recipient_name, g.recipient_email));
  return json_build_object('balance', round(public.plus_token_cents(uid) / 10.0, 1));
end $$;

-- Pay an order's deposit or balance with tokens
create or replace function public.plus_pay_with_tokens(p_contract uuid, p_kind text)
returns json language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c public.contracts; owed integer; now_ts timestamptz := now();
begin
  if uid is null then raise exception 'Please sign in.'; end if;
  if p_kind not in ('deposit','balance') then raise exception 'Unknown payment.'; end if;
  select * into c from public.contracts where id = p_contract for update;
  if not found or c.client_id is distinct from uid then raise exception 'Order not found.'; end if;
  if upper(coalesce(c.currency, 'USD')) <> 'USD' then raise exception 'Tokens can only pay USD orders.'; end if;
  if (p_kind = 'deposit' and c.status <> 'pending_deposit') or (p_kind = 'balance' and c.status <> 'deposit_paid') then
    raise exception 'This payment isn''t due.';
  end if;
  owed := round((case when p_kind = 'deposit' then c.deposit_amount else c.balance_amount end) * 100);
  if owed <= 0 then raise exception 'Nothing to pay.'; end if;
  perform public.plus_token_lock(uid);
  if public.plus_token_cents(uid) < owed then raise exception 'Not enough tokens for this payment.'; end if;
  insert into public.token_ledger (user_id, cents, kind, ref, note)
  values (uid, -owed, 'order_payment', c.id, p_kind);
  perform set_config('plus.trusted', 'on', true);   -- lets the order guards accept this change
  if p_kind = 'deposit' then
    update public.contracts set status = 'deposit_paid', deposit_paid_at = now_ts, amount_paid = coalesce(amount_paid, 0) + owed / 100.0 where id = c.id;
    if c.job_id is not null then update public.jobs set status = 'in_production', deposit_paid_at = now_ts, updated_at = now_ts where id = c.job_id; end if;
  else
    update public.contracts set status = 'balance_paid', balance_paid_at = now_ts, amount_paid = coalesce(amount_paid, 0) + owed / 100.0 where id = c.id;
    if c.job_id is not null then update public.jobs set status = 'complete', updated_at = now_ts where id = c.job_id; end if;
  end if;
  perform set_config('plus.trusted', 'off', true);
  return json_build_object('paid', round(owed / 10.0, 1), 'balance', round(public.plus_token_cents(uid) / 10.0, 1));
end $$;

-- Admin: give tokens (promos, make-goods), or take them back with a negative amount
create or replace function public.plus_grant_tokens(p_email text, p_tokens numeric, p_note text)
returns json language plpgsql security definer set search_path = public as $$
declare target uuid; c integer := round(p_tokens * 10);
begin
  if not public.plus_is_admin() then raise exception 'Admins only.'; end if;
  if c = 0 or abs(c) > 1000000 then raise exception 'Enter an amount between -100,000 and 100,000 tokens.'; end if;
  select id into target from auth.users where lower(email) = lower(trim(p_email));
  if target is null then raise exception 'No account with that email yet: they need to sign up first.'; end if;
  perform public.plus_token_lock(target);
  if c < 0 and public.plus_token_cents(target) + c < 0 then raise exception 'That would take their balance below zero.'; end if;
  insert into public.token_ledger (user_id, cents, kind, note)
  values (target, c, case when c > 0 then 'grant' else 'adjustment' end, left(coalesce(nullif(trim(p_note), ''), 'From the P.L.U.S. team'), 300));
  return json_build_object('balance', round(public.plus_token_cents(target) / 10.0, 1));
end $$;

-- Stripe webhook only: a card purchase went through
create or replace function public.plus_token_order_paid(p_order uuid, p_amount integer, p_currency text, p_intent text)
returns text language plpgsql security definer set search_path = public as $$
declare o public.token_orders;
begin
  select * into o from public.token_orders where id = p_order for update;
  if not found then return 'order not found'; end if;
  if o.status = 'paid' then return 'already paid'; end if;
  if lower(p_currency) <> 'usd' or p_amount < o.cents then return 'amount mismatch'; end if;
  update public.token_orders set status = 'paid', paid_at = now(), stripe_payment_intent = coalesce(p_intent, stripe_payment_intent) where id = o.id;
  if o.gift_id is not null then
    update public.token_gifts set status = 'sent', sent_at = now() where id = o.gift_id and status = 'pending_payment';
  else
    insert into public.token_ledger (user_id, cents, kind, ref, note)
    values (o.buyer_id, o.cents + o.bonus_cents, 'purchase', o.id,
            'Bought by card' || case when o.bonus_cents > 0 then ' (incl. ' || (o.bonus_cents / 10) || ' bonus tokens)' else '' end)
    on conflict do nothing;
  end if;
  return 'ok';
end $$;

-- Who may call what
revoke all on function public.plus_token_lock(uuid), public.plus_token_cents(uuid), public.plus_token_order_paid(uuid, integer, text, text) from public, anon, authenticated;
grant execute on function public.plus_token_order_paid(uuid, integer, text, text) to service_role;
revoke all on function public.plus_token_balance(), public.plus_send_gift(text, text, integer, text, jsonb, text, text),
  public.plus_claim_gift(text), public.plus_cancel_gift(uuid), public.plus_pay_with_tokens(uuid, text),
  public.plus_grant_tokens(text, numeric, text), public.plus_gift_preview(text) from public, anon;
grant execute on function public.plus_token_balance(), public.plus_send_gift(text, text, integer, text, jsonb, text, text),
  public.plus_claim_gift(text), public.plus_cancel_gift(uuid), public.plus_pay_with_tokens(uuid, text),
  public.plus_grant_tokens(text, numeric, text), public.plus_gift_preview(text) to authenticated;
grant execute on function public.plus_gift_preview(text) to anon;


-- ── order guards: also accept changes made by plus_pay_with_tokens ──
-- (same rules as payments.sql, plus the trusted switch above)
create or replace function public.plus_contract_guard()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if auth.uid() is null or current_setting('plus.trusted', true) = 'on' then return new; end if;

  new.client_id := old.client_id;  new.job_id := old.job_id;  new.bid_id := old.bid_id;
  new.qty := old.qty;  new.price_per_unit := old.price_per_unit;
  new.total_amount := old.total_amount;  new.deposit_amount := old.deposit_amount;
  new.balance_amount := old.balance_amount;  new.currency := old.currency;
  new.stripe_payment_intent := old.stripe_payment_intent;
  new.deposit_paid_at := old.deposit_paid_at;  new.balance_paid_at := old.balance_paid_at;
  new.amount_paid := old.amount_paid;
  if new.status is distinct from old.status
     and not (new.status = 'cancelled' and old.status = 'pending_deposit') then
    new.status := old.status;
  end if;
  return new;
end $$;

create or replace function public.plus_job_payment_guard()
returns trigger language plpgsql as $$
begin
  if auth.uid() is null or current_setting('plus.trusted', true) = 'on' then return new; end if;
  new.deposit_paid_at := old.deposit_paid_at;
  if new.status in ('in_production', 'complete') and new.status is distinct from old.status then
    new.status := old.status;
  end if;
  return new;
end $$;

notify pgrst, 'reload schema';
