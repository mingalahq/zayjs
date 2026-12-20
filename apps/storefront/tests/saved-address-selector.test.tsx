// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CustomerAddressDTO } from "@zay/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SavedAddressSelector } from "../src/features/checkout/components/SavedAddressSelector";

const ADDRESSES: CustomerAddressDTO[] = [
  {
    id: "addr_1",
    customerId: "cus_1",
    addressName: "Home",
    firstName: "Aung",
    lastName: "Min",
    company: null,
    address1: "123 Pyay Road",
    address2: null,
    city: "Yangon",
    countryCode: "mm",
    province: "Yangon",
    postalCode: "11041",
    phone: null,
    isDefaultShipping: true,
    isDefaultBilling: false,
    metadata: null,
  },
  {
    id: "addr_2",
    customerId: "cus_1",
    addressName: "Office",
    firstName: "Aung",
    lastName: "Min",
    company: "Zay",
    address1: "456 Kabar Aye",
    address2: null,
    city: "Yangon",
    countryCode: "mm",
    province: "Yangon",
    postalCode: "11201",
    phone: null,
    isDefaultShipping: false,
    isDefaultBilling: false,
    metadata: null,
  },
];

afterEach(cleanup);

describe("Storefront SavedAddressSelector", () => {
  it("renders nothing when addresses list is empty", () => {
    const { container } = render(
      <SavedAddressSelector addresses={[]} selectedAddressId="" onSelect={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders saved addresses, marks selected via aria-pressed, and triggers onSelect", () => {
    const onSelect = vi.fn();

    render(
      <SavedAddressSelector addresses={ADDRESSES} selectedAddressId="addr_1" onSelect={onSelect} />,
    );

    const homeBtn = screen.getByRole("button", { name: /Home/i });
    const officeBtn = screen.getByRole("button", { name: /Office/i });

    expect(homeBtn).toHaveAttribute("aria-pressed", "true");
    expect(officeBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(officeBtn);
    expect(onSelect).toHaveBeenCalledWith(ADDRESSES[1]);
  });
});
