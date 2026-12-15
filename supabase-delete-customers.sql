begin;

create schema if not exists velora_customer_admin;
grant usage on schema velora_customer_admin to authenticated;

create or replace function velora_customer_admin.delete_customer(target_id uuid, target_email text, confirmation text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    caller_id uuid := auth.uid();
begin
    if (auth.jwt() -> 'app_metadata' -> 'velora_admin') is distinct from 'true'::jsonb then
        raise insufficient_privilege;
    end if;

    perform 1
    from auth.users as caller join auth.sessions as session on session.user_id = caller.id
    where caller.id = caller_id
        and caller.deleted_at is null
        and caller.raw_app_meta_data -> 'velora_admin' = 'true'::jsonb
        and session.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
        and (session.not_after is null or session.not_after > now())
    for share of caller, session;
    if not found or target_id = caller_id then
        raise insufficient_privilege;
    end if;

    if confirmation is distinct from 'DELETE' or target_id is null or nullif(target_email, '') is null then
        raise invalid_parameter_value using message = 'Customer and exact DELETE confirmation required';
    end if;

    delete from auth.users as target
    using public.customer_profiles as profile
    where target.id = target_id and profile.user_id = target.id
        and target.email = target_email and profile.email = target_email
        and target.deleted_at is null and not profile.is_admin
        and (target.raw_app_meta_data -> 'velora_admin') is distinct from 'true'::jsonb;

    return found;
end;
$$;

create or replace function public.delete_customer(target_id uuid, target_email text, confirmation text)
returns boolean language sql set search_path = ''
as $$ select velora_customer_admin.delete_customer(target_id, target_email, confirmation); $$;

revoke all on function velora_customer_admin.delete_customer(uuid, text, text), public.delete_customer(uuid, text, text)
    from public, anon, authenticated;
grant execute on function velora_customer_admin.delete_customer(uuid, text, text), public.delete_customer(uuid, text, text)
    to authenticated;
notify pgrst, 'reload schema';

commit;
