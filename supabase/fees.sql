-- ════════════════════════════════════════════════════════════════════
--  P.L.U.S. — service fee + paying studio quotes
--  Run AFTER payments.sql, requests.sql, tokens.sql and studio-po.sql.
--  Safe to run more than once.
--
--  • A service fee is added to every production payment (marketplace
--    order deposits/balances and studio quote deposits/balances), by card
--    or with tokens. Buying tokens has no fee: the fee applies when they
--    are spent on production.
--  • To change the fee, edit the number in plus_fee_pct() below and run
--    this file again. Checkout, card payments and token payments all read it.
--  • Every fee collected is written to platform_fees (admins can read it).
--  • Studio quotes (Get It Made) can now be paid on the site: 50% deposit
--    when approved, 50% balance before shipping. Amounts always come from
--    the quote the admin set, never from the browser.
-- ════════════════════════════════════════════════════════════════════

-- ── the fee ─────────────────────────────────────────────────────────
create or replace function public.plus_fee_pct()
returns numeric language sql immutable as $$ select 5::numeric $$;   -- ← percent

-- fee in cents, in whole 10¢ steps so it is always a whole number of tokens
create or replace function public.plus_fee_cents(p_cents integer)
returns integer language sql immutable as $$
  select (round(greatest(p_cents, 0) * public.plus_fee_pct() / 100.0 / 10) * 10)::integer
$$;

grant execute on function public.plus_fee_pct(), public.plus_fee_cents(integer) to anon, authenticated;

-- ── record of fees collected ────────────────────────────────────────
create table if not exists public.platform_fees (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  source      text not null check (source in ('contract', 'request', 'design')),
  ref         uuid not null,
  part        text not null check (part in ('deposit', 'balance', 'sale')),
  method      text not null check (method in ('card', 'tokens')),
  payer_id    uuid,
  base_cents  integer not null check (base_cents >= 0),
  fee_cents   integer not null check (fee_cents >= 0),
  stripe_payment_intent text,
  unique (source, ref, part)
);
alter table public.platform_fees enable row level security;
drop policy if exists "fees: admins read" on public.platform_fees;
create policy "fees: admins read" on public.platform_fees for select to authenticated using (public.plus_is_admin());
revoke all on public.platform_fees from anon, authenticated;
grant select on public.platform_fees to authenticated;

alter table public.contracts add column if not exists fees_paid numeric not null default 0;

