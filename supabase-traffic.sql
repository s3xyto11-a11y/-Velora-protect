begin;

create schema if not exists velora_analytics;
grant usage on schema velora_analytics to anon, authenticated;

create table if not exists velora_analytics.site_traffic_secret (
    singleton boolean primary key default true check (singleton),
    secret bytea not null default extensions.gen_random_bytes(32)
);

insert into velora_analytics.site_traffic_secret default values on conflict do nothing;

create table if not exists velora_analytics.site_visitors (
    period text not null check (period in ('day', 'month')),
    starts_on date not null,
    visitor bytea not null,
    primary key (period, starts_on, visitor)
);

alter table velora_analytics.site_traffic_secret enable row level security;
alter table velora_analytics.site_visitors enable row level security;
revoke all on velora_analytics.site_traffic_secret, velora_analytics.site_visitors from public, anon, authenticated;

create or replace function velora_analytics.record_site_visit()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
    today date := (now() at time zone 'Europe/Sofia')::date;
    month_start date := date_trunc('month', today::timestamp)::date;
    client_ip inet;
    network_key text;
    hash_key bytea;
begin
    if coalesce(headers ->> 'origin', '') not in ('https://veloraprotect.com', 'https://www.veloraprotect.com')
        or coalesce(headers ->> 'dnt', '') = '1'
        or coalesce(headers ->> 'sec-gpc', '') = '1'
        or coalesce(headers ->> 'user-agent', '') ~* '(bot|crawler|spider|slurp|preview|headless)' then
        return false;
    end if;

    begin
        client_ip := nullif(headers ->> 'cf-connecting-ip', '')::inet;
    exception when invalid_text_representation then
        return false;
    end;
    if client_ip is null then
        return false;
    end if;

    network_key := host(network(set_masklen(client_ip, case family(client_ip) when 6 then 64 else 32 end)));
    select secret into strict hash_key from velora_analytics.site_traffic_secret;

    insert into velora_analytics.site_visitors (period, starts_on, visitor)
    values
        ('day', today, extensions.hmac(convert_to('day:' || to_char(today, 'YYYY-MM-DD') || ':' || network_key, 'UTF8'), hash_key, 'sha256')),
        ('month', month_start, extensions.hmac(convert_to('month:' || to_char(month_start, 'YYYY-MM') || ':' || network_key, 'UTF8'), hash_key, 'sha256'))
    on conflict do nothing;

    delete from velora_analytics.site_visitors where period = 'day' and starts_on < today;
    delete from velora_analytics.site_visitors where period = 'month' and starts_on < month_start;
    return true;
end;
$$;

create or replace function velora_analytics.site_traffic_totals()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    today date := (now() at time zone 'Europe/Sofia')::date;
    month_start date := date_trunc('month', today::timestamp)::date;
begin
    if (auth.jwt() -> 'app_metadata' -> 'velora_admin') is distinct from 'true'::jsonb then
        raise insufficient_privilege using message = 'Administrator access required';
    end if;

    return jsonb_build_object(
        'today', (select count(*) from velora_analytics.site_visitors where period = 'day' and starts_on = today),
        'month', (select count(*) from velora_analytics.site_visitors where period = 'month' and starts_on = month_start)
    );
end;
$$;

create or replace function public.record_site_visit()
returns boolean
language sql
set search_path = ''
as $$ select velora_analytics.record_site_visit(); $$;

create or replace function public.site_traffic_totals()
returns jsonb
language sql
stable
set search_path = ''
as $$ select velora_analytics.site_traffic_totals(); $$;

revoke all on function velora_analytics.record_site_visit(), public.record_site_visit(),
    velora_analytics.site_traffic_totals(), public.site_traffic_totals() from public, anon, authenticated;
grant execute on function velora_analytics.record_site_visit(), public.record_site_visit() to anon;
grant execute on function velora_analytics.site_traffic_totals(), public.site_traffic_totals() to authenticated;
notify pgrst, 'reload schema';

commit;
