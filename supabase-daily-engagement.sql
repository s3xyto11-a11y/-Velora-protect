begin;

alter table public.customer_profiles add column if not exists daily_engagement_enabled boolean not null default false;
grant select (daily_engagement_enabled) on public.customer_profiles to authenticated;

create table if not exists velora_engagement.page_time (
    visit_day date not null,
    user_id uuid not null references public.customer_profiles (user_id) on delete cascade,
    page text not null check (page in (
        'index.html', 'surfaces.html', 'worktops.html', 'tables.html', 'bars.html', 'other-surfaces.html',
        'process.html', 'guides.html', 'films.html', 'useful.html', 'preparation.html', 'care.html',
        'gallery.html', 'about.html', 'faq.html', 'reviews.html', 'contact.html'
    )),
    seconds bigint not null check (seconds >= 0),
    opens bigint not null default 0 check (opens >= 0),
    last_opened_at timestamptz,
    primary key (visit_day, user_id, page)
);

create index if not exists page_time_user_idx on velora_engagement.page_time (user_id);
alter table velora_engagement.page_time enable row level security;
revoke all on velora_engagement.page_time from public, anon, authenticated;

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
    update public.customer_profiles
    set engagement_enabled = enabled, daily_engagement_enabled = enabled and daily_engagement_enabled
    where user_id = client_id and not is_admin;
    if not found then
        raise insufficient_privilege;
    end if;
    if not enabled then
        delete from velora_engagement.section_time where user_id = client_id;
        delete from velora_engagement.page_time where user_id = client_id;
    end if;
    return enabled;
end;
$$;

create or replace function velora_engagement.set_daily_engagement(enabled boolean)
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
    update public.customer_profiles set daily_engagement_enabled = enabled
    where user_id = client_id and not is_admin and engagement_enabled;
    if not found then
        raise insufficient_privilege;
    end if;
    if not enabled then
        delete from velora_engagement.page_time where user_id = client_id;
    end if;
    return enabled;
end;
$$;

create or replace function velora_engagement.record_client_page_engagement(page_id text, section_id text, active_seconds integer, page_opened boolean default false)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    client_id uuid := auth.uid();
    today date := (now() at time zone 'Europe/Sofia')::date;
begin
    if page_opened is null or active_seconds is null or active_seconds not between 0 and 20 or
        (active_seconds = 0 and not page_opened) then
        raise invalid_parameter_value;
    end if;

    -- Keep withdrawal and both counters in the same profile lock.
    perform 1 from public.customer_profiles
    where user_id = client_id and engagement_enabled and not is_admin for update;
    if not found then
        return false;
    end if;
    if active_seconds > 0 then
        perform velora_engagement.record_client_engagement(section_id, active_seconds);
    end if;

    if not exists (select from public.customer_profiles where user_id = client_id and daily_engagement_enabled) then
        return false;
    end if;

    insert into velora_engagement.page_time (visit_day, user_id, page, seconds, opens, last_opened_at)
    values (today, client_id, page_id, active_seconds, case when page_opened then 1 else 0 end,
        case when page_opened then now() end)
    on conflict (visit_day, user_id, page) do update
    set seconds = page_time.seconds + excluded.seconds,
        opens = page_time.opens + excluded.opens,
        last_opened_at = greatest(page_time.last_opened_at, excluded.last_opened_at);

    delete from velora_engagement.page_time where visit_day < today;
    return true;
end;
$$;

create or replace function velora_engagement.daily_engagement_report(client_query text default '', page_filter text default '')
returns table (client_name text, client_email text, page text, active_seconds bigint, opens bigint, last_opened_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if (auth.jwt() -> 'app_metadata' -> 'velora_admin') is distinct from 'true'::jsonb then
        raise insufficient_privilege;
    end if;
    return query
    select p.full_name, p.email, t.page, t.seconds, t.opens, t.last_opened_at
    from velora_engagement.page_time as t join public.customer_profiles as p on p.user_id = t.user_id
    where t.visit_day = (now() at time zone 'Europe/Sofia')::date
        and p.engagement_enabled and p.daily_engagement_enabled and not p.is_admin
        and (coalesce(page_filter, '') = '' or t.page = page_filter)
        and (coalesce(btrim(client_query), '') = '' or
            strpos(lower(p.email), lower(btrim(client_query))) > 0 or
            strpos(lower(coalesce(p.full_name, '')), lower(btrim(client_query))) > 0);
end;
$$;

create or replace function public.daily_engagement_summary()
returns jsonb language sql stable set search_path = ''
as $$
    with today as (
        select * from velora_engagement.daily_engagement_report()
    ),
    pages as (
        select page, sum(opens) as opens from today group by page having sum(opens) > 0
        order by opens desc, page limit 5
    )
    select jsonb_build_object(
        'clients', count(distinct client_email),
        'opens', coalesce(sum(opens), 0),
        'active_seconds', coalesce(sum(active_seconds), 0),
        'top_pages', coalesce((select jsonb_agg(pages order by pages.opens desc, pages.page) from pages), '[]'::jsonb)
    )
    from today;
$$;

create or replace function public.set_daily_engagement(enabled boolean)
returns boolean language sql set search_path = ''
as $$ select velora_engagement.set_daily_engagement(enabled); $$;

create or replace function public.record_client_page_engagement(page_id text, section_id text, active_seconds integer, page_opened boolean default false)
returns boolean language sql set search_path = ''
as $$ select velora_engagement.record_client_page_engagement(page_id, section_id, active_seconds, page_opened); $$;

create or replace function public.daily_engagement_report(client_query text default '', page_filter text default '')
returns table (client_name text, client_email text, page text, active_seconds bigint, opens bigint, last_opened_at timestamptz)
language sql stable set search_path = ''
as $$ select * from velora_engagement.daily_engagement_report(client_query, page_filter); $$;

revoke all on function velora_engagement.set_daily_engagement(boolean), public.set_daily_engagement(boolean),
    velora_engagement.record_client_page_engagement(text, text, integer, boolean), public.record_client_page_engagement(text, text, integer, boolean),
    velora_engagement.daily_engagement_report(text, text), public.daily_engagement_report(text, text),
    public.daily_engagement_summary() from public, anon, authenticated;
grant execute on function velora_engagement.set_daily_engagement(boolean), public.set_daily_engagement(boolean),
    velora_engagement.record_client_page_engagement(text, text, integer, boolean), public.record_client_page_engagement(text, text, integer, boolean),
    velora_engagement.daily_engagement_report(text, text), public.daily_engagement_report(text, text),
    public.daily_engagement_summary() to authenticated;
notify pgrst, 'reload schema';

commit;
