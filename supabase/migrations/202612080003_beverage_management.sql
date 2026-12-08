
-- Gestion des boissons, conditionnements, fournisseurs, consignes et promotions.
alter table public.products
  add column if not exists is_beverage boolean not null default false,
  add column if not exists container_type text not null default 'none'
    check (container_type in ('returnable','disposable','none'));

create table if not exists public.product_packagings (
  id uuid primary key default gen_random_uuid(),
  maquis_id uuid not null references public.maquis(id),
  product_id uuid not null references public.products(id),
  name text not null check (length(btrim(name)) between 1 and 80),
  units_per_package integer not null check (units_per_package > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, maquis_id),
  unique (maquis_id, product_id, name)
);
create index if not exists product_packagings_product_idx
  on public.product_packagings(maquis_id, product_id, active);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  maquis_id uuid not null references public.maquis(id),
  name text not null check (length(btrim(name)) between 1 and 120),
  phone text,
  address text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, maquis_id),
  unique (maquis_id, name)
);

create table if not exists public.supplier_deliveries (
  id uuid primary key default gen_random_uuid(),
  maquis_id uuid not null references public.maquis(id),
  supplier_id uuid not null,
  delivery_date date not null default current_date,
  reference text,
  notes text,
  goods_total numeric(14,0) not null default 0 check (goods_total >= 0),
  deposit_paid numeric(14,0) not null default 0 check (deposit_paid >= 0),
  recorded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (supplier_id, maquis_id) references public.suppliers(id, maquis_id)
);
create index if not exists supplier_deliveries_history_idx
  on public.supplier_deliveries(maquis_id, delivery_date desc, created_at desc);

create table if not exists public.supplier_delivery_items (
  id uuid primary key default gen_random_uuid(),
  maquis_id uuid not null references public.maquis(id),
  delivery_id uuid not null,
  product_id uuid not null,
  packaging_id uuid not null,
  product_name text not null,
  packaging_name text not null,
  package_quantity numeric(14,3) not null check (package_quantity > 0),
  units_per_package integer not null check (units_per_package > 0),
  base_quantity numeric(14,3) not null check (base_quantity > 0),
  purchase_total numeric(14,0) not null check (purchase_total >= 0),
  deposit_paid numeric(14,0) not null default 0 check (deposit_paid >= 0),
  empty_bottles_returned numeric(14,3) not null default 0 check (empty_bottles_returned >= 0),
  created_at timestamptz not null default now(),
  foreign key (delivery_id) references public.supplier_deliveries(id),
  foreign key (product_id) references public.products(id),
  foreign key (packaging_id) references public.product_packagings(id)
);
create index if not exists supplier_delivery_items_delivery_idx
  on public.supplier_delivery_items(maquis_id, delivery_id);

create table if not exists public.beverage_container_balances (
  id uuid primary key default gen_random_uuid(),
  maquis_id uuid not null references public.maquis(id),
  product_id uuid not null references public.products(id),
  empty_quantity numeric(14,3) not null default 0 check (empty_quantity >= 0),
  updated_at timestamptz not null default now(),
  unique (maquis_id, product_id)
);

create table if not exists public.supplier_container_returns (
  id uuid primary key default gen_random_uuid(),
  maquis_id uuid not null references public.maquis(id),
  supplier_id uuid not null,
  product_id uuid not null,
  delivery_id uuid,
  return_date date not null default current_date,
  empty_quantity numeric(14,3) not null check (empty_quantity > 0),
  full_units_received numeric(14,3) not null default 0 check (full_units_received >= 0),
  return_mode text not null check (return_mode in ('exchange','cash','credit')),
  deposit_recovered numeric(14,0) not null default 0 check (deposit_recovered >= 0),
  notes text,
  recorded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (supplier_id, maquis_id) references public.suppliers(id, maquis_id),
  foreign key (product_id) references public.products(id),
  foreign key (delivery_id) references public.supplier_deliveries(id)
);
create index if not exists supplier_container_returns_history_idx
  on public.supplier_container_returns(maquis_id, return_date desc, created_at desc);