-- ── studio quotes: payment fields (only the server and admins write these) ──
alter table public.production_requests add column if not exists currency        text not null default 'USD';
alter table public.production_requests add column if not exists deposit_amount  numeric;
alter table public.production_requests add column if not exists balance_amount  numeric;
alter table public.production_requests add column if not exists amount_paid     numeric not null default 0;
alter table public.production_requests add column if not exists fees_paid       numeric not null default 0;
alter table public.production_requests add column if not exists deposit_paid_at timestamptz;
alter table public.production_requests add column if not exists balance_paid_at timestamptz;
alter table public.production_requests add column if not exists stripe_payment_intent text;
-- (clients have no update grant on production_requests, and the update grant
--  for admins in requests.sql doesn't include these columns)

-- what is owed right now on a studio quote, in cents (0 = nothing due)
create or replace function public.plus_request_due(r public.production_requests, p_kind text)
returns integer language sql stable as $$
  select case
    when coalesce(r.quote_total, 0) <= 0 then 0
    when p_kind = 'deposit' and r.deposit_paid_at is null
         and r.status in ('quoted', 'approved') then round(r.quote_total * 0.5 * 100)::integer
    when p_kind = 'balance' and r.deposit_paid_at is not null and r.balance_paid_at is null
         then greatest(round(r.quote_total * 100)::integer - round(coalesce(r.deposit_amount, 0) * 100)::integer, 0)
    else 0 end
$$;

-- same, by id (used by the create-payment function, service role only)
create or replace function public.plus_request_due_id(p_request uuid, p_kind text)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce((select public.plus_request_due(r, p_kind) from public.production_requests r where r.id = p_request), 0)
$$;
revoke all on function public.plus_request_due_id(uuid, text) from public, anon, authenticated;

-- mark a studio quote payment as paid (shared by card and token payments)
create or replace function public.plus_request_mark_paid(p_id uuid, p_kind text, p_base integer, p_fee integer,
                                                       p_method text, p_payer uuid, p_intent text)
returns void language plpgsql security definer set search_path = public as $$
declare now_ts timestamptz := now();
begin
  if p_kind = 'deposit' then
    update public.production_requests set
      deposit_paid_at = now_ts, deposit_amount = p_base / 100.0,
      amount_paid = coalesce(amount_paid, 0) + p_base / 100.0, fees_paid = coalesce(fees_paid, 0) + p_fee / 100.0,
      status = case when status in ('quoted', 'approved') then 'in_production' else status end
    where id = p_id;
  else
    update public.production_requests set
      balance_paid_at = now_ts, balance_amount = p_base / 100.0,
      amount_paid = coalesce(amount_paid, 0) + p_base / 100.0, fees_paid = coalesce(fees_paid, 0) + p_fee / 100.0
    where id = p_id;
  end if;
  insert into public.platform_fees (source, ref, part, method, payer_id, base_cents, fee_cents, stripe_payment_intent)
  values ('request', p_id, p_kind, p_method, p_payer, p_base, p_fee, p_intent)
  on conflict (source, ref, part) do nothing;
end $$;
revoke all on function public.plus_request_mark_paid(uuid, text, integer, integer, text, uuid, text) from public, anon, authenticated;

-- ── card payments: called by the stripe-webhook (service role only) ──
create or replace function public.plus_request_paid(p_request uuid, p_kind text, p_amount integer, p_currency text, p_intent text)
returns text language plpgsql security definer set search_path = public as $$
declare r public.production_requests; base integer; fee integer;
begin
  select * into r from public.production_requests where id = p_request for update;
  if not found then return 'not found'; end if;
  base := public.plus_request_due(r, p_kind);
  if base <= 0 then return 'already paid'; end if;
  fee := public.plus_fee_cents(base);
  if p_amount < base + fee or lower(p_currency) <> lower(coalesce(r.currency, 'USD')) then return 'amount mismatch'; end if;
  perform public.plus_request_mark_paid(r.id, p_kind, base, fee, 'card', r.user_id, p_intent);
  return 'ok';
end $$;

create or replace function public.plus_contract_paid(p_contract uuid, p_kind text, p_amount integer, p_currency text, p_intent text)
returns text language plpgsql security definer set search_path = public as $$
declare c public.contracts; base integer; fee integer; now_ts timestamptz := now();
begin
  select * into c from public.contracts where id = p_contract for update;
  if not found then return 'not found'; end if;
  if (p_kind = 'deposit' and c.status <> 'pending_deposit') or (p_kind = 'balance' and c.status <> 'deposit_paid') then return 'already paid'; end if;
  base := round((case when p_kind = 'deposit' then c.deposit_amount else c.balance_amount end) * 100);
  fee := public.plus_fee_cents(base);
  if p_amount < base + fee or lower(p_currency) <> lower(coalesce(c.currency, 'USD')) then return 'amount mismatch'; end if;
  perform set_config('plus.trusted', 'on', true);
  if p_kind = 'deposit' then
    update public.contracts set status = 'deposit_paid', deposit_paid_at = now_ts,
      amount_paid = coalesce(amount_paid, 0) + base / 100.0, fees_paid = coalesce(fees_paid, 0) + fee / 100.0 where id = c.id;
    if c.job_id is not null then update public.jobs set status = 'in_production', deposit_paid_at = now_ts, updated_at = now_ts where id = c.job_id; end if;
  else
    update public.contracts set status = 'balance_paid', balance_paid_at = now_ts,
      amount_paid = coalesce(amount_paid, 0) + base / 100.0, fees_paid = coalesce(fees_paid, 0) + fee / 100.0 where id = c.id;
    if c.job_id is not null then update public.jobs set status = 'complete', updated_at = now_ts where id = c.job_id; end if;
  end if;
  perform set_config('plus.trusted', 'off', true);
  insert into public.platform_fees (source, ref, part, method, payer_id, base_cents, fee_cents, stripe_payment_intent)
  values ('contract', c.id, p_kind, 'card', c.client_id, base, fee, p_intent)
  on conflict (source, ref, part) do nothing;
  return 'ok';
end $$;
revoke all on function public.plus_request_paid(uuid, text, integer, text, text), public.plus_contract_paid(uuid, text, integer, text, text)
  from public, anon, authenticated;

-- ── token payments (now include the fee) ────────────────────────────
create or replace function public.plus_pay_with_tokens(p_contract uuid, p_kind text)
returns json language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c public.contracts; owed integer; fee integer; now_ts timestamptz := now();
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
  fee := public.plus_fee_cents(owed);
  perform public.plus_token_lock(uid);
  if public.plus_token_cents(uid) < owed + fee then raise exception 'Not enough tokens for this payment.'; end if;
  insert into public.token_ledger (user_id, cents, kind, ref, note)
  values (uid, -(owed + fee), 'order_payment', c.id, p_kind || case when fee > 0 then ' (incl. ' || round(fee / 10.0) || ' token service fee)' else '' end);
  perform set_config('plus.trusted', 'on', true);
  if p_kind = 'deposit' then
    update public.contracts set status = 'deposit_paid', deposit_paid_at = now_ts,
      amount_paid = coalesce(amount_paid, 0) + owed / 100.0, fees_paid = coalesce(fees_paid, 0) + fee / 100.0 where id = c.id;
    if c.job_id is not null then update public.jobs set status = 'in_production', deposit_paid_at = now_ts, updated_at = now_ts where id = c.job_id; end if;
  else
    update public.contracts set status = 'balance_paid', balance_paid_at = now_ts,
      amount_paid = coalesce(amount_paid, 0) + owed / 100.0, fees_paid = coalesce(fees_paid, 0) + fee / 100.0 where id = c.id;
    if c.job_id is not null then update public.jobs set status = 'complete', updated_at = now_ts where id = c.job_id; end if;
  end if;
  perform set_config('plus.trusted', 'off', true);
  insert into public.platform_fees (source, ref, part, method, payer_id, base_cents, fee_cents)
  values ('contract', c.id, p_kind, 'tokens', uid, owed, fee) on conflict (source, ref, part) do nothing;
  return json_build_object('paid', round((owed + fee) / 10.0, 1), 'fee', round(fee / 10.0, 1), 'balance', round(public.plus_token_cents(uid) / 10.0, 1));
end $$;

create or replace function public.plus_pay_request_with_tokens(p_request uuid, p_kind text)
returns json language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r public.production_requests; owed integer; fee integer;
begin
  if uid is null then raise exception 'Please sign in.'; end if;
  if p_kind not in ('deposit','balance') then raise exception 'Unknown payment.'; end if;
  select * into r from public.production_requests where id = p_request for update;
  if not found or r.user_id is distinct from uid then raise exception 'Request not found.'; end if;
  if upper(coalesce(r.currency, 'USD')) <> 'USD' then raise exception 'Tokens can only pay USD quotes.'; end if;
  owed := public.plus_request_due(r, p_kind);
  if owed <= 0 then raise exception 'This payment isn''t due.'; end if;
  fee := public.plus_fee_cents(owed);
  perform public.plus_token_lock(uid);
  if public.plus_token_cents(uid) < owed + fee then raise exception 'Not enough tokens for this payment.'; end if;
  insert into public.token_ledger (user_id, cents, kind, ref, note)
  values (uid, -(owed + fee), 'order_payment', r.id, 'studio quote ' || p_kind || case when fee > 0 then ' (incl. ' || round(fee / 10.0) || ' token service fee)' else '' end);
  perform public.plus_request_mark_paid(r.id, p_kind, owed, fee, 'tokens', uid, null);
  return json_build_object('paid', round((owed + fee) / 10.0, 1), 'fee', round(fee / 10.0, 1), 'balance', round(public.plus_token_cents(uid) / 10.0, 1));
end $$;

revoke all on function public.plus_pay_with_tokens(uuid, text), public.plus_pay_request_with_tokens(uuid, text) from public, anon;
grant execute on function public.plus_pay_with_tokens(uuid, text), public.plus_pay_request_with_tokens(uuid, text) to authenticated;

notify pgrst, 'reload schema';
