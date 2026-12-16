import { useDisclosure as uiUseDisclosure } from "@zay/ui";
import { describe, expect, it } from "vitest";
import { ORDERS_PAGE_SIZE, PRODUCTS_PAGE_SIZE } from "../src/shared/constants/pagination";
import { useDisclosure as storefrontUseDisclosure } from "../src/shared/hooks/useDisclosure";
import { formatAddressLines, formatStorePrice, getInitials } from "../src/shared/lib/format";

describe("storefront shared formatters", () => {
  it("computes initials for multi-word and single-word product titles", () => {
    expect(getInitials("Studio Canvas Tote")).toBe("SC");
    expect(getInitials("Hoodie")).toBe("HO");
    expect(getInitials("  Classic Tee  ")).toBe("CT");
  });

  it("formats full, partial, and empty addresses cleanly", () => {
    expect(
      formatAddressLines({
        firstName: "Su",
        lastName: "Myat",
        address1: "42 Strand Road",
        address2: "Floor 3",
        city: "Yangon",
        province: "Yangon",
        postalCode: "11181",
        countryCode: "mm",
        phone: "+95 99999999",
      }),
    ).toEqual([
      "Su Myat",
      "42 Strand Road",
      "Floor 3",
      "Yangon, Yangon, 11181",
      "MM",
      "+95 99999999",
    ]);

    expect(formatAddressLines({ address1: "100 Main St", city: "Bangkok" })).toEqual([
      "100 Main St",
      "Bangkok",
    ]);
    expect(formatAddressLines(null)).toEqual([]);
    expect(formatAddressLines(undefined)).toEqual([]);
  });

  it("formats store prices across decimal and zero-decimal currencies", () => {
    expect(formatStorePrice(4935, "usd")).toContain("49.35");
    expect(formatStorePrice(68000, "mmk")).toContain("68,000");
  });
});

describe("storefront pagination & disclosure parity", () => {
  it("exports positive pagination constants", () => {
    expect(PRODUCTS_PAGE_SIZE).toBe(12);
    expect(ORDERS_PAGE_SIZE).toBe(10);
  });

  it("re-exports canonical @zay/ui useDisclosure hook", () => {
    expect(storefrontUseDisclosure).toBe(uiUseDisclosure);
  });
});
