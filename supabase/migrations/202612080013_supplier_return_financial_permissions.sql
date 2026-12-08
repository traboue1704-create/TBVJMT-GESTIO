-- Les modes de récupération financière (argent ou crédit) sont réservés au responsable.
create or replace function private.require_manager_for_supplier_return_mode()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (new.return_mode <> 'exchange' or new.deposit_recovered > 0)
     and not private.has_maquis_access(new.maquis_id, array['manager']::text[]) then
    raise exception 'Seul le responsable peut enregistrer un remboursement ou un crédit de consigne';
  end if;
  return new;
end;
$$;
drop trigger if exists supplier_return_manager_mode_only on public.supplier_container_returns;
create trigger supplier_return_manager_mode_only
before insert or update on public.supplier_container_returns
for each row execute function private.require_manager_for_supplier_return_mode();
