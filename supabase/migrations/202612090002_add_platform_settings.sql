-- Réglages globaux de la plateforme, modifiables uniquement par le Super Admin.
create table if not exists public.platform_settings (
  id boolean primary key default true check (id = true),
  subscription_warning_days integer not null default 7
    check (subscription_warning_days between 1 and 365),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

insert into public.platform_settings (id, subscription_warning_days)
values (true, 7)
on conflict (id) do nothing;

alter table public.platform_settings enable row level security;

revoke all on public.platform_settings from anon;
grant select on public.platform_settings to authenticated;
grant update on public.platform_settings to authenticated;

drop policy if exists platform_settings_authenticated_read on public.platform_settings;
create policy platform_settings_authenticated_read
on public.platform_settings
for select
to authenticated
using (true);

drop policy if exists platform_settings_super_admin_update on public.platform_settings;
create policy platform_settings_super_admin_update
on public.platform_settings
for update
to authenticated
using ((select public.is_super_admin()))
with check ((select public.is_super_admin()));
