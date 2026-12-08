-- Les mouvements financiers de consigne sont réservés au propriétaire ou au responsable.
create or replace function private.require_manager_for_supplier_deposit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not private.has_maquis_access(new.maquis_id, array['manager']::text[]) then
    raise exception 'Seul le responsable peut enregistrer les mouvements financiers de consigne';
  end if;
  return new;
end;
$$;

drop trigger if exists supplier_deposit_manager_only on public.supplier_deposit_movements;
create trigger supplier_deposit_manager_only
before insert on public.supplier_deposit_movements
for each row execute function private.require_manager_for_supplier_deposit();
