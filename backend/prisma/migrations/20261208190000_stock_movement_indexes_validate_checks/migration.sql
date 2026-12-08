-- =============================================================================
-- 1) Indexes for the most frequent stock movement queries: history by product,
--    by location (source/target), by warehouse and date, and by user.
--    Postgres does not index foreign keys automatically.
-- =============================================================================
CREATE INDEX "stock_movements_product_id_created_at_idx" ON "stock_movements"("product_id", "created_at");
CREATE INDEX "stock_movements_warehouse_id_created_at_idx" ON "stock_movements"("warehouse_id", "created_at");
CREATE INDEX "stock_movements_source_location_id_idx" ON "stock_movements"("source_location_id");
CREATE INDEX "stock_movements_target_location_id_idx" ON "stock_movements"("target_location_id");
CREATE INDEX "stock_movements_user_id_created_at_idx" ON "stock_movements"("user_id", "created_at");

-- Inventory rows are looked up by location (stock per position, occupancy).
-- The unique (location_id, product_id, lot_number) already covers it.

-- =============================================================================
-- 2) Validate the CHECK constraints added as NOT VALID in
--    20261111120000_inventory_integrity_and_traceability. They already applied
--    to every new write; validating them also checks existing rows, so the
--    database guarantees the invariants for the whole table. If this fails,
--    the error names the constraint: fix those rows and rerun the deploy.
-- =============================================================================
ALTER TABLE "inventories" VALIDATE CONSTRAINT "inventories_quantity_non_negative";
ALTER TABLE "inventories" VALIDATE CONSTRAINT "inventories_reserved_non_negative";
ALTER TABLE "inventories" VALIDATE CONSTRAINT "inventories_reserved_lte_quantity";
ALTER TABLE "locations" VALIDATE CONSTRAINT "locations_capacity_non_negative";
ALTER TABLE "stock_movements" VALIDATE CONSTRAINT "stock_movements_quantity_positive";
ALTER TABLE "order_items" VALIDATE CONSTRAINT "order_items_bultos_positive";
ALTER TABLE "order_items" VALIDATE CONSTRAINT "order_items_picked_qty_range";
ALTER TABLE "order_items" VALIDATE CONSTRAINT "order_items_checked_qty_range";