create table if not exists public.supplier_deposit_movements (
  id uuid primary key default gen_random_uuid(),
  maquis_id uuid not null references public.maquis(id),
  supplier_id uuid not null,
  delivery_id uuid,
  return_id uuid,
  movement_type text not null check (movement_type in ('paid','recovered_cash','recovered_credit','recovered_exchange')),
  amount numeric(14,0) not null check (amount > 0),
  notes text,
  recorded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (supplier_id, maquis_id) references public.suppliers(id, maquis_id),
  foreign key (delivery_id) references public.supplier_deliveries(id),
  foreign key (return_id) references public.supplier_container_returns(id)
);
create index if not exists supplier_deposit_movements_history_idx
  on public.supplier_deposit_movements(maquis_id, supplier_id, created_at desc);

create table if not exists public.product_promotions (
  id uuid primary key default gen_random_uuid(),
  maquis_id uuid not null references public.maquis(id),
  product_id uuid not null references public.products(id),
  quantity_required integer not null check (quantity_required > 1),
  promotional_price numeric(14,0) not null check (promotional_price > 0),
  starts_at timestamptz,
  ends_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at),
  unique (id, maquis_id)
);
create unique index if not exists one_active_promotion_per_product
  on public.product_promotions(maquis_id, product_id) where active = true;
create index if not exists product_promotions_lookup_idx
  on public.product_promotions(maquis_id, product_id, active);

alter table public.order_items
  add column if not exists promotion_id uuid references public.product_promotions(id),
  add column if not exists sale_label text;

create or replace function public.validate_product_promotion()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_product public.products%rowtype;
begin
  select * into v_product
  from public.products
  where id = new.product_id and maquis_id = new.maquis_id;
  if not found or not v_product.is_beverage then
    raise exception 'Une promotion doit être associée à une boisson du même maquis';
  end if;
  if new.promotional_price >= new.quantity_required * v_product.sale_price then
    raise exception 'Le prix promotionnel doit être inférieur au prix normal de la quantité concernée';
  end if;
  return new;
end;
$$;
drop trigger if exists product_promotions_validate on public.product_promotions;
create trigger product_promotions_validate
before insert or update on public.product_promotions
for each row execute function public.validate_product_promotion();

alter table public.product_packagings enable row level security;
alter table public.suppliers enable row level security;
alter table public.supplier_deliveries enable row level security;
alter table public.supplier_delivery_items enable row level security;
alter table public.beverage_container_balances enable row level security;
alter table public.supplier_container_returns enable row level security;
alter table public.supplier_deposit_movements enable row level security;
alter table public.product_promotions enable row level security;

create policy "beverage_packagings_read" on public.product_packagings
for select to authenticated using (private.has_maquis_access(maquis_id, null::text[]));
create policy "beverage_packagings_insert" on public.product_packagings
for insert to authenticated with check (private.has_maquis_access(maquis_id, array['manager','stock_manager']));
create policy "beverage_packagings_update" on public.product_packagings
for update to authenticated using (private.has_maquis_access(maquis_id, array['manager','stock_manager']))
with check (private.has_maquis_access(maquis_id, array['manager','stock_manager']));

create policy "suppliers_read" on public.suppliers
for select to authenticated using (private.has_maquis_access(maquis_id, array['manager','stock_manager']));
create policy "suppliers_insert" on public.suppliers
for insert to authenticated with check (private.has_maquis_access(maquis_id, array['manager']));
create policy "suppliers_update" on public.suppliers
for update to authenticated using (private.has_maquis_access(maquis_id, array['manager']))
with check (private.has_maquis_access(maquis_id, array['manager']));

create policy "supplier_deliveries_read" on public.supplier_deliveries
for select to authenticated using (private.has_maquis_access(maquis_id, array['manager','stock_manager']));
create policy "supplier_delivery_items_read" on public.supplier_delivery_items
for select to authenticated using (private.has_maquis_access(maquis_id, array['manager','stock_manager']));
create policy "container_balances_read" on public.beverage_container_balances
for select to authenticated using (private.has_maquis_access(maquis_id, array['manager','stock_manager']));
create policy "container_returns_read" on public.supplier_container_returns
for select to authenticated using (private.has_maquis_access(maquis_id, array['manager','stock_manager']));
create policy "supplier_deposits_read" on public.supplier_deposit_movements
for select to authenticated using (private.has_maquis_access(maquis_id, array['manager']));

