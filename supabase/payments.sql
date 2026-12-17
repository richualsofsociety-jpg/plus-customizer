-- ════════════════════════════════════════════════════════════════════
--  P.L.U.S. — payments (run AFTER schema.sql and site-schema.sql)
--
--  Money rules live in the database, not in the browser:
--    • a contract's price always comes from the producer's bid and the
--      job's quantity, whatever the browser sends;
--    • only the Stripe webhook (running with the service role) can mark a
--      deposit or balance as paid.
--  Safe to run more than once.
-- ════════════════════════════════════════════════════════════════════

alter table public.contracts add column if not exists stripe_payment_intent text;
alter table public.contracts add column if not exists deposit_paid_at      timestamptz;
alter table public.contracts add column if not exists balance_paid_at      timestamptz;
alter table public.contracts add column if not exists amount_paid          numeric not null default 0;
alter table public.contracts add column if not exists updated_at           timestamptz not null default now();
create index if not exists contracts_client_idx on public.contracts (client_id);
create unique index if not exists contracts_bid_once on public.contracts (bid_id) where bid_id is not null;

-- Contract statuses:
--   pending_deposit → deposit_paid (in production) → balance_paid (complete)
--   cancelled can be set by the client before the deposit is paid.

-- ── new contracts: price comes from the bid ─────────────────────────
create or replace function public.plus_contract_prices()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.bids; j public.jobs;
begin
  if auth.uid() is null then return new; end if;  -- service role / SQL editor

  select * into b from public.bids where id = new.bid_id;
  if not found then raise exception 'Choose a bid to accept.'; end if;
  select * into j from public.jobs where id = b.job_id;
  if not found then raise exception 'That job no longer exists.'; end if;
  if not (j.creator_id = auth.uid() or lower(j.customer_email) = public.plus_me() or public.plus_is_admin()) then
    raise exception 'Only the person who posted this job can accept its bids.';
  end if;
  if coalesce(b.price_per_unit, 0) <= 0 or coalesce(j.qty, 0) <= 0 then
    raise exception 'This bid has no price or the job has no quantity.';
  end if;

  new.client_id       := auth.uid();
  new.client_email    := coalesce(auth.jwt() ->> 'email', new.client_email);
  new.job_id          := j.id;
  new.producer_name   := b.producer_name;
  new.producer_email  := b.producer_contact;
  new.garment         := coalesce(j.garment, new.garment);
  new.method          := coalesce(j.method, new.method);
  new.qty             := j.qty;
  new.price_per_unit  := b.price_per_unit;
  new.total_amount    := round(b.price_per_unit * j.qty, 2);
  new.deposit_amount  := round(new.total_amount * 0.5, 2);
  new.balance_amount  := new.total_amount - new.deposit_amount;
  new.currency        := coalesce(j.currency, 'USD');
  new.status          := 'pending_deposit';
  new.stripe_payment_intent := null;
  new.deposit_paid_at := null;
  new.balance_paid_at := null;
  new.amount_paid     := 0;
  return new;
end $$;
drop trigger if exists plus_contract_prices on public.contracts;
create trigger plus_contract_prices before insert on public.contracts
  for each row execute function public.plus_contract_prices();

-- ── contract updates: people can't change money or mark things paid ──
create or replace function public.plus_contract_guard()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  -- the webhook (service role), or paying with tokens (tokens.sql)
  if auth.uid() is null or current_setting('plus.trusted', true) = 'on' then return new; end if;

  new.client_id := old.client_id;  new.job_id := old.job_id;  new.bid_id := old.bid_id;
  new.qty := old.qty;  new.price_per_unit := old.price_per_unit;
  new.total_amount := old.total_amount;  new.deposit_amount := old.deposit_amount;
  new.balance_amount := old.balance_amount;  new.currency := old.currency;
  new.stripe_payment_intent := old.stripe_payment_intent;
  new.deposit_paid_at := old.deposit_paid_at;  new.balance_paid_at := old.balance_paid_at;
  new.amount_paid := old.amount_paid;
  -- the only status change a person may make: cancel before paying
  if new.status is distinct from old.status
     and not (new.status = 'cancelled' and old.status = 'pending_deposit') then
    new.status := old.status;
  end if;
  return new;
end $$;
drop trigger if exists plus_contract_guard on public.contracts;
create trigger plus_contract_guard before update on public.contracts
  for each row execute function public.plus_contract_guard();

-- ── jobs: "paid" and "in production" only come from the webhook ─────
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
drop trigger if exists plus_job_payment_guard on public.jobs;
create trigger plus_job_payment_guard before update on public.jobs
  for each row execute function public.plus_job_payment_guard();

-- Contracts can't be deleted from the browser (keeps a payment record).
drop policy if exists contracts_delete on public.contracts;

notify pgrst, 'reload schema';
