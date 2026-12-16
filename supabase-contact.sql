begin;

create table if not exists public.contact_enquiries (
    id uuid primary key,
    name text not null check (char_length(name) between 1 and 100),
    email text not null check (char_length(email) between 3 and 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+$'),
    phone text check (char_length(phone) between 1 and 40),
    message text not null check (char_length(message) between 1 and 3000),
    created_at timestamptz not null default now()
);

create index if not exists contact_enquiries_created_idx on public.contact_enquiries (created_at desc, id desc);
alter table public.contact_enquiries enable row level security;
revoke all on public.contact_enquiries from public, anon, authenticated;
grant select on public.contact_enquiries to authenticated;

drop policy if exists "Velora admins can read enquiries" on public.contact_enquiries;
create policy "Velora admins can read enquiries" on public.contact_enquiries for select to authenticated
    using ((select auth.jwt() -> 'app_metadata' -> 'velora_admin') = 'true'::jsonb);

create schema if not exists velora_contact;
grant usage on schema velora_contact to anon;

create table if not exists velora_contact.submission_limits (
    hour_start timestamptz not null,
    network_key bytea not null,
    submissions integer not null check (submissions between 1 and 5),
    primary key (hour_start, network_key)
);

alter table velora_contact.submission_limits enable row level security;
revoke all on velora_contact.submission_limits from public, anon, authenticated;

create or replace function velora_contact.submit_contact_enquiry(
    submission_id uuid, sender_name text, sender_email text, sender_phone text, enquiry text, website text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
    hour_begin timestamptz := date_trunc('hour', now());
    client_ip inet;
    network_hash bytea;
begin
    if coalesce(headers ->> 'origin', '') not in ('https://veloraprotect.com', 'https://www.veloraprotect.com') then
        raise insufficient_privilege;
    end if;
    if coalesce(website, '') <> '' then
        return 'accepted';
    end if;
    if submission_id is null or coalesce(char_length(btrim(sender_name)), 0) not between 1 and 100
        or coalesce(char_length(btrim(sender_email)), 0) not between 3 and 254
        or btrim(sender_email) !~ '^[^[:space:]@]+@[^[:space:]@]+$'
        or coalesce(char_length(btrim(sender_phone)), 0) > 40
        or coalesce(char_length(btrim(enquiry)), 0) not between 1 and 3000 then
        return 'invalid';
    end if;
    if exists (select from public.contact_enquiries where id = submission_id) then
        return 'accepted';
    end if;

    begin
        client_ip := nullif(headers ->> 'cf-connecting-ip', '')::inet;
    exception when invalid_text_representation then
        raise insufficient_privilege;
    end;
    if client_ip is null then
        raise insufficient_privilege;
    end if;

    select extensions.hmac(convert_to('contact:' || extract(epoch from hour_begin)::text || ':' ||
        host(network(set_masklen(client_ip, case family(client_ip) when 6 then 64 else 32 end))), 'UTF8'), secret, 'sha256')
    into strict network_hash from velora_analytics.site_traffic_secret;

    insert into velora_contact.submission_limits (hour_start, network_key, submissions)
    values (hour_begin, network_hash, 1)
    on conflict (hour_start, network_key) do update
    set submissions = submission_limits.submissions + 1 where submission_limits.submissions < 5;
    if not found then
        return 'limited';
    end if;

    delete from velora_contact.submission_limits where hour_start < hour_begin;
    insert into public.contact_enquiries (id, name, email, phone, message)
    values (submission_id, btrim(sender_name), btrim(sender_email), nullif(btrim(sender_phone), ''), btrim(enquiry))
    on conflict (id) do nothing;
    return 'accepted';
end;
$$;

create or replace function public.submit_contact_enquiry(
    submission_id uuid, sender_name text, sender_email text, sender_phone text, enquiry text, website text
)
returns text language sql set search_path = ''
as $$ select velora_contact.submit_contact_enquiry(submission_id, sender_name, sender_email, sender_phone, enquiry, website); $$;

revoke all on function velora_contact.submit_contact_enquiry(uuid, text, text, text, text, text),
    public.submit_contact_enquiry(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function velora_contact.submit_contact_enquiry(uuid, text, text, text, text, text),
    public.submit_contact_enquiry(uuid, text, text, text, text, text) to anon;
notify pgrst, 'reload schema';

commit;
