"use client";

import { IconPencil as Edit2, IconPlus as Plus, IconTrash as Trash2 } from "@tabler/icons-react";
import type { CustomerDTO } from "@zay/types";
import {
  Button,
  Card,
  Checkbox,
  DialogModal,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
} from "@zay/ui";
import { COUNTRY_OPTIONS } from "@zay/utils";
import { Controller } from "react-hook-form";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { formatPersonName } from "@/shared/lib/format";
import { useAddressEditor, useDeleteAddress } from "../hooks/useAddresses";

export function AddressesTab({
  isLoading,
  customer,
}: {
  isLoading: boolean;
  customer: CustomerDTO | null;
}) {
  const {
    addressForm,
    addressModalOpen,
    setAddressModalOpen,
    editingAddress,
    saveAddressMutation,
    openNewAddressModal,
    openEditAddressModal,
  } = useAddressEditor(customer);
  const deleteAddressMutation = useDeleteAddress();

  const deleteConfirm = useDisclosure<string>();

  const addresses = customer?.addresses ?? [];

  const renderAddressList = () => {
    if (isLoading) {
      return (
        <Card className="space-y-3">
          <Skeleton className="h-20 w-full" />
        </Card>
      );
    }

    if (addresses.length === 0) {
      return (
        <EmptyState
          title="No saved addresses"
          description="Add a shipping address for faster checkout."
          action={
            <Button size="sm" onClick={openNewAddressModal}>
              <Plus className="h-3.5 w-3.5" />
              Add address
            </Button>
          }
        />
      );
    }

    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {addresses.map((addr) => (
          <article key={addr.id}>
            <Card className="flex h-full flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-neutral-950">
                    {addr.addressName ||
                      formatPersonName(addr.firstName, addr.lastName, "Shipping address")}
                  </h3>
                  {addr.isDefaultShipping && (
                    <span className="text-xs font-medium text-neutral-500">Default</span>
                  )}
                </div>
                <div className="space-y-0.5 text-xs text-neutral-600">
                  <p>{addr.address1}</p>
                  {addr.address2 && <p>{addr.address2}</p>}
                  <p>{[addr.city, addr.province, addr.postalCode].filter(Boolean).join(", ")}</p>
                  <p className="uppercase">{addr.countryCode}</p>
                  {addr.phone && <p className="text-neutral-500">{addr.phone}</p>}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-neutral-100 pt-3">
                <Button size="sm" variant="secondary" onClick={() => openEditAddressModal(addr)}>
                  <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Edit address
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={deleteAddressMutation.isPending}
                  onClick={() => deleteConfirm.open(addr.id)}
                >
                  <Trash2 className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />
                  Remove address
                </Button>
              </div>
            </Card>
          </article>
        ))}
      </div>
    );
  };

  return (
    <>
      <section
        id="account-panel-addresses"
        role="tabpanel"
        aria-labelledby="account-tab-addresses"
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-neutral-950">Saved addresses</h2>
            <p className="text-xs text-neutral-500">
              Select saved addresses in one click at checkout.
            </p>
          </div>
          <Button size="sm" onClick={openNewAddressModal}>
            <Plus className="h-3.5 w-3.5" />
            Add address
          </Button>
        </div>

        {renderAddressList()}
      </section>

      <DialogModal
        open={addressModalOpen}
        onClose={() => !saveAddressMutation.isPending && setAddressModalOpen(false)}
        ariaLabel={editingAddress ? "Edit address" : "Add address"}
        className="max-w-md"
      >
        <form
          onSubmit={addressForm.handleSubmit((vals) => saveAddressMutation.mutate(vals))}
          className="space-y-4 p-5 sm:p-6"
          noValidate
        >
          <h2 className="text-base font-semibold text-neutral-950">
            {editingAddress ? "Edit shipping address" : "Add shipping address"}
          </h2>

          <Field label="Label (e.g. Home, Office)">
            <Input {...addressForm.register("addressName")} placeholder="Home" />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="First name">
              <Input {...addressForm.register("firstName")} placeholder="Kyaw" />
            </Field>
            <Field label="Last name">
              <Input {...addressForm.register("lastName")} placeholder="Kyaw" />
            </Field>
          </div>

          <Field
            label="Street address"
            required
            error={addressForm.formState.errors.address1?.message}
          >
            <Input {...addressForm.register("address1")} placeholder="No. 42, Pyay Road, Kamayut" />
          </Field>

          <Field label="Apartment / Suite (optional)">
            <Input {...addressForm.register("address2")} />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="City" required error={addressForm.formState.errors.city?.message}>
              <Input {...addressForm.register("city")} placeholder="Yangon" />
            </Field>
            <Field
              label="Country"
              required
              error={addressForm.formState.errors.countryCode?.message}
            >
              <Controller
                control={addressForm.control}
                name="countryCode"
                render={({ field }) => (
                  <Select
                    value={(field.value ?? "").toLowerCase()}
                    onValueChange={field.onChange}
                    options={[...COUNTRY_OPTIONS]}
                    placeholder="Select country"
                    invalid={Boolean(addressForm.formState.errors.countryCode)}
                  />
                )}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="State / Province">
              <Input {...addressForm.register("province")} />
            </Field>
            <Field label="Postal code">
              <Input {...addressForm.register("postalCode")} />
            </Field>
          </div>

          <Field label="Phone">
            <Input {...addressForm.register("phone")} placeholder="+95 9..." />
          </Field>

          <Checkbox
            checked={Boolean(addressForm.watch("isDefaultShipping"))}
            onCheckedChange={(checked) => addressForm.setValue("isDefaultShipping", checked)}
            label="Set as default shipping address"
          />

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-neutral-100 pt-3">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={saveAddressMutation.isPending}
              onClick={() => setAddressModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saveAddressMutation.isPending}>
              {saveAddressMutation.isPending ? "Saving..." : "Save address"}
            </Button>
          </div>
        </form>
      </DialogModal>

      <DialogModal
        open={deleteConfirm.isOpen}
        onClose={() => !deleteAddressMutation.isPending && deleteConfirm.close()}
        ariaLabel="Confirm remove address"
        className="max-w-sm"
      >
        <div className="space-y-4 p-5 sm:p-6">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-neutral-950">Remove this address?</h2>
            <p className="text-xs text-neutral-500">
              This shipping address will be removed from your saved addresses.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={deleteAddressMutation.isPending}
              onClick={deleteConfirm.close}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="danger"
              disabled={deleteAddressMutation.isPending}
              onClick={() => {
                if (!deleteConfirm.data) {
                  return;
                }
                deleteAddressMutation.mutate(deleteConfirm.data, {
                  onSuccess: deleteConfirm.close,
                });
              }}
            >
              {deleteAddressMutation.isPending ? "Removing..." : "Remove address"}
            </Button>
          </div>
        </div>
      </DialogModal>
    </>
  );
}
