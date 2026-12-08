-- Preserve operational and financial history.
-- Deletion of orders, order items, payments, stock movements, expenses,
-- and products is intentionally disabled for authenticated users.
-- Products should be deactivated through the active flag instead.

DROP POLICY IF EXISTS orders_delete_access ON public.orders;
DROP POLICY IF EXISTS order_items_delete_access ON public.order_items;
DROP POLICY IF EXISTS payments_delete_access ON public.payments;
DROP POLICY IF EXISTS stock_movements_delete_access ON public.stock_movements;
DROP POLICY IF EXISTS expenses_delete_access ON public.expenses;
DROP POLICY IF EXISTS products_delete_access ON public.products;
