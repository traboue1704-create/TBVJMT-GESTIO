-- Une consigne ne peut être suivie que pour un produit en contenant réutilisable.
create or replace function private.require_manager_for_supplier_deposit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_container_type text;
begin
  if not private.has_maquis_access(new.maquis_id, array['manager']::text[]) then
    raise exception 'Seul le responsable peut enregistrer les mouvements financiers de consigne';
  end if;

  if new.delivery_id is not null then
    select p.container_type into v_container_type
      from public.supplier_delivery_items di
      join public.products p on p.id=di.product_id and p.maquis_id=di.maquis_id
     where di.delivery_id=new.delivery_id and di.maquis_id=new.maquis_id
     limit 1;
  elsif new.return_id is not null then
    select p.container_type into v_container_type
      from public.supplier_container_returns r
      join public.products p on p.id=r.product_id and p.maquis_id=r.maquis_id
     where r.id=new.return_id and r.maquis_id=new.maquis_id;
  end if;

  if v_container_type is distinct from 'returnable' then
    raise exception 'La consigne est réservée aux boissons en bouteilles réutilisables';
  end if;
  return new;
end;
$$;
