-- Prix de vente facultatif par conditionnement et conservation du détail des ventes en casier/carton.
alter table public.product_packagings
  add column if not exists sale_price numeric(14,0)
  check (sale_price is null or sale_price > 0);

alter table public.order_items
  add column if not exists packaging_id uuid references public.product_packagings(id),
  add column if not exists packaging_name text,
  add column if not exists package_quantity numeric(14,3),
  add column if not exists units_per_package integer;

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
  v_packaging public.product_packagings%rowtype;
  v_promotion public.product_promotions%rowtype;
  v_packaging_id uuid;
  v_promotion_id uuid;
  v_package_qty numeric;
  v_qty numeric;
  v_total_qty numeric;
  v_line_total numeric;
  v_promo_count numeric;
  v_remaining_qty numeric;
  v_sale_label text;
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

  -- Vérifier toutes les lignes et additionner les unités réelles, même si le produit apparaît sous plusieurs formats.
  for v_item in select value from jsonb_array_elements(p_items) loop
    if (v_item->>'product_id') is null then raise exception 'Produit manquant'; end if;
    v_package_qty := (v_item->>'quantity')::numeric;
    if v_package_qty <= 0 then raise exception 'Quantité invalide'; end if;
    select * into v_product from public.products
      where id=(v_item->>'product_id')::uuid and maquis_id=p_maquis_id and active=true for update;
    if not found then raise exception 'Un produit est introuvable ou inactif'; end if;

    v_packaging_id := nullif(v_item->>'packaging_id','')::uuid;
    if v_packaging_id is not null then
      if not v_product.is_beverage then raise exception 'Les conditionnements de vente sont réservés aux boissons configurées'; end if;
      if v_package_qty <> trunc(v_package_qty) then raise exception 'Le nombre de conditionnements doit être un nombre entier'; end if;
      select * into v_packaging from public.product_packagings
       where id=v_packaging_id and maquis_id=p_maquis_id and product_id=v_product.id and active=true;
      if not found then raise exception 'Conditionnement de vente introuvable ou inactif'; end if;
      v_qty := v_package_qty * v_packaging.units_per_package;
    else
      v_qty := v_package_qty;
    end if;

    if lower(btrim(v_product.unit)) not in ('kg','g','gramme','grammes','l','litre','litres','ml','cl','m','metre','mètre')
       and v_qty <> trunc(v_qty) then raise exception 'La quantité du produit % doit être un nombre entier pour cette unité',v_product.name; end if;

    select sum(
      case when nullif(value->>'packaging_id','') is not null then
        (value->>'quantity')::numeric * (
          select pp.units_per_package from public.product_packagings pp
           where pp.id=(value->>'packaging_id')::uuid and pp.maquis_id=p_maquis_id
             and pp.product_id=v_product.id and pp.active=true
        )
      else (value->>'quantity')::numeric end
    ) into v_total_qty
    from jsonb_array_elements(p_items)
    where value->>'product_id'=v_product.id::text;
    if v_product.track_stock and v_product.stock_quantity < coalesce(v_total_qty,0) then
      raise exception 'Stock insuffisant pour : %',v_product.name;
    end if;

    v_promotion_id := null;
    if v_packaging_id is not null and v_packaging.sale_price is not null then
      v_line_total := round(v_package_qty * v_packaging.sale_price);
    else
      v_line_total := round(v_qty * v_product.sale_price);
    end if;
    if v_product.is_beverage then
      select * into v_promotion from public.product_promotions
       where maquis_id=p_maquis_id and product_id=v_product.id and active=true
         and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
       limit 1;
      if found then
        v_promo_count := floor(v_qty / v_promotion.quantity_required);
        v_remaining_qty := mod(v_qty, v_promotion.quantity_required);
        if v_promo_count > 0 then
          v_promotion_id := v_promotion.id;
          v_line_total := v_promo_count*v_promotion.promotional_price + v_remaining_qty*v_product.sale_price;
        end if;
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
    v_package_qty := (v_item->>'quantity')::numeric;
    select * into v_product from public.products
      where id=(v_item->>'product_id')::uuid and maquis_id=p_maquis_id and active=true for update;
    v_packaging_id := nullif(v_item->>'packaging_id','')::uuid;
    v_packaging := null;
    if v_packaging_id is not null then
      select * into v_packaging from public.product_packagings
       where id=v_packaging_id and maquis_id=p_maquis_id and product_id=v_product.id and active=true;
      if not found then raise exception 'Conditionnement de vente introuvable ou inactif'; end if;
      v_qty := v_package_qty*v_packaging.units_per_package;
    else
      v_qty := v_package_qty;
    end if;

    v_promotion_id := null;
    v_sale_label := null;
    if v_packaging_id is not null then
      v_sale_label := v_package_qty || ' ' || v_packaging.name || '(s)';
      if v_packaging.sale_price is not null then
        v_line_total := round(v_package_qty*v_packaging.sale_price);
      else
        v_line_total := round(v_qty*v_product.sale_price);
      end if;
    else
      v_line_total := round(v_qty*v_product.sale_price);
    end if;

    if v_product.is_beverage then
      select * into v_promotion from public.product_promotions
       where maquis_id=p_maquis_id and product_id=v_product.id and active=true
         and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
       limit 1;
      if found then
        v_promo_count := floor(v_qty/v_promotion.quantity_required);
        v_remaining_qty := mod(v_qty,v_promotion.quantity_required);
        if v_promo_count > 0 then
          v_promotion_id := v_promotion.id;
          v_line_total := v_promo_count*v_promotion.promotional_price + v_remaining_qty*v_product.sale_price;
          v_sale_label := coalesce(v_sale_label || ' · ','') || v_promotion.quantity_required || ' pour ' || v_promotion.promotional_price || ' F';
        end if;
      end if;
    end if;

    insert into public.order_items(maquis_id,order_id,product_id,product_name,quantity,unit_price,line_total,notes,
      promotion_id,sale_label,packaging_id,packaging_name,package_quantity,units_per_package)
    values(p_maquis_id,v_order_id,v_product.id,v_product.name,v_qty,
      case when v_qty > 0 then round(v_line_total/v_qty,2) else v_product.sale_price end,
      v_line_total,nullif(btrim(v_item->>'notes'),''),v_promotion_id,v_sale_label,
      v_packaging_id,case when v_packaging_id is not null then v_packaging.name else null end,
      case when v_packaging_id is not null then v_package_qty else null end,
      case when v_packaging_id is not null then v_packaging.units_per_package else null end);

    if v_product.track_stock then
      update public.products set stock_quantity=stock_quantity-v_qty,updated_at=now()
       where id=v_product.id and maquis_id=p_maquis_id;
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

revoke all on function public.create_maquis_order(uuid,jsonb,text,uuid,text,text,text,numeric) from public, anon;
grant execute on function public.create_maquis_order(uuid,jsonb,text,uuid,text,text,text,numeric) to authenticated;
