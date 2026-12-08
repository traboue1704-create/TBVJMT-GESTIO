-- Validation des quantités, montants et paiements
-- Les quantités fractionnaires sont réservées aux unités de mesure reconnues.
-- Les montants FCFA sont enregistrés en nombres entiers.

do $body$
begin
  if not exists (select 1 from pg_constraint where conname='products_stock_quantity_nonnegative') then
    alter table public.products add constraint products_stock_quantity_nonnegative check (stock_quantity >= 0);
  end if;
end $body$;

do $body$
begin
  if not exists (select 1 from pg_constraint where conname='products_sale_price_positive') then
    alter table public.products add constraint products_sale_price_positive check (sale_price > 0);
  end if;
  if not exists (select 1 from pg_constraint where conname='products_sale_price_whole_fcfa') then
    alter table public.products add constraint products_sale_price_whole_fcfa check (sale_price = trunc(sale_price));
  end if;
  if not exists (select 1 from pg_constraint where conname='products_cost_price_whole_fcfa') then
    alter table public.products add constraint products_cost_price_whole_fcfa check (cost_price = trunc(cost_price));
  end if;
  if not exists (select 1 from pg_constraint where conname='expenses_amount_whole_fcfa') then
    alter table public.expenses add constraint expenses_amount_whole_fcfa check (amount = trunc(amount));
  end if;
  if not exists (select 1 from pg_constraint where conname='payments_amount_whole_fcfa') then
    alter table public.payments add constraint payments_amount_whole_fcfa check (amount = trunc(amount));
  end if;
  if not exists (select 1 from pg_constraint where conname='orders_discount_whole_fcfa') then
    alter table public.orders add constraint orders_discount_whole_fcfa check (discount = trunc(discount));
  end if;
  if not exists (select 1 from pg_constraint where conname='orders_subtotal_whole_fcfa') then
    alter table public.orders add constraint orders_subtotal_whole_fcfa check (subtotal = trunc(subtotal));
  end if;
  if not exists (select 1 from pg_constraint where conname='orders_total_whole_fcfa') then
    alter table public.orders add constraint orders_total_whole_fcfa check (total = trunc(total));
  end if;
  if not exists (select 1 from pg_constraint where conname='order_items_unit_price_whole_fcfa') then
    alter table public.order_items add constraint order_items_unit_price_whole_fcfa check (unit_price = trunc(unit_price));
  end if;
  if not exists (select 1 from pg_constraint where conname='order_items_line_total_whole_fcfa') then
    alter table public.order_items add constraint order_items_line_total_whole_fcfa check (line_total = trunc(line_total));
  end if;
  if not exists (select 1 from pg_constraint where conname='stock_movements_unit_cost_whole_fcfa') then
    alter table public.stock_movements add constraint stock_movements_unit_cost_whole_fcfa check (unit_cost = trunc(unit_cost));
  end if;
end $body$;

create or replace function public.validate_product_quantities()
returns trigger
language plpgsql
set search_path = ''
as $fn$
declare
  v_unit text := lower(btrim(new.unit));
begin
  if new.stock_quantity is null or new.stock_quantity < 0 then
    raise exception 'La quantité en stock doit être positive ou nulle';
  end if;
  if new.low_stock_threshold is null or new.low_stock_threshold < 0 then
    raise exception 'Le seuil d’alerte doit être positif ou nul';
  end if;
  if v_unit not in ('kg','g','gramme','grammes','l','litre','litres','ml','cl','m','metre','mètre')
     and (new.stock_quantity <> trunc(new.stock_quantity)
       or new.low_stock_threshold <> trunc(new.low_stock_threshold)) then
    raise exception 'Cette unité nécessite des quantités entières';
  end if;
  return new;
end;
$fn$;

drop trigger if exists products_validate_quantities on public.products;
create trigger products_validate_quantities
before insert or update of stock_quantity, low_stock_threshold, unit
on public.products
for each row execute function public.validate_product_quantities();

create or replace function public.enforce_payment_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_user_id uuid := auth.uid();
  v_total numeric;
  v_status text;
  v_already_paid numeric;
