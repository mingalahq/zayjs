import { InsufficientInventoryError } from "@zay/db";
import {
  type CustomerDTO,
  type InventoryItemDTO,
  type ReservationItemDTO,
  type StockLocationDTO,
  WorkflowExecutionError,
} from "@zay/types";
import { describe, expect, it } from "vitest";
import { createReserveInventoryStep } from "../src/modules/inventory/inventory-service.js";
import { createStep, createWorkflow } from "#workflow/builders";
import { createTestZayKernel } from "./helpers/test-db.js";

function createTestKernel() {
  return createTestZayKernel(
    {},
    {
      silentNotifications: true,
      authMiddleware: async (c, next) => {
        const role = c.req.header("x-zay-role");

        if (role) {
          c.set("principal", { id: "usr_admin", roles: [role] });
        }

        const customerEmail = c.req.header("x-zay-customer-email");

        if (customerEmail) {
          c.set("authUser", {
            id: `auth_${customerEmail}`,
            email: customerEmail,
            name: "Store Buyer",
            role: "customer",
          });
        }

        await next();
      },
    },
  );
}

describe("Inventory & Customers (Stock Locations, Reservations, Customers)", () => {
  it("manages stock locations, links to sales channels, and enforces oversell-proof reservation holds", async () => {
    const kernel = await createTestKernel();

    const channel = await kernel.modules.salesChannel.create({ name: "Web", isDefault: true });

    // Create warehouse via admin API
    const locRes = await kernel.app.request("/admin/stock-locations", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "fulfillment_staff" },
      body: JSON.stringify({
        name: "Yangon Hub",
        address: { address1: "123 Pyay Rd", city: "Yangon", countryCode: "mm" },
      }),
    });
    expect(locRes.status).toBe(201);
    const {
      data: { stock_location },
    } = (await locRes.json()) as { data: { stock_location: StockLocationDTO } };

    // Link warehouse to sales channel
    const linkRes = await kernel.app.request(
      `/admin/stock-locations/${stock_location.id}/sales-channels`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-zay-role": "fulfillment_staff" },
        body: JSON.stringify({ add: [channel.id] }),
      },
    );
    expect(linkRes.status).toBe(200);

    // Create inventory item + set stocked=10
    const invRes = await kernel.app.request("/admin/inventory-items", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "fulfillment_staff" },
      body: JSON.stringify({ sku: "TEE-M", title: "Tee M" }),
    });
    expect(invRes.status).toBe(201);
    const {
      data: { inventory_item },
    } = (await invRes.json()) as { data: { inventory_item: InventoryItemDTO } };

    await kernel.modules.inventory.upsertLevel(inventory_item.id, {
      locationId: stock_location.id,
      stockedQuantity: 10,
    });

    // Reserve 7 -> succeeds, available = 3
    const res1 = await kernel.app.request("/admin/reservations", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "fulfillment_staff" },
      body: JSON.stringify({
        inventoryItemId: inventory_item.id,
        locationId: stock_location.id,
        quantity: 7,
      }),
    });
    expect(res1.status).toBe(201);
    const {
      data: { reservation },
    } = (await res1.json()) as { data: { reservation: ReservationItemDTO } };

    // Attempt to reserve 5 more -> 409 Conflict (only 3 available!)
    const oversell = await kernel.app.request("/admin/reservations", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "fulfillment_staff" },
      body: JSON.stringify({
        inventoryItemId: inventory_item.id,
        locationId: stock_location.id,
        quantity: 5,
      }),
    });
    expect(oversell.status).toBe(409);

    // Release reservation -> available back to 10
    const delRes = await kernel.app.request(`/admin/reservations/${reservation.id}`, {
      method: "DELETE",
      headers: { "x-zay-role": "fulfillment_staff" },
    });
    expect(delRes.status).toBe(200);

    const updatedItem = await kernel.modules.inventory.retrieveItem(inventory_item.id);
    expect(updatedItem?.levels[0]?.availableQuantity).toBe(10);
    expect(updatedItem?.levels[0]?.reservedQuantity).toBe(0);

    await kernel.shutdown();
  });

  it("keeps on-hand stock when a level update only sets incoming stock", async () => {
    const kernel = await createTestKernel();
    const loc = await kernel.modules.stockLocation.create({ name: "WH-INCOMING" });
    const item = await kernel.modules.inventory.createItem({ sku: "CAP-INCOMING" });
    const update = (body: Record<string, unknown>) =>
      kernel.app.request(`/admin/inventory-items/${item.id}/location-levels`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-zay-role": "fulfillment_staff" },
        body: JSON.stringify({ locationId: loc.id, ...body }),
      });

    expect((await update({ stockedQuantity: 12 })).status).toBe(201);
    expect((await update({ incomingQuantity: 30 })).status).toBe(201);

    const updated = await kernel.modules.inventory.retrieveItem(item.id);
    expect(updated?.levels[0]).toMatchObject({ stockedQuantity: 12, incomingQuantity: 30 });

    await kernel.shutdown();
  });

  it("rolls back inventory reservations automatically via createReserveInventoryStep when checkout fails", async () => {
    const kernel = await createTestKernel();

    const loc = await kernel.modules.stockLocation.create({ name: "WH-1" });
    const item = await kernel.modules.inventory.createItem({ sku: "CAP-BLK" });
    await kernel.modules.inventory.upsertLevel(item.id, {
      locationId: loc.id,
      stockedQuantity: 5,
    });

    const reserveStep = createReserveInventoryStep(kernel.modules.inventory);
    const failPaymentStep = createStep("fail-payment", async () => {
      throw new Error("Card declined");
    });

    const wf = createWorkflow("checkout-rollback-test", async (_input: null, helper) => {
      await helper.runStep(reserveStep, [
        { inventoryItemId: item.id, locationId: loc.id, quantity: 4 },
      ]);
      await helper.runStep(failPaymentStep, undefined);

      return "ok";
    });

    await expect(kernel.workflows.execute(wf, null)).rejects.toBeInstanceOf(WorkflowExecutionError);

    // Reserved stock MUST be rolled back to 0!
    const after = await kernel.modules.inventory.retrieveItem(item.id);
    expect(after?.levels[0]?.reservedQuantity).toBe(0);
    expect(after?.levels[0]?.availableQuantity).toBe(5);

    // Also verify InsufficientInventoryError directly
    await expect(
      kernel.modules.inventory.createReservation({
        inventoryItemId: item.id,
        locationId: loc.id,
        quantity: 99,
      }),
    ).rejects.toBeInstanceOf(InsufficientInventoryError);

    await kernel.shutdown();
  });

  it("supports Customer & Address CRUD for /admin/customers and authenticated /store/customers/me", async () => {
    const kernel = await createTestKernel();

    // Unauthenticated /store/customers/me -> 401
    const unauth = await kernel.app.request("/store/customers/me");
    expect(unauth.status).toBe(401);

    // Authenticated customer auto-provisions customer profile + adds default address
    const meRes = await kernel.app.request("/store/customers/me", {
      headers: { "x-zay-customer-email": "alice@example.com" },
    });
    expect(meRes.status).toBe(200);
    const {
      data: { customer },
    } = (await meRes.json()) as { data: { customer: CustomerDTO } };
    expect(customer.email).toBe("alice@example.com");
    expect(customer.hasAccount).toBe(true);

    const addrRes = await kernel.app.request("/store/customers/me/addresses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-zay-customer-email": "alice@example.com",
      },
      body: JSON.stringify({
        addressName: "Home",
        isDefaultShipping: true,
        address1: "42 Orchard Rd",
        city: "Singapore",
        countryCode: "sg",
      }),
    });
    expect(addrRes.status).toBe(201);

    // Admin viewer can list customers, cannot create
    const viewerList = await kernel.app.request("/admin/customers", {
      headers: { "x-zay-role": "viewer" },
    });
    expect(viewerList.status).toBe(200);
    const { data: listBody } = (await viewerList.json()) as {
      data: { customers: CustomerDTO[]; count: number };
    };
    expect(listBody.count).toBe(1);
    expect(listBody.customers[0]?.addresses).toHaveLength(1);

    const viewerDenied = await kernel.app.request("/admin/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "viewer" },
      body: JSON.stringify({ email: "bob@example.com" }),
    });
    expect(viewerDenied.status).toBe(403);

    await kernel.shutdown();
  });
});
