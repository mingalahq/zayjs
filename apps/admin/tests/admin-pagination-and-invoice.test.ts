import type { OrderDTO } from "@zay/types";
import { useDisclosure as uiUseDisclosure } from "@zay/ui";
import { describe, expect, it } from "vitest";
import {
  getInvoiceNumber,
  getOrderAddressLines,
} from "../src/features/orders/lib/invoice-utils";
import { clampPaginationOffset, DEFAULT_PAGE_SIZE } from "../src/shared/constants/pagination";
import { useDisclosure as adminUseDisclosure } from "../src/shared/hooks/useDisclosure";

describe("admin pagination helpers", () => {
  it("exports a positive default page size", () => {
    expect(DEFAULT_PAGE_SIZE).toBe(20);
  });

  it("clamps offsets safely for empty, negative, and out-of-range totals", () => {
    expect(clampPaginationOffset(20, 0, 20)).toBe(0);
    expect(clampPaginationOffset(-10, 50, 20)).toBe(0);
    expect(clampPaginationOffset(0, 50, 20)).toBe(0);
    expect(clampPaginationOffset(20, 50, 20)).toBe(20);
    expect(clampPaginationOffset(40, 50, 20)).toBe(40);
    expect(clampPaginationOffset(60, 50, 20)).toBe(40);
    expect(clampPaginationOffset(40, 40, 20)).toBe(20);
    expect(clampPaginationOffset(20, 15, 20)).toBe(0);
  });
});

describe("order invoice utilities", () => {
  it("formats invoice numbers from displayId", () => {
    expect(getInvoiceNumber(7)).toBe("INV-0007");
    expect(getInvoiceNumber(1234)).toBe("INV-1234");
  });

  it("formats full and partial shipping addresses cleanly", () => {
    const fullOrder = {
      shippingAddress: {
        firstName: "Kyaw",
        lastName: "Zaw",
        address1: "100 Commerce Way",
        address2: "Suite 4B",
        city: "Yangon",
        province: "Yangon",
        postalCode: "11041",
        countryCode: "mm",
        phone: "+95 912345678",
      },
    } as OrderDTO;

    expect(getOrderAddressLines(fullOrder)).toEqual([
      "Kyaw Zaw",
      "100 Commerce Way",
      "Suite 4B",
      "Yangon, Yangon, 11041",
      "MM",
      "+95 912345678",
    ]);

    const emptyOrder = { shippingAddress: null } as OrderDTO;
    expect(getOrderAddressLines(emptyOrder)).toEqual([]);
  });
});

describe("shared useDisclosure re-export", () => {
  it("re-exports the canonical @zay/ui useDisclosure hook", () => {
    expect(adminUseDisclosure).toBe(uiUseDisclosure);
  });
});
