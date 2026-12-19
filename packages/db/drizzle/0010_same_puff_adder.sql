DROP INDEX "idx_tax_region_country";--> statement-breakpoint
CREATE INDEX "idx_product_category_product_cat" ON "product_category_product" USING btree ("product_category_id");--> statement-breakpoint
CREATE INDEX "idx_product_type" ON "product" USING btree ("type_id");--> statement-breakpoint
CREATE INDEX "idx_product_created_at" ON "product" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_product_updated_at" ON "product" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "idx_reservation_item_inv_loc" ON "reservation_item" USING btree ("inventory_item_id","location_id");--> statement-breakpoint
CREATE INDEX "idx_customer_created_at" ON "customer" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_customer_updated_at" ON "customer" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "idx_auth_account_user" ON "auth_account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_auth_account_provider" ON "auth_account" USING btree ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "idx_auth_session_user" ON "auth_session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_auth_session_expires" ON "auth_session" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_auth_verification_identifier" ON "auth_verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "idx_customer_auth_account_user" ON "customer_auth_account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_customer_auth_account_provider" ON "customer_auth_account" USING btree ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "idx_customer_auth_session_user" ON "customer_auth_session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_customer_auth_session_expires" ON "customer_auth_session" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_customer_auth_verification_identifier" ON "customer_auth_verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "idx_cart_line_item_cart_variant" ON "cart_line_item" USING btree ("cart_id","variant_id");--> statement-breakpoint
CREATE INDEX "idx_payment_external_tx" ON "payment" USING btree ("external_transaction_id");--> statement-breakpoint
CREATE INDEX "idx_fulfillment_status" ON "fulfillment" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_fulfillment_location" ON "fulfillment" USING btree ("location_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_tax_region_country_default" ON "tax_region" USING btree ("country_code") WHERE "tax_region"."province_code" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_order_display_id" ON "order" USING btree ("display_id");--> statement-breakpoint
CREATE INDEX "idx_order_region" ON "order" USING btree ("region_id");--> statement-breakpoint
CREATE INDEX "idx_order_sales_channel" ON "order" USING btree ("sales_channel_id");--> statement-breakpoint
CREATE INDEX "idx_order_created_at" ON "order" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_order_updated_at" ON "order" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "idx_event_outbox_created_at" ON "event_outbox" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_workflow_exec_created_at" ON "workflow_execution" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_workflow_exec_status_heartbeat" ON "workflow_execution" USING btree ("status","last_heartbeat_at");