create policy "product_promotions_read" on public.product_promotions
for select to authenticated using (private.has_maquis_access(maquis_id, null::text[]));
create policy "product_promotions_insert" on public.product_promotions
for insert to authenticated with check (private.has_maquis_access(maquis_id, array['manager']));
create policy "product_promotions_update" on public.product_promotions
for update to authenticated using (private.has_maquis_access(maquis_id, array['manager']))
with check (private.has_maquis_access(maquis_id, array['manager']));

grant select, insert, update on public.product_packagings, public.suppliers, public.product_promotions to authenticated;
grant select on public.supplier_deliveries, public.supplier_delivery_items, public.beverage_container_balances,
  public.supplier_container_returns, public.supplier_deposit_movements to authenticated;

create or replace function public.save_beverage_delivery(
  p_maquis_id uuid, p_supplier_id uuid, p_delivery_date date, p_reference text,
  p_notes text, p_product_id uuid, p_packaging_id uuid, p_package_quantity numeric,
  p_purchase_total numeric, p_deposit_paid numeric default 0, p_empty_bottles_returned numeric default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_product public.products%rowtype;
  v_packaging public.product_packagings%rowtype;
  v_delivery_id uuid;
  v_base_quantity numeric;
  v_unit_cost numeric;
  v_balance numeric := 0;
begin
  if v_user_id is null then raise exception 'Connexion obligatoire'; end if;
  if not private.has_maquis_access(p_maquis_id, array['manager','stock_manager']) then
    raise exception 'Accès refusé';
  end if;
  if p_package_quantity is null or p_package_quantity <= 0
     or p_purchase_total is null or p_purchase_total < 0
     or p_purchase_total <> trunc(p_purchase_total)
     or p_deposit_paid is null or p_deposit_paid < 0 or p_deposit_paid <> trunc(p_deposit_paid)
     or p_empty_bottles_returned is null or p_empty_bottles_returned < 0
     or p_empty_bottles_returned <> trunc(p_empty_bottles_returned) then
    raise exception 'Vérifiez les quantités et les montants saisis';
  end if;
  select * into v_product from public.products
   where id=p_product_id and maquis_id=p_maquis_id and active=true and is_beverage=true
   for update;
  if not found then raise exception 'Boisson introuvable ou inactive'; end if;
  if not v_product.track_stock then raise exception 'Le suivi du stock doit être activé pour cette boisson'; end if;
  select * into v_packaging from public.product_packagings
   where id=p_packaging_id and maquis_id=p_maquis_id and product_id=p_product_id and active=true;
  if not found then raise exception 'Conditionnement introuvable ou inactif'; end if;
  if p_package_quantity <> trunc(p_package_quantity) then
    raise exception 'Le nombre de conditionnements doit être un nombre entier';
  end if;
  if v_product.container_type <> 'returnable' and p_empty_bottles_returned > 0 then
    raise exception 'Seules les boissons en bouteilles consignées acceptent un retour de bouteilles vides';
  end if;
  v_base_quantity := p_package_quantity * v_packaging.units_per_package;
  if v_base_quantity <> trunc(v_base_quantity) then raise exception 'Quantité de stock invalide'; end if;
  if p_empty_bottles_returned > v_base_quantity then raise exception 'Le nombre de bouteilles vides retournées dépasse la quantité livrée'; end if;
  select coalesce(empty_quantity,0) into v_balance
    from public.beverage_container_balances
   where maquis_id=p_maquis_id and product_id=p_product_id for update;
  if p_empty_bottles_returned > coalesce(v_balance,0) then
    raise exception 'Le nombre de bouteilles vides retournées dépasse le stock de bouteilles vides disponible';
  end if;
  v_unit_cost := case when v_base_quantity > 0 then round(p_purchase_total / v_base_quantity) else 0 end;

  insert into public.supplier_deliveries(maquis_id,supplier_id,delivery_date,reference,notes,goods_total,deposit_paid,recorded_by)
  values(p_maquis_id,p_supplier_id,coalesce(p_delivery_date,current_date),nullif(btrim(p_reference),''),nullif(btrim(p_notes),''),p_purchase_total,p_deposit_paid,v_user_id)
  returning id into v_delivery_id;

  insert into public.supplier_delivery_items(maquis_id,delivery_id,product_id,packaging_id,product_name,packaging_name,
    package_quantity,units_per_package,base_quantity,purchase_total,deposit_paid,empty_bottles_returned)
  values(p_maquis_id,v_delivery_id,p_product_id,p_packaging_id,v_product.name,v_packaging.name,
    p_package_quantity,v_packaging.units_per_package,v_base_quantity,p_purchase_total,p_deposit_paid,p_empty_bottles_returned);

  update public.products set stock_quantity=stock_quantity+v_base_quantity,cost_price=v_unit_cost,updated_at=now()
   where id=p_product_id and maquis_id=p_maquis_id;

  insert into public.stock_movements(maquis_id,product_id,movement_type,quantity,unit_cost,reason,recorded_by)
  values(p_maquis_id,p_product_id,'in',v_base_quantity,v_unit_cost,
    'Approvisionnement fournisseur ' || coalesce(nullif(btrim(p_reference),''),left(v_delivery_id::text,8)),v_user_id);

  if p_empty_bottles_returned > 0 then
    update public.beverage_container_balances
       set empty_quantity=empty_quantity-p_empty_bottles_returned,updated_at=now()
     where maquis_id=p_maquis_id and product_id=p_product_id;
    insert into public.supplier_container_returns(maquis_id,supplier_id,product_id,delivery_id,return_date,
      empty_quantity,full_units_received,return_mode,deposit_recovered,notes,recorded_by)
    values(p_maquis_id,p_supplier_id,p_product_id,v_delivery_id,coalesce(p_delivery_date,current_date),
      p_empty_bottles_returned,v_base_quantity,'exchange',0,'Bouteilles remises lors du ravitaillement',v_user_id);
  end if;
  if p_deposit_paid > 0 then
    insert into public.supplier_deposit_movements(maquis_id,supplier_id,delivery_id,movement_type,amount,notes,recorded_by)
    values(p_maquis_id,p_supplier_id,v_delivery_id,'paid',p_deposit_paid,'Consigne payée à la livraison',v_user_id);
  end if;
  return v_delivery_id;
end;
$$;

create or replace function public.record_supplier_container_return(
  p_maquis_id uuid, p_supplier_id uuid, p_product_id uuid, p_empty_quantity numeric,
  p_full_units_received numeric default 0, p_return_mode text default 'exchange',
  p_deposit_recovered numeric default 0, p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_product public.products%rowtype;
  v_balance numeric := 0;
  v_return_id uuid;
begin
  if v_user_id is null then raise exception 'Connexion obligatoire'; end if;
  if not private.has_maquis_access(p_maquis_id, array['manager','stock_manager']) then raise exception 'Accès refusé'; end if;
  if p_return_mode not in ('exchange','cash','credit') then raise exception 'Mode de récupération invalide'; end if;
  if p_empty_quantity is null or p_empty_quantity <= 0 or p_empty_quantity <> trunc(p_empty_quantity)
     or p_full_units_received is null or p_full_units_received < 0 or p_full_units_received <> trunc(p_full_units_received)
     or p_deposit_recovered is null or p_deposit_recovered < 0 or p_deposit_recovered <> trunc(p_deposit_recovered) then
    raise exception 'Vérifiez les quantités et le montant de consigne récupéré';
  end if;
  select * into v_product from public.products
   where id=p_product_id and maquis_id=p_maquis_id and active=true and is_beverage=true and container_type='returnable'
   for update;
  if not found then raise exception 'Boisson en bouteilles consignées introuvable'; end if;
  select coalesce(empty_quantity,0) into v_balance from public.beverage_container_balances
   where maquis_id=p_maquis_id and product_id=p_product_id for update;
  if p_empty_quantity > coalesce(v_balance,0) then raise exception 'Vous ne possédez pas autant de bouteilles vides'; end if;

  insert into public.supplier_container_returns(maquis_id,supplier_id,product_id,return_date,empty_quantity,
    full_units_received,return_mode,deposit_recovered,notes,recorded_by)
  values(p_maquis_id,p_supplier_id,p_product_id,current_date,p_empty_quantity,p_full_units_received,
    p_return_mode,p_deposit_recovered,nullif(btrim(p_notes),''),v_user_id)
  returning id into v_return_id;

  update public.beverage_container_balances set empty_quantity=empty_quantity-p_empty_quantity,updated_at=now()
   where maquis_id=p_maquis_id and product_id=p_product_id;

  if p_full_units_received > 0 then
    update public.products set stock_quantity=stock_quantity+p_full_units_received,updated_at=now()
     where id=p_product_id and maquis_id=p_maquis_id;
    insert into public.stock_movements(maquis_id,product_id,movement_type,quantity,unit_cost,reason,recorded_by)
    values(p_maquis_id,p_product_id,'in',p_full_units_received,v_product.cost_price,
      'Ravitaillement après retour de bouteilles vides',v_user_id);
  end if;
  if p_deposit_recovered > 0 then
    insert into public.supplier_deposit_movements(maquis_id,supplier_id,return_id,movement_type,amount,notes,recorded_by)
    values(p_maquis_id,p_supplier_id,v_return_id,
      case p_return_mode when 'cash' then 'recovered_cash' when 'credit' then 'recovered_credit' else 'recovered_exchange' end,
      p_deposit_recovered,nullif(btrim(p_notes),''),v_user_id);
  end if;
  return v_return_id;
end;
$$;

create or replace function public.create_maquis_order(
  p_maquis_id uuid, p_items jsonb, p_order_type text default 'dine_in',
  p_table_id uuid default null, p_customer_name text default null,
  p_customer_phone text default null, p_notes text default null, p_discount numeric default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_order_number bigint;
  v_subtotal numeric := 0;
  v_total numeric := 0;
  v_item jsonb;
  v_product public.products%rowtype;
  v_promotion public.product_promotions%rowtype;
  v_promotion_id uuid;
  v_qty numeric;
  v_total_qty numeric;
  v_line_total numeric;
  v_promo_count numeric;
  v_remaining_qty numeric;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Connexion obligatoire'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items)=0 then
    raise exception 'La commande doit contenir au moins un article';
  end if;
  if not private.has_maquis_access(p_maquis_id,array['manager','server','cashier']) then
    raise exception 'Accès refusé ou abonnement expiré';
  end if;
  if p_order_type is null or p_order_type not in ('dine_in','takeaway','delivery') then raise exception 'Type de commande invalide'; end if;
  if p_discount is null or p_discount < 0 or p_discount <> trunc(p_discount) then raise exception 'La remise doit être un montant positif ou nul en FCFA, sans décimales'; end if;
  perform 1 from public.maquis where id=p_maquis_id for update;
  if not found then raise exception 'Maquis introuvable'; end if;
  if p_table_id is not null then
    if p_order_type <> 'dine_in' then raise exception 'Une table ne peut être associée qu’à une commande sur place'; end if;
    perform 1 from public.restaurant_tables where id=p_table_id and maquis_id=p_maquis_id and status='available' for update;
    if not found then raise exception 'Cette table est indisponible'; end if;
  end if;
  select coalesce(max(order_number),0)+1 into v_order_number from public.orders where maquis_id=p_maquis_id;
  v_order_id := gen_random_uuid();

  for v_item in select value from jsonb_array_elements(p_items) loop
    if (v_item->>'product_id') is null then raise exception 'Produit manquant'; end if;
    v_qty := (v_item->>'quantity')::numeric;
    if v_qty <= 0 then raise exception 'Quantité invalide'; end if;
    select * into v_product from public.products
      where id=(v_item->>'product_id')::uuid and maquis_id=p_maquis_id and active=true for update;
    if not found then raise exception 'Un produit est introuvable ou inactif'; end if;
    if lower(btrim(v_product.unit)) not in ('kg','g','gramme','grammes','l','litre','litres','ml','cl','m','metre','mètre')
       and v_qty <> trunc(v_qty) then raise exception 'La quantité du produit % doit être un nombre entier pour cette unité',v_product.name; end if;
    select sum((value->>'quantity')::numeric) into v_total_qty
      from jsonb_array_elements(p_items) where value->>'product_id'=v_product.id::text;
    if v_product.track_stock and v_product.stock_quantity < v_total_qty then raise exception 'Stock insuffisant pour : %',v_product.name; end if;

    v_promotion_id := null;
    v_line_total := round(v_qty*v_product.sale_price);
    if v_product.is_beverage then
      select * into v_promotion from public.product_promotions
       where maquis_id=p_maquis_id and product_id=v_product.id and active=true
         and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
       limit 1;
      if found then
        v_promotion_id := v_promotion.id;
        v_promo_count := floor(v_qty / v_promotion.quantity_required);
        v_remaining_qty := mod(v_qty, v_promotion.quantity_required);
        v_line_total := v_promo_count*v_promotion.promotional_price + v_remaining_qty*v_product.sale_price;
      end if;
    end if;
    v_subtotal := v_subtotal+v_line_total;
  end loop;

  if p_discount > v_subtotal then raise exception 'La remise dépasse le montant de la commande'; end if;
  v_total := v_subtotal-p_discount;
  insert into public.orders(id,maquis_id,table_id,created_by,order_number,order_type,status,customer_name,customer_phone,notes,subtotal,discount,total)
  values(v_order_id,p_maquis_id,p_table_id,v_user_id,v_order_number,p_order_type,'pending',
    nullif(btrim(p_customer_name),''),nullif(btrim(p_customer_phone),''),nullif(btrim(p_notes),''),v_subtotal,p_discount,v_total);

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::numeric;
    select * into v_product from public.products where id=(v_item->>'product_id')::uuid and maquis_id=p_maquis_id and active=true for update;
    v_promotion_id := null;
    v_line_total := round(v_qty*v_product.sale_price);
    if v_product.is_beverage then
      select * into v_promotion from public.product_promotions
       where maquis_id=p_maquis_id and product_id=v_product.id and active=true
         and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
       limit 1;
      if found then
        v_promotion_id := v_promotion.id;
        v_promo_count := floor(v_qty / v_promotion.quantity_required);
        v_remaining_qty := mod(v_qty, v_promotion.quantity_required);
        v_line_total := v_promo_count*v_promotion.promotional_price + v_remaining_qty*v_product.sale_price;
      end if;
    end if;
    insert into public.order_items(maquis_id,order_id,product_id,product_name,quantity,unit_price,line_total,notes,promotion_id,sale_label)
    values(p_maquis_id,v_order_id,v_product.id,v_product.name,v_qty,
      case when v_qty > 0 then round(v_line_total/v_qty,2) else v_product.sale_price end,
      v_line_total,nullif(btrim(v_item->>'notes'),''),
      v_promotion_id,
      case when v_promotion_id is not null and floor(v_qty/v_promotion.quantity_required)>0
        then v_promotion.quantity_required || ' pour ' || v_promotion.promotional_price || ' F' else null end);
    if v_product.track_stock then
      update public.products set stock_quantity=stock_quantity-v_qty,updated_at=now() where id=v_product.id and maquis_id=p_maquis_id;
      insert into public.stock_movements(maquis_id,product_id,movement_type,quantity,unit_cost,reason,recorded_by)
      values(p_maquis_id,v_product.id,'sale',v_qty,v_product.cost_price,'Vente commande #'||v_order_number,v_user_id);
    end if;
    if p_order_type='dine_in' and v_product.is_beverage and v_product.container_type='returnable' then
      insert into public.beverage_container_balances(maquis_id,product_id,empty_quantity,updated_at)
      values(p_maquis_id,v_product.id,v_qty,now())
      on conflict(maquis_id,product_id) do update
        set empty_quantity=public.beverage_container_balances.empty_quantity+excluded.empty_quantity,updated_at=now();
    end if;
  end loop;
  if p_table_id is not null then update public.restaurant_tables set status='occupied' where id=p_table_id and maquis_id=p_maquis_id; end if;
  return v_order_id;
end;
$$;

revoke all on function public.save_beverage_delivery(uuid,uuid,date,text,text,uuid,uuid,numeric,numeric,numeric,numeric) from public, anon;
grant execute on function public.save_beverage_delivery(uuid,uuid,date,text,text,uuid,uuid,numeric,numeric,numeric,numeric) to authenticated;
revoke all on function public.record_supplier_container_return(uuid,uuid,uuid,numeric,numeric,text,numeric,text) from public, anon;
grant execute on function public.record_supplier_container_return(uuid,uuid,uuid,numeric,numeric,text,numeric,text) to authenticated;
revoke all on function public.create_maquis_order(uuid,jsonb,text,uuid,text,text,text,numeric) from public, anon;
grant execute on function public.create_maquis_order(uuid,jsonb,text,uuid,text,text,text,numeric) to authenticated;
