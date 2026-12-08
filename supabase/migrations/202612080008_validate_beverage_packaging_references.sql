-- Empêcher les références de conditionnement entre deux maquis et valider les ventes conditionnées.
create or replace function public.validate_product_packaging()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_product_maquis_id uuid;
  v_is_beverage boolean;
begin
  select maquis_id,is_beverage into v_product_maquis_id,v_is_beverage
    from public.products where id=new.product_id;
  if not found or v_product_maquis_id is distinct from new.maquis_id or v_is_beverage is distinct from true then
    raise exception 'Le conditionnement doit appartenir à une boisson du même maquis';
  end if;
  return new;
end;
$$;
drop trigger if exists product_packagings_validate on public.product_packagings;
create trigger product_packagings_validate
before insert or update on public.product_packagings
for each row execute function public.validate_product_packaging();

create or replace function public.validate_order_item_packaging()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_packaging public.product_packagings%rowtype;
begin
  if new.packaging_id is null then
    if new.package_quantity is not null or new.units_per_package is not null or new.packaging_name is not null then
      raise exception 'Les détails du conditionnement sont incomplets';
    end if;
    return new;
  end if;

  select * into v_packaging from public.product_packagings
   where id=new.packaging_id and maquis_id=new.maquis_id and product_id=new.product_id;
  if not found then
    raise exception 'Le conditionnement ne correspond pas au produit et au maquis de la commande';
  end if;

  if tg_op='INSERT' or new.packaging_id is distinct from old.packaging_id then
    if v_packaging.active is not true then raise exception 'Ce conditionnement est désactivé'; end if;
    if new.package_quantity is null or new.package_quantity <= 0 or new.package_quantity <> trunc(new.package_quantity) then
      raise exception 'Le nombre de conditionnements doit être un entier positif';
    end if;
    new.units_per_package := v_packaging.units_per_package;
    new.packaging_name := v_packaging.name;
    new.quantity := new.package_quantity * v_packaging.units_per_package;
  else
    if new.package_quantity is null or new.units_per_package is null
       or new.package_quantity <= 0 or new.units_per_package <= 0
       or new.quantity <> new.package_quantity * new.units_per_package then
      raise exception 'La quantité vendue ne correspond pas au conditionnement enregistré';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists order_items_validate_packaging on public.order_items;
create trigger order_items_validate_packaging
before insert or update of packaging_id,package_quantity,units_per_package,quantity,product_id,maquis_id
on public.order_items
for each row execute function public.validate_order_item_packaging();