begin
  if v_user_id is null then
    raise exception 'Connexion obligatoire';
  end if;
  if not private.has_maquis_access(new.maquis_id, array['manager','cashier']::text[]) then
    raise exception 'Accès refusé';
  end if;
  if new.amount is null or new.amount <= 0 or new.amount <> trunc(new.amount) then
    raise exception 'Le paiement doit être un montant positif en FCFA, sans décimales';
  end if;

  select total, status
    into v_total, v_status
    from public.orders
   where id = new.order_id
     and maquis_id = new.maquis_id
   for update;

  if not found then
    raise exception 'Commande introuvable';
  end if;
  if v_status = 'cancelled' then
    raise exception 'Impossible d’enregistrer un paiement sur une commande annulée';
  end if;

  select coalesce(sum(amount), 0)
    into v_already_paid
    from public.payments
   where order_id = new.order_id
     and maquis_id = new.maquis_id
     and id <> new.id;

  if v_already_paid + new.amount > v_total then
    raise exception 'Paiement refusé : le montant dépasse le reste à payer';
  end if;

  return new;
end;
$fn$;

revoke all on function public.enforce_payment_limit() from public, anon, authenticated;

drop trigger if exists payments_enforce_total on public.payments;
create trigger payments_enforce_total
before insert or update of amount, order_id, maquis_id
on public.payments
for each row execute function public.enforce_payment_limit();

create or replace function public.create_maquis_order(
  p_maquis_id uuid,
  p_items jsonb,
  p_order_type text default 'dine_in',
  p_table_id uuid default null,
  p_customer_name text default null,
  p_customer_phone text default null,
  p_notes text default null,
  p_discount numeric default 0
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_order_id uuid;
  v_order_number bigint;
  v_subtotal numeric := 0;
  v_total numeric := 0;
  v_item jsonb;
  v_product public.products%rowtype;
  v_qty numeric;
  v_total_qty numeric;
  v_line_total numeric;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Connexion obligatoire'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La commande doit contenir au moins un article';
  end if;
  if not private.has_maquis_access(p_maquis_id, array['manager','server','cashier']) then
    raise exception 'Accès refusé ou abonnement expiré';
  end if;
  if p_order_type is null or p_order_type not in ('dine_in','takeaway','delivery') then
    raise exception 'Type de commande invalide';
  end if;
  if p_discount is null or p_discount < 0 or p_discount <> trunc(p_discount) then
    raise exception 'La remise doit être un montant positif ou nul en FCFA, sans décimales';
  end if;

  perform 1 from public.maquis where id=p_maquis_id for update;
  if not found then raise exception 'Maquis introuvable'; end if;

  if p_table_id is not null then
    if p_order_type <> 'dine_in' then raise exception 'Une table ne peut être associée qu’à une commande sur place'; end if;
    perform 1 from public.restaurant_tables
      where id=p_table_id and maquis_id=p_maquis_id and status='available'
      for update;
    if not found then raise exception 'Cette table est indisponible'; end if;
  end if;

  select coalesce(max(order_number),0)+1 into v_order_number
  from public.orders where maquis_id=p_maquis_id;
  v_order_id := gen_random_uuid();

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    if (v_item->>'product_id') is null then raise exception 'Produit manquant'; end if;
    v_qty := (v_item->>'quantity')::numeric;
    if v_qty <= 0 then raise exception 'Quantité invalide'; end if;
    select * into v_product from public.products
      where id=(v_item->>'product_id')::uuid and maquis_id=p_maquis_id and active=true
      for update;
    if not found then raise exception 'Un produit est introuvable ou inactif'; end if;
    if lower(btrim(v_product.unit)) not in ('kg','g','gramme','grammes','l','litre','litres','ml','cl','m','metre','mètre')
       and v_qty <> trunc(v_qty) then
      raise exception 'La quantité du produit % doit être un nombre entier pour cette unité', v_product.name;
    end if;
    select sum((value->>'quantity')::numeric) into v_total_qty
      from jsonb_array_elements(p_items)
      where value->>'product_id'=v_product.id::text;
    if v_product.track_stock and v_product.stock_quantity < v_total_qty then
      raise exception 'Stock insuffisant pour : %', v_product.name;
    end if;
    v_line_total := round(v_qty * v_product.sale_price);
    v_subtotal := v_subtotal + v_line_total;
  end loop;

  if p_discount > v_subtotal then raise exception 'La remise dépasse le montant de la commande'; end if;
  v_total := v_subtotal - p_discount;

  insert into public.orders (
    id, maquis_id, table_id, created_by, order_number, order_type, status,
    customer_name, customer_phone, notes, subtotal, discount, total
  ) values (
    v_order_id, p_maquis_id, p_table_id, v_user_id, v_order_number, p_order_type, 'pending',
    nullif(btrim(p_customer_name),''), nullif(btrim(p_customer_phone),''), nullif(btrim(p_notes),''), v_subtotal, p_discount, v_total
  );

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'quantity')::numeric;
    select * into v_product from public.products
      where id=(v_item->>'product_id')::uuid and maquis_id=p_maquis_id and active=true
      for update;
    v_line_total := round(v_qty * v_product.sale_price);
    insert into public.order_items (
      maquis_id, order_id, product_id, product_name, quantity, unit_price, line_total, notes
    ) values (
      p_maquis_id, v_order_id, v_product.id, v_product.name, v_qty, v_product.sale_price,
      v_line_total, nullif(btrim(v_item->>'notes'),'')
    );
    if v_product.track_stock then
      update public.products set stock_quantity=stock_quantity-v_qty, updated_at=now()
      where id=v_product.id and maquis_id=p_maquis_id;
      insert into public.stock_movements (
        maquis_id, product_id, movement_type, quantity, unit_cost, reason, recorded_by
      ) values (
        p_maquis_id, v_product.id, 'sale', v_qty, v_product.cost_price,
        'Vente commande #' || v_order_number, v_user_id
      );
    end if;
  end loop;

  if p_table_id is not null then
    update public.restaurant_tables set status='occupied'
    where id=p_table_id and maquis_id=p_maquis_id;
  end if;
  return v_order_id;
