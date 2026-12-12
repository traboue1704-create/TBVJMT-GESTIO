-- Réduire les droits UPDATE aux seuls champs réellement modifiés par l'interface.
-- Les historiques financiers et de stock deviennent non modifiables directement.
revoke update on table public.order_items from authenticated;
revoke update on table public.payments from authenticated;
revoke update on table public.stock_movements from authenticated;

drop policy if exists order_items_update_access on public.order_items;
drop policy if exists payments_update_access on public.payments;
drop policy if exists stock_movements_update_access on public.stock_movements;

-- L'interface ne modifie que le statut d'une commande (ex. passage à "paid").
revoke update on table public.orders from authenticated;
grant update (status) on table public.orders to authenticated;

-- Sérialiser les opérations de consigne fournisseur pour éviter qu'elles
-- valident simultanément le même solde avant d'insérer leurs mouvements.
create or replace function public.save_beverage_delivery(
  p_maquis_id uuid, p_supplier_id uuid, p_delivery_date date, p_reference text,
  p_notes text, p_product_id uuid, p_packaging_id uuid, p_package_quantity numeric,
  p_purchase_total numeric, p_deposit_paid numeric default 0,
  p_empty_bottles_returned numeric default 0, p_deposit_recovered numeric default 0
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
  v_deposit_balance numeric := 0;
begin
  if v_user_id is null then raise exception 'Connexion obligatoire'; end if;
  if not private.has_maquis_access(p_maquis_id, array['manager','stock_manager']) then
    raise exception 'Accès refusé';
  end if;
  if p_package_quantity is null or p_package_quantity <= 0
     or p_purchase_total is null or p_purchase_total < 0 or p_purchase_total <> trunc(p_purchase_total)
     or p_deposit_paid is null or p_deposit_paid < 0 or p_deposit_paid <> trunc(p_deposit_paid)
     or p_empty_bottles_returned is null or p_empty_bottles_returned < 0 or p_empty_bottles_returned <> trunc(p_empty_bottles_returned)
     or p_deposit_recovered is null or p_deposit_recovered < 0 or p_deposit_recovered <> trunc(p_deposit_recovered) then
    raise exception 'Vérifiez les quantités et les montants saisis';
  end if;

  -- Le verrou fournisseur est conservé jusqu'à la fin de la transaction.
  perform 1 from public.suppliers
   where id=p_supplier_id and maquis_id=p_maquis_id and active=true
   for update;
  if not found then raise exception 'Fournisseur introuvable ou désactivé'; end if;

  select * into v_product from public.products
   where id=p_product_id and maquis_id=p_maquis_id and active=true and is_beverage=true
   for update;
  if not found then raise exception 'Boisson introuvable ou inactive'; end if;
  if not v_product.track_stock then raise exception 'Le suivi du stock doit être activé pour cette boisson'; end if;

  select * into v_packaging from public.product_packagings
   where id=p_packaging_id and maquis_id=p_maquis_id and product_id=p_product_id and active=true;
  if not found then raise exception 'Conditionnement introuvable ou inactif'; end if;
  if v_packaging.supplier_id is not null and v_packaging.supplier_id <> p_supplier_id then
    raise exception 'Ce conditionnement n''est pas proposé par ce fournisseur';
  end if;
  if p_package_quantity <> trunc(p_package_quantity) then raise exception 'Le nombre de conditionnements doit être un nombre entier'; end if;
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

  select coalesce(sum(case when movement_type='paid' then amount else -amount end),0)
    into v_deposit_balance
    from public.supplier_deposit_movements
   where maquis_id=p_maquis_id and supplier_id=p_supplier_id;
  if p_deposit_recovered > v_deposit_balance then
    raise exception 'La consigne récupérée dépasse le solde de consigne versé à ce fournisseur';
  end if;
  v_unit_cost := case when v_base_quantity > 0 then round(p_purchase_total / v_base_quantity) else 0 end;

  insert into public.supplier_deliveries(maquis_id,supplier_id,delivery_date,reference,notes,goods_total,recorded_by)
  values(p_maquis_id,p_supplier_id,coalesce(p_delivery_date,current_date),nullif(btrim(p_reference),''),nullif(btrim(p_notes),''),p_purchase_total,v_user_id)
  returning id into v_delivery_id;

  insert into public.supplier_delivery_items(maquis_id,delivery_id,product_id,packaging_id,product_name,packaging_name,
    package_quantity,units_per_package,base_quantity,purchase_total,empty_bottles_returned)
  values(p_maquis_id,v_delivery_id,p_product_id,p_packaging_id,v_product.name,v_packaging.name,
    p_package_quantity,v_packaging.units_per_package,v_base_quantity,p_purchase_total,p_empty_bottles_returned);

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
      empty_quantity,full_units_received,return_mode,notes,recorded_by)
    values(p_maquis_id,p_supplier_id,p_product_id,v_delivery_id,coalesce(p_delivery_date,current_date),
      p_empty_bottles_returned,v_base_quantity,'exchange','Bouteilles remises lors du ravitaillement',v_user_id);
  end if;
  if p_deposit_paid > 0 then
    insert into public.supplier_deposit_movements(maquis_id,supplier_id,delivery_id,movement_type,amount,notes,recorded_by)
    values(p_maquis_id,p_supplier_id,v_delivery_id,'paid',p_deposit_paid,'Consigne payée à la livraison',v_user_id);
  end if;
  if p_deposit_recovered > 0 then
    insert into public.supplier_deposit_movements(maquis_id,supplier_id,delivery_id,movement_type,amount,notes,recorded_by)
    values(p_maquis_id,p_supplier_id,v_delivery_id,
      case when p_empty_bottles_returned > 0 then 'recovered_exchange' else 'recovered_credit' end,
      p_deposit_recovered,'Consigne récupérée ou créditée lors de la livraison',v_user_id);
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
  v_deposit_balance numeric := 0;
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

  -- Même verrou que save_beverage_delivery : les deux opérations sont sérialisées.
  perform 1 from public.suppliers
   where id=p_supplier_id and maquis_id=p_maquis_id
   for update;
  if not found then raise exception 'Fournisseur introuvable ou désactivé'; end if;

  select * into v_product from public.products
   where id=p_product_id and maquis_id=p_maquis_id and is_beverage=true and container_type='returnable'
   for update;
  if not found then raise exception 'Boisson en bouteilles consignées introuvable'; end if;
  select coalesce(empty_quantity,0) into v_balance from public.beverage_container_balances
   where maquis_id=p_maquis_id and product_id=p_product_id for update;
  if p_empty_quantity > coalesce(v_balance,0) then raise exception 'Vous ne possédez pas autant de bouteilles vides'; end if;

  select coalesce(sum(case when movement_type='paid' then amount else -amount end),0)
    into v_deposit_balance
    from public.supplier_deposit_movements
   where maquis_id=p_maquis_id and supplier_id=p_supplier_id;
  if p_deposit_recovered > v_deposit_balance then
    raise exception 'La consigne récupérée dépasse le solde de consigne versé à ce fournisseur';
  end if;

  insert into public.supplier_container_returns(maquis_id,supplier_id,product_id,return_date,empty_quantity,
    full_units_received,return_mode,notes,recorded_by)
  values(p_maquis_id,p_supplier_id,p_product_id,current_date,p_empty_quantity,p_full_units_received,
    p_return_mode,nullif(btrim(p_notes),''),v_user_id)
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

revoke all on function public.save_beverage_delivery(uuid,uuid,date,text,text,uuid,uuid,numeric,numeric,numeric,numeric,numeric) from public, anon;
grant execute on function public.save_beverage_delivery(uuid,uuid,date,text,text,uuid,uuid,numeric,numeric,numeric,numeric,numeric) to authenticated;
revoke all on function public.record_supplier_container_return(uuid,uuid,uuid,numeric,numeric,text,numeric,text) from public, anon;
grant execute on function public.record_supplier_container_return(uuid,uuid,uuid,numeric,numeric,text,numeric,text) to authenticated;
