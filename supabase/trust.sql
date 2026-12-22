-- P.L.U.S. trust: "Verified by the P.L.U.S. Institute Board" for producers.
-- Run after site-schema.sql (and payments.sql). Safe to run more than once.
--
--  • users.verified_at / verified_by / verified_note: only admins can set them.
--  • Approving a producer application verifies the matching account.
--  • plus_set_verified(user, on, note): admin switch in ADMIN → PRODUCERS.
--  • plus_verified_producers(): the public producer directory (no emails).

alter table public.users add column if not exists verified_at   timestamptz;
alter table public.users add column if not exists verified_by   uuid references auth.users (id) on delete set null;
alter table public.users add column if not exists verified_note text;
alter table public.producer_applications add column if not exists user_id uuid references auth.users (id) on delete set null;

-- Same rules as site-schema.sql, plus: members can never verify themselves.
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
    new.verified_at := null; new.verified_by := null; new.verified_note := null;
  else
    if new.role is distinct from old.role and not (old.role = 'creator' and new.role = 'producer') then
      new.role := old.role;
    end if;
    new.email := old.email;
    new.credits := old.credits;
    new.credit_balance := old.credit_balance;
    new.completed_jobs := old.completed_jobs;
    new.verified_at := old.verified_at;
    new.verified_by := old.verified_by;
    new.verified_note := old.verified_note;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- Admin switch: verify or un-verify a producer account.
create or replace function public.plus_set_verified(p_user uuid, p_on boolean, p_note text default null)
returns json language plpgsql security definer set search_path = public as $$
declare u public.users;
begin
  if not public.plus_is_admin() then raise exception 'Admins only'; end if;
  update public.users
     set verified_at   = case when p_on then coalesce(verified_at, now()) else null end,
         verified_by   = case when p_on then auth.uid() else null end,
         verified_note = case when p_on then left(nullif(trim(coalesce(p_note, '')), ''), 300) else null end,
         role          = case when p_on and role = 'creator' then 'producer' else role end
   where id = p_user
  returning * into u;
  if not found then raise exception 'Account not found'; end if;
  return json_build_object('id', u.id, 'verified', u.verified_at is not null, 'verified_at', u.verified_at);
end $$;
revoke all on function public.plus_set_verified(uuid, boolean, text) from public, anon;
grant execute on function public.plus_set_verified(uuid, boolean, text) to authenticated;

-- Approving an application (ADMIN → APPLICATIONS) verifies the account with that email.
create or replace function public.plus_application_approved()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    update public.users
       set role = case when role = 'admin' then role else 'producer' end,
           verified_at = coalesce(verified_at, now()),
           verified_by = coalesce(auth.uid(), verified_by),
           verified_note = coalesce(verified_note, 'Application approved'),
           studio = coalesce(nullif(studio, ''), new.studio_name),
           location = coalesce(nullif(location, ''), new.location)
     where id = new.user_id or (new.user_id is null and lower(email) = lower(new.email));
  elsif new.status = 'rejected' and old.status = 'approved' then
    update public.users set verified_at = null, verified_by = null, verified_note = null
     where id = new.user_id or (new.user_id is null and lower(email) = lower(new.email));
  end if;
  return new;
end $$;
drop trigger if exists plus_application_approved on public.producer_applications;
create trigger plus_application_approved after update of status on public.producer_applications
  for each row execute function public.plus_application_approved();

-- Signed-in applicants are linked to their account (so a different contact email still works).
create or replace function public.plus_application_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.plus_is_admin() then new.user_id := auth.uid(); end if;
  return new;
end $$;
drop trigger if exists plus_application_owner on public.producer_applications;
create trigger plus_application_owner before insert on public.producer_applications
  for each row execute function public.plus_application_owner();

-- Public directory of verified producers. Only safe fields: no email, no phone.
create or replace function public.plus_verified_producers()
returns table (id uuid, name text, studio text, specialty text, location text, bio text,
               services jsonb, is_accepting boolean, completed_jobs integer, verified_at timestamptz)
language sql stable security definer set search_path = public as $$
  select u.id, u.name, u.studio, u.specialty, u.location, left(u.bio, 600),
         u.services, u.is_accepting, u.completed_jobs, u.verified_at
    from public.users u
   where u.role in ('producer', 'admin') and u.verified_at is not null
   order by u.completed_jobs desc, u.verified_at asc
   limit 500;
$$;
grant execute on function public.plus_verified_producers() to anon, authenticated;

-- Which of these bidders are verified (for the "✓ Verified" label on bids).
create or replace function public.plus_verified_ids(p_ids uuid[])
returns setof uuid language sql stable security definer set search_path = public as $$
  select id from public.users where id = any (p_ids[1:200]) and verified_at is not null;
$$;
grant execute on function public.plus_verified_ids(uuid[]) to anon, authenticated;
