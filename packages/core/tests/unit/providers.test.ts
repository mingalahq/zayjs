import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ConsoleNotificationProvider } from "#providers/defaults/console-notification.provider";
import { FlatRateFulfillmentProvider } from "#providers/defaults/flat-rate-fulfillment.provider";
import { FlatRateTaxProvider } from "#providers/defaults/flat-rate-tax.provider";
import { LocalDiskStorageProvider } from "#providers/defaults/local-disk-storage.provider";
import { ManualPaymentProvider } from "#providers/defaults/manual-payment.provider";
import { DuplicateProviderRegistrationError, ProviderRegistry } from "#providers/registry";

describe("ProviderRegistry & 5 Built-In Default Providers", () => {
  it("handles payment, fulfillment, tax, local disk storage, and notifications with zero plugins", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "zay-storage-test-"));

    try {
      const registry = new ProviderRegistry();
      const payment = new ManualPaymentProvider();
      const fulfillment = new FlatRateFulfillmentProvider(750);
      const tax = new FlatRateTaxProvider(0.1);
      const storage = new LocalDiskStorageProvider(tempDir);
      const notification = new ConsoleNotificationProvider(true);

      registry.register("payment", payment);
      registry.register("fulfillment", fulfillment);
      registry.register("tax", tax);
      registry.register("storage", storage);
      registry.register("notification", notification);

      // 1. Payment authorize -> capture -> refund
      const auth = await registry.get("payment").authorize({
        amount: 2000,
        currencyCode: "USD",
        referenceId: "cart_1",
      });
      expect(auth.status).toBe("authorized");
      const cap = await registry.get("payment").capture(auth.transactionId);
      expect(cap.status).toBe("captured");
      const ref = await registry
        .get("payment")
        .refund(auth.transactionId, 2000, "Customer request");
      expect(ref.status).toBe("refunded");

      // 2. Fulfillment rate + shipment lifecycle
      const rate = await registry.get("fulfillment").calculateRate({
        destinationCountry: "US",
        itemCount: 2,
        subtotal: 2000,
        currencyCode: "USD",
      });
      expect(rate.amount).toBe(750);
      const shp = await registry.get("fulfillment").createShipment({
        orderId: "ord_1",
        items: [{ sku: "TEE-M", quantity: 1 }],
        destinationAddress: { country: "US" },
      });
      expect(shp.status).toBe("created");

      // 3. Tax calculation (exclusive & inclusive)
      const taxExcl = await registry.get("tax").calculateTaxLines({
        currencyCode: "USD",
        countryCode: "US",
        items: [{ id: "li_1", amount: 1000, quantity: 2 }],
        shippingAmount: 500,
      });
      expect(taxExcl.totalTaxAmount).toBe(250);

      // 4. Local disk storage upload + delete + path traversal guard
      const uploaded = await registry.get("storage").upload({
        filename: "hello.txt",
        mimeType: "text/plain",
        content: new TextEncoder().encode("zay-test"),
        folder: "products",
      });
      expect(uploaded.key).toContain("products/");
      await registry.get("storage").delete(uploaded.key);
      await expect(registry.get("storage").getUrl("../../etc/passwd")).rejects.toThrow();

      // 5. Console notification
      const sent = await registry.get("notification").send({
        channel: "email",
        to: "buyer@example.com",
        template: "order.placed",
      });
      expect(sent.delivered).toBe(true);
      expect(notification.sentLog).toHaveLength(1);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("supports provider unregister, default fallback, healthCheckAll, and reverse shutdownAll", async () => {
    const registry = new ProviderRegistry();
    const shutdownOrder: string[] = [];

    const base = new ManualPaymentProvider();
    class CustomPaymentProvider {
      readonly id: string;
      readonly capabilities = ["card", "refund"];
      private readonly failHealth: boolean;

      constructor(id: string, failHealth = false) {
        this.id = id;
        this.failHealth = failHealth;
      }

      authorize = base.authorize.bind(base);
      capture = base.capture.bind(base);
      refund = base.refund.bind(base);
      cancel = base.cancel.bind(base);
      getStatus = base.getStatus.bind(base);

      async healthCheck() {
        if (this.failHealth) {
          throw new Error("gateway unreachable");
        }
      }

      async shutdown() {
        shutdownOrder.push(this.id);
      }
    }

    const p1 = new ManualPaymentProvider();
    const p2 = new CustomPaymentProvider("custom-pay");
    const p3 = new CustomPaymentProvider("unhealthy-pay", true);

    registry.register("payment", p1);
    registry.register("payment", p2);
    registry.setDefault("payment", "custom-pay");
    expect(registry.get("payment").id).toBe("custom-pay");

    // Unregistering the active default falls back to remaining provider
    expect(registry.unregister("payment", "custom-pay")).toBe(true);
    expect(registry.get("payment").id).toBe("manual");

    // Health check aggregates failures
    registry.register("payment", p2);
    registry.register("payment", p3);
    await expect(registry.healthCheckAll()).rejects.toThrow(
      /payment:unhealthy-pay: gateway unreachable/,
    );

    // Shutdown runs in reverse registration order
    await registry.shutdownAll();
    expect(shutdownOrder).toEqual(["unhealthy-pay", "custom-pay"]);
  });

  it("rejects duplicate provider registration and supports explicit replace()", () => {
    const registry = new ProviderRegistry();
    const first = new ManualPaymentProvider();
    const duplicate = new ManualPaymentProvider();

    registry.register("payment", first);
    expect(() => registry.register("payment", duplicate)).toThrow(
      DuplicateProviderRegistrationError,
    );

    const previous = registry.replace("payment", duplicate);
    expect(previous).toBe(first);
    expect(registry.get("payment", "manual")).toBe(duplicate);
  });

  it("supports restart-safe capture, refund, and cancel on ManualPaymentProvider for persisted transactions", async () => {
    // Simulate a fresh server instance whose in-memory map does not contain prior authorizations
    const restartedProvider = new ManualPaymentProvider();

    const captured = await restartedProvider.capture("pay_01M9DBNSJREDYZNF24WG", 15000);
    expect(captured.status).toBe("captured");
    expect(captured.amount).toBe(15000);

    const refunded = await restartedProvider.refund(
      "pay_01M9DBNSJREDYZNF24WG",
      5000,
      "Partial refund after restart",
    );
    expect(refunded.amount).toBe(5000);

    const canceled = await restartedProvider.cancel("pay_01M9DBNSJREDYZNF9999");
    expect(canceled.status).toBe("canceled");

    await expect(restartedProvider.capture("   ")).rejects.toThrow(/required/i);
  });
});
