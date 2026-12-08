-- Autoriser le retour des bouteilles et le règlement d'une consigne auprès d'un ancien fournisseur désactivé.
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
  perform 1 from public.suppliers where id=p_supplier_id and maquis_id=p_maquis_id;
  if not found then raise exception 'Fournisseur introuvable ou désactivé'; end if;
  select * into v_product from public.products
   where id=p_product_id and maquis_id=p_maquis_id and active=true and is_beverage=true and container_type='returnable'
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
revoke all on function public.record_supplier_container_return(uuid,uuid,uuid,numeric,numeric,text,numeric,text) from public, anon;
grant execute on function public.record_supplier_container_return(uuid,uuid,uuid,numeric,numeric,text,numeric,text) to authenticated;
