CREATE TABLE "inventory_shipment_commitment" (
	"shipment_id" text PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'committed' NOT NULL,
	"records" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inventory_level" ADD CONSTRAINT "ck_inventory_level_stocked_non_negative" CHECK ("inventory_level"."stocked_quantity" >= 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "inventory_level" ADD CONSTRAINT "ck_inventory_level_reserved_non_negative" CHECK ("inventory_level"."reserved_quantity" >= 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "inventory_level" ADD CONSTRAINT "ck_inventory_level_incoming_non_negative" CHECK ("inventory_level"."incoming_quantity" >= 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "reservation_item" ADD CONSTRAINT "ck_reservation_item_quantity_positive" CHECK ("reservation_item"."quantity" > 0) NOT VALID;