end;
$function$;

create or replace function public.record_stock_movement(
  p_maquis_id uuid,
  p_product_id uuid,
  p_movement_type text,
  p_quantity numeric,
  p_unit_cost numeric default 0,
  p_reason text default null
)
returns uuid
language plpgsql
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_product public.products%rowtype;
  v_movement_id uuid;
  v_recorded_quantity numeric;
  v_new_stock numeric;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if v_user_id is null then raise exception 'Connexion obligatoire'; end if;
  if p_movement_type not in ('in', 'out', 'adjustment') then
    raise exception 'Type de mouvement invalide';
  end if;
  if p_quantity is null or p_quantity < 0
     or (p_movement_type <> 'adjustment' and p_quantity = 0) then
    raise exception 'Quantité invalide';
  end if;
  if p_unit_cost is null or p_unit_cost < 0 or p_unit_cost <> trunc(p_unit_cost) then
    raise exception 'Le coût unitaire doit être un montant positif ou nul en FCFA, sans décimales';
  end if;
  if not private.has_maquis_access(
    p_maquis_id,
    array['manager', 'stock_manager']::text[]
  ) then
    raise exception 'Accès refusé';
  end if;

  select * into v_product
    from public.products
   where id = p_product_id
     and maquis_id = p_maquis_id
     and active = true
   for update;
  if not found then raise exception 'Produit introuvable ou inactif'; end if;

  if not v_product.track_stock then
    raise exception 'Le suivi de stock est désactivé pour ce produit';
  end if;
  if lower(btrim(v_product.unit)) not in ('kg','g','gramme','grammes','l','litre','litres','ml','cl','m','metre','mètre')
     and p_quantity <> trunc(p_quantity) then
    raise exception 'La quantité doit être un nombre entier pour cette unité';
  end if;

  if p_movement_type = 'in' then
    v_recorded_quantity := p_quantity;
    v_new_stock := v_product.stock_quantity + p_quantity;
  elsif p_movement_type = 'out' then
    if p_quantity > v_product.stock_quantity then
      raise exception 'Stock insuffisant. Disponible : %', v_product.stock_quantity;
    end if;
    v_recorded_quantity := p_quantity;
    v_new_stock := v_product.stock_quantity - p_quantity;
  else
    v_new_stock := p_quantity;
    v_recorded_quantity := abs(v_new_stock - v_product.stock_quantity);
    if v_recorded_quantity = 0 then
      raise exception 'Le stock réel est identique au stock enregistré';
    end if;
    v_reason := concat(
      'Inventaire : stock corrigé à ',
      p_quantity,
      case when v_reason is null then '' else ' — ' || v_reason end
    );
  end if;

  update public.products
     set stock_quantity = v_new_stock,
         updated_at = now()
   where id = p_product_id
     and maquis_id = p_maquis_id;

  insert into public.stock_movements (
    maquis_id, product_id, movement_type, quantity, unit_cost, reason, recorded_by
  ) values (
    p_maquis_id, p_product_id, p_movement_type, v_recorded_quantity,
    p_unit_cost, v_reason, v_user_id
  )
  returning id into v_movement_id;

  return v_movement_id;
end;
$function$;
