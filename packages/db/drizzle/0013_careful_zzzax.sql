DROP INDEX IF EXISTS "idx_cart_line_item_cart_variant";--> statement-breakpoint
WITH ranked AS (
  SELECT
    id,
    cart_id,
    variant_id,
    SUM(quantity) OVER (PARTITION BY cart_id, variant_id) AS total_qty,
    ROW_NUMBER() OVER (PARTITION BY cart_id, variant_id ORDER BY created_at ASC, id ASC) AS rn
  FROM "cart_line_item"
)
UPDATE "cart_line_item" AS target
SET quantity = ranked.total_qty
FROM ranked
WHERE target.id = ranked.id AND ranked.rn = 1 AND target.quantity <> ranked.total_qty;--> statement-breakpoint
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (PARTITION BY cart_id, variant_id ORDER BY created_at ASC, id ASC) AS rn
  FROM "cart_line_item"
)
DELETE FROM "cart_line_item"
WHERE id IN (SELECT id FROM ranked WHERE rn > 1);--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "ip_address" text;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "user_agent" text;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_cart_line_item_cart_variant" ON "cart_line_item" USING btree ("cart_id","variant_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_order_lower_email" ON "order" (lower("email")) WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE OR REPLACE FUNCTION zay_prevent_audit_log_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_audit_log_immutable ON "audit_log";--> statement-breakpoint
CREATE TRIGGER trg_audit_log_immutable
BEFORE UPDATE OR DELETE ON "audit_log"
FOR EACH ROW EXECUTE FUNCTION zay_prevent_audit_log_mutation();
