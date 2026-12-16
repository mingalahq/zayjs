import type { CustomerGroupDTO } from "@zay/types";
import { Button, Combobox, type ComboboxOption, Drawer, Field } from "@zay/ui";
import { useEffect, useState } from "react";
import { QueryErrorCard } from "@/shared/components/QueryState";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { formatPersonName } from "@/shared/lib/format";
import { useCustomersList } from "../hooks/useCustomers";

export interface AssignCustomerDrawerProps {
  group: CustomerGroupDTO | null;
  onClose: () => void;
  isPending: boolean;
  onAssign: (groupId: string, customerId: string) => Promise<void>;
}

export function AssignCustomerDrawer({
  group,
  onClose,
  isPending,
  onAssign,
}: AssignCustomerDrawerProps) {
  const [selectedCustomer, setSelectedCustomer] = useState<ComboboxOption | null>(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const debouncedCustomerSearch = useDebouncedValue(customerSearch.trim(), 250);

  const customersQuery = useCustomersList(
    { q: debouncedCustomerSearch || undefined, limit: DEFAULT_PAGE_SIZE },
    Boolean(group),
  );

  useEffect(() => {
    if (group) {
      setSelectedCustomer(null);
      setCustomerSearch("");
    }
  }, [group]);

  const customerOptions: ComboboxOption[] = (customersQuery.data?.customers ?? []).map((c) => {
    const fullName = formatPersonName(c.firstName, c.lastName);

    return {
      value: c.id,
      label: fullName ? `${fullName} (${c.email})` : c.email,
    };
  });

  async function handleAssign() {
    if (!group || !selectedCustomer) {
      return;
    }

    await onAssign(group.id, selectedCustomer.value);
    setSelectedCustomer(null);
    setCustomerSearch("");
  }

  function handleCustomerChange(nextId: string | null) {
    if (!nextId) {
      setSelectedCustomer(null);
      return;
    }

    const matched = customerOptions.find((o) => o.value === nextId) ?? null;
    setSelectedCustomer(matched);
  }

  return (
    <Drawer
      open={Boolean(group)}
      onClose={onClose}
      title="Assign Customer to Group"
      description={group ? `Group: ${group.name}` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!selectedCustomer || isPending} onClick={() => void handleAssign()}>
            {isPending ? "Assigning..." : "Assign Customer"}
          </Button>
        </>
      }
    >
      <Field label="Select Customer">
        {customersQuery.isError ? (
          <QueryErrorCard
            error={customersQuery.error}
            onRetry={() => void customersQuery.refetch()}
            title="Unable to load customers"
          />
        ) : (
          <Combobox
            aria-label="Select Customer"
            filterMode="server"
            value={selectedCustomer?.value ?? null}
            selectedOption={selectedCustomer}
            loading={customersQuery.isFetching}
            onInputValueChange={setCustomerSearch}
            onValueChange={handleCustomerChange}
            options={customerOptions}
            placeholder="Search customers by name or email..."
            emptyMessage="No matching customers."
          />
        )}
      </Field>
    </Drawer>
  );
}
