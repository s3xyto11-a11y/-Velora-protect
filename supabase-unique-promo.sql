begin;

lock table public.customer_profiles in share row exclusive mode;

alter table public.customer_profiles add column if not exists promo_code_conflict boolean not null default false;
grant select (promo_code_conflict) on public.customer_profiles to authenticated;

create table if not exists velora_private.promo_code_claims (
    code text constraint promo_code_claims_code_key primary key,
    holders bigint not null check (holders > 0)
);

alter table velora_private.promo_code_claims enable row level security;
revoke all on velora_private.promo_code_claims from public, anon, authenticated;

-- Preserve every existing holder while reserving each distinct code once.
insert into velora_private.promo_code_claims (code, holders)
select lower(btrim(promo_code)), count(*) from public.customer_profiles
where promo_code is not null
group by lower(btrim(promo_code))
on conflict (code) do update set holders = excluded.holders;

create or replace function velora_private.sync_promo_code_claim()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    previous_code text := case when tg_op <> 'INSERT' then lower(btrim(old.promo_code)) end;
    next_code text := case when tg_op <> 'DELETE' then lower(btrim(new.promo_code)) end;
begin
    if next_code is not distinct from previous_code then
        return null;
    end if;

    if next_code is not null then
        insert into velora_private.promo_code_claims (code, holders) values (next_code, 1);
    end if;

    if previous_code is not null then
        update velora_private.promo_code_claims set holders = holders - 1
        where code = previous_code and holders > 1;
        if not found then
            delete from velora_private.promo_code_claims where code = previous_code and holders = 1;
        end if;
    end if;
    return null;
end;
$$;

revoke all on function velora_private.sync_promo_code_claim() from public, anon, authenticated;
drop trigger if exists velora_sync_promo_code_claim on public.customer_profiles;
create trigger velora_sync_promo_code_claim after insert or update of promo_code or delete on public.customer_profiles
    for each row execute function velora_private.sync_promo_code_claim();

create or replace function velora_private.clear_promo_code_conflict()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if new.promo_code_conflict is not distinct from old.promo_code_conflict then
        new.promo_code_conflict := false;
    end if;
    return new;
end;
$$;

revoke all on function velora_private.clear_promo_code_conflict() from public, anon, authenticated;
drop trigger if exists velora_clear_promo_code_conflict on public.customer_profiles;
create trigger velora_clear_promo_code_conflict before update of promo_code on public.customer_profiles
    for each row execute function velora_private.clear_promo_code_conflict();

create or replace function velora_private.sync_customer_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    profile_name text := nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')), 100), '');
    requested_code text := nullif(left(btrim(new.raw_user_meta_data ->> 'promo_code'), 64), '');
    admin_profile boolean := coalesce(new.raw_app_meta_data -> 'velora_admin' = 'true'::jsonb, false);
    violated_constraint text;
begin
    if new.email_confirmed_at is not null and new.email is not null and not new.is_anonymous then
        begin
            insert into public.customer_profiles (user_id, full_name, email, promo_code, registered_at, is_admin)
            values (new.id, profile_name, new.email, requested_code, new.created_at, admin_profile)
            on conflict (user_id) do update set email = excluded.email, is_admin = excluded.is_admin;
        exception when unique_violation then
            get stacked diagnostics violated_constraint = constraint_name;
            if violated_constraint <> 'promo_code_claims_code_key' then
                raise;
            end if;
            -- A code can be claimed between registration and email confirmation.
            insert into public.customer_profiles (user_id, full_name, email, registered_at, is_admin, promo_code_conflict)
            values (new.id, profile_name, new.email, new.created_at, admin_profile, true)
            on conflict (user_id) do update set email = excluded.email, is_admin = excluded.is_admin;
        end;
    else
        delete from public.customer_profiles where user_id = new.id;
    end if;
    return new;
end;
$$;

-- Only expose whether an exact code is taken, never its owner.
create schema if not exists velora_promo;
grant usage on schema velora_promo to anon, authenticated;

create or replace function velora_promo.promo_code_taken(candidate text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select from velora_private.promo_code_claims where code = lower(btrim(candidate))
    );
$$;

create or replace function public.promo_code_taken(candidate text)
returns boolean
language sql
stable
set search_path = ''
as $$ select velora_promo.promo_code_taken(candidate); $$;

revoke all on function velora_promo.promo_code_taken(text), public.promo_code_taken(text) from public, anon, authenticated;
grant execute on function velora_promo.promo_code_taken(text), public.promo_code_taken(text) to anon, authenticated;
notify pgrst, 'reload schema';

commit;
