begin;

create schema if not exists velora_private;
revoke all on schema velora_private from public, anon, authenticated;

create table if not exists public.customer_profiles (
    user_id uuid primary key references auth.users (id) on delete cascade,
    full_name text,
    email text not null,
    promo_code text check (char_length(btrim(promo_code)) between 1 and 64),
    registered_at timestamptz not null,
    is_admin boolean not null default false
);

create index if not exists customer_profiles_registration_idx
    on public.customer_profiles (registered_at desc, user_id desc) where not is_admin;

alter table public.customer_profiles enable row level security;
revoke all on public.customer_profiles from public, anon, authenticated;
grant select (user_id, full_name, email, promo_code, registered_at, is_admin)
    on public.customer_profiles to authenticated;
grant update (promo_code) on public.customer_profiles to authenticated;

drop policy if exists "Customers can read their profile" on public.customer_profiles;
create policy "Customers can read their profile" on public.customer_profiles
    for select to authenticated using (not is_admin and user_id = (select auth.uid()));

drop policy if exists "Customers can update their promo code" on public.customer_profiles;
create policy "Customers can update their promo code" on public.customer_profiles
    for update to authenticated
    using (not is_admin and user_id = (select auth.uid()))
    with check (not is_admin and user_id = (select auth.uid()));

drop policy if exists "Velora admins can read customer profiles" on public.customer_profiles;
create policy "Velora admins can read customer profiles" on public.customer_profiles
    for select to authenticated
    using (not is_admin and (select auth.jwt() -> 'app_metadata' -> 'velora_admin') = 'true'::jsonb);

-- GoTrue writes auth.users. Keep the trigger routine outside the API schema.
create or replace function velora_private.sync_customer_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.email_confirmed_at is not null and new.email is not null and not new.is_anonymous then
        insert into public.customer_profiles (user_id, full_name, email, promo_code, registered_at, is_admin)
        values (
            new.id,
            nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')), 100), ''),
            new.email,
            nullif(left(btrim(new.raw_user_meta_data ->> 'promo_code'), 64), ''),
            new.created_at,
            coalesce(new.raw_app_meta_data -> 'velora_admin' = 'true'::jsonb, false)
        )
        on conflict (user_id) do update
        set email = excluded.email, is_admin = excluded.is_admin;
    else
        delete from public.customer_profiles where user_id = new.id;
    end if;
    return new;
end;
$$;

revoke all on function velora_private.sync_customer_profile() from public, anon, authenticated;

drop trigger if exists velora_sync_customer_profile on auth.users;
create trigger velora_sync_customer_profile
    after insert or update of email, email_confirmed_at, is_anonymous, raw_app_meta_data on auth.users
    for each row execute function velora_private.sync_customer_profile();

insert into public.customer_profiles (user_id, full_name, email, promo_code, registered_at, is_admin)
select id,
    nullif(left(btrim(coalesce(raw_user_meta_data ->> 'full_name', raw_user_meta_data ->> 'name')), 100), ''),
    email,
    nullif(left(btrim(raw_user_meta_data ->> 'promo_code'), 64), ''),
    created_at,
    coalesce(raw_app_meta_data -> 'velora_admin' = 'true'::jsonb, false)
from auth.users
where email_confirmed_at is not null and email is not null and not is_anonymous
on conflict (user_id) do nothing;

commit;
