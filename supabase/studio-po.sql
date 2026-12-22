-- P.L.U.S. · Studio purchase orders (run once after requests.sql; safe to run again)
-- Adds line items and a turnaround to studio quotes so Admin → Requests can make a PO.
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

-- Admins edit them (the existing "admin updates" rule already limits who can update)
grant update (status, quote_total, quote_message, quote_items, quote_turnaround) on public.production_requests to authenticated;

notify pgrst, 'reload schema';
