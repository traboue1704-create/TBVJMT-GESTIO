-- Associer éventuellement un conditionnement à un dépôt précis.
alter table public.product_packagings
  add column if not exists supplier_id uuid;

alter table public.product_packagings
  add constraint product_packagings_supplier_maquis_fkey
  foreign key (supplier_id,maquis_id) references public.suppliers(id,maquis_id);

alter table public.product_packagings
  drop constraint if exists product_packagings_maquis_id_product_id_name_key;

create unique index if not exists product_packagings_unique_name_per_supplier
  on public.product_packagings(
    maquis_id,product_id,name,
    coalesce(supplier_id,'00000000-0000-0000-0000-000000000000'::uuid)
  );
