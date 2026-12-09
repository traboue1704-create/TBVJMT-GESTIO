-- Autoriser le propriétaire à modifier uniquement les coordonnées de son maquis.
-- Les champs d'abonnement, de suspension et d'identité restent protégés.
create policy maquis_owner_update_profile
on public.maquis
for update
to authenticated
using (owner_user_id = (select auth.uid()))
with check (owner_user_id = (select auth.uid()));

create or replace function private.guard_maquis_owner_updates()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Les opérations internes privilégiées et le super administrateur conservent leurs droits.
  if current_user in ('service_role', 'postgres', 'supabase_admin')
     or (select public.is_super_admin()) then
    return new;
  end if;

  if auth.uid() is null or old.owner_user_id <> (select auth.uid()) then
    raise exception 'Modification du maquis non autorisée';
  end if;

  if new.id is distinct from old.id
     or new.owner_user_id is distinct from old.owner_user_id
     or new.subscription_status is distinct from old.subscription_status
     or new.trial_started_at is distinct from old.trial_started_at
     or new.trial_ends_at is distinct from old.trial_ends_at
     or new.paid_until is distinct from old.paid_until
     or new.manual_suspended is distinct from old.manual_suspended
     or new.created_at is distinct from old.created_at then
    raise exception 'Vous pouvez uniquement modifier les coordonnées de votre maquis';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_maquis_owner_updates() from public, anon, authenticated;

drop trigger if exists guard_maquis_owner_updates on public.maquis;
create trigger guard_maquis_owner_updates
before update on public.maquis
for each row execute function private.guard_maquis_owner_updates();
