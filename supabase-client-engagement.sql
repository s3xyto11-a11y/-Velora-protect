begin;

alter table public.customer_profiles add column if not exists engagement_enabled boolean not null default false;
grant select (engagement_enabled) on public.customer_profiles to authenticated;

create schema if not exists velora_engagement;
grant usage on schema velora_engagement to authenticated;

create table if not exists velora_engagement.section_time (
    month_start date not null,
    user_id uuid not null references public.customer_profiles (user_id) on delete cascade,
    section text not null check (section in ('home', 'surfaces', 'process', 'films', 'useful', 'gallery', 'about', 'faq', 'reviews', 'contact')),
    seconds bigint not null check (seconds > 0),
    primary key (month_start, user_id, section)
);

create index if not exists section_time_user_idx on velora_engagement.section_time (user_id);
alter table velora_engagement.section_time enable row level security;
revoke all on velora_engagement.section_time from public, anon, authenticated;

create or replace function velora_engagement.set_client_engagement(enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    client_id uuid := auth.uid();
begin
    if enabled is null then
        raise invalid_parameter_value;
    end if;
    update public.customer_profiles set engagement_enabled = enabled
    where user_id = client_id and not is_admin;
    if not found then
        raise insufficient_privilege;
    end if;
    if not enabled then
        delete from velora_engagement.section_time where user_id = client_id;
    end if;
    return enabled;
end;
$$;

create or replace function velora_engagement.record_client_engagement(section_id text, active_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    client_id uuid := auth.uid();
    month_begin date := date_trunc('month', now() at time zone 'Europe/Sofia')::date;
    enabled boolean;
begin
    if active_seconds is null or active_seconds not between 1 and 20 or section_id is null or
        section_id not in ('home', 'surfaces', 'process', 'films', 'useful', 'gallery', 'about', 'faq', 'reviews', 'contact') then
        raise invalid_parameter_value;
    end if;

    select engagement_enabled into enabled from public.customer_profiles
    where user_id = client_id and not is_admin for update;
    if enabled is distinct from true then
        return false;
    end if;

    insert into velora_engagement.section_time (month_start, user_id, section, seconds)
    values (month_begin, client_id, section_id, active_seconds)
    on conflict (month_start, user_id, section) do update
    set seconds = section_time.seconds + excluded.seconds;

    delete from velora_engagement.section_time where month_start < month_begin;
    return true;
end;
$$;

create or replace function velora_engagement.client_engagement_report()
returns table (client_name text, client_email text, section text, section_seconds bigint, total_seconds bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    month_begin date := date_trunc('month', now() at time zone 'Europe/Sofia')::date;
begin
    if (auth.jwt() -> 'app_metadata' -> 'velora_admin') is distinct from 'true'::jsonb then
        raise insufficient_privilege;
    end if;
    return query
    with ranked as (
        select t.user_id, t.section, t.seconds,
            sum(t.seconds) over (partition by t.user_id)::bigint as total,
            row_number() over (partition by t.user_id order by t.seconds desc, t.section) as rank
        from velora_engagement.section_time as t
        where t.month_start = month_begin
    )
    select p.full_name, p.email, r.section, r.seconds, r.total
    from ranked as r join public.customer_profiles as p on p.user_id = r.user_id
    where r.rank = 1 and p.engagement_enabled and not p.is_admin
    order by r.total desc, p.email
    limit 30;
end;
$$;

create or replace function public.set_client_engagement(enabled boolean)
returns boolean language sql set search_path = ''
as $$ select velora_engagement.set_client_engagement(enabled); $$;

create or replace function public.record_client_engagement(section_id text, active_seconds integer)
returns boolean language sql set search_path = ''
as $$ select velora_engagement.record_client_engagement(section_id, active_seconds); $$;

create or replace function public.client_engagement_report()
returns table (client_name text, client_email text, section text, section_seconds bigint, total_seconds bigint)
language sql stable set search_path = ''
as $$ select * from velora_engagement.client_engagement_report(); $$;

revoke all on function velora_engagement.set_client_engagement(boolean), public.set_client_engagement(boolean),
    velora_engagement.record_client_engagement(text, integer), public.record_client_engagement(text, integer),
    velora_engagement.client_engagement_report(), public.client_engagement_report() from public, anon, authenticated;
grant execute on function velora_engagement.set_client_engagement(boolean), public.set_client_engagement(boolean),
    velora_engagement.record_client_engagement(text, integer), public.record_client_engagement(text, integer),
    velora_engagement.client_engagement_report(), public.client_engagement_report() to authenticated;
notify pgrst, 'reload schema';

commit;
