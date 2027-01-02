import type { CustomerGroupDTO } from "@zay/types";
import { Button, Combobox, type ComboboxOption, Drawer, Field } from "@zay/ui";
import { useState } from "react";
import { QueryErrorState } from "@/shared/components/QueryState";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { formatPersonName } from "@/shared/lib/format";
import { useCustomersList } from "../hooks/useCustomers";

interface AssignCustomerDrawerProps {
  isPending: boolean;
  group: CustomerGroupDTO | null;
  onClose: () => void;
  onAssign: (groupId: string, customerId: string) => Promise<void>;
}

export function AssignCustomerDrawer(props: AssignCustomerDrawerProps) {
  if (!props.group) {
    return null;
  }

  return <AssignCustomerDrawerContent key={props.group.id} {...props} group={props.group} />;
}

function AssignCustomerDrawerContent({
  isPending,
  group,
  onClose,
  onAssign,
}: Omit<AssignCustomerDrawerProps, "group"> & { group: CustomerGroupDTO }) {
  const [selectedCustomer, setSelectedCustomer] = useState<ComboboxOption | null>(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const debouncedCustomerSearch = useDebouncedValue(customerSearch.trim(), 250);

  const customersQuery = useCustomersList(
    { q: debouncedCustomerSearch || undefined, limit: DEFAULT_PAGE_SIZE },
    true,
  );

  const customerOptions: ComboboxOption[] = (customersQuery.data?.customers ?? []).map((c) => {
    const fullName = formatPersonName(c.firstName, c.lastName);

    return {
      value: c.id,
      label: fullName ? `${fullName} (${c.email})` : c.email,
    };
  });

  const handleAssign = async () => {
    if (!group || !selectedCustomer) {
      return;
    }

    await onAssign(group.id, selectedCustomer.value);
    setSelectedCustomer(null);
    setCustomerSearch("");
  };

  const handleCustomerChange = (nextId: string | null) => {
    if (!nextId) {
      setSelectedCustomer(null);
      return;
    }

    const matched = customerOptions.find((o) => o.value === nextId) ?? null;
    setSelectedCustomer(matched);
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title="Assign Customer to Group"
      description={`Group: ${group.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!selectedCustomer || isPending} onClick={() => void handleAssign()}>
            {isPending ? "Assigning..." : "Assign"}
          </Button>
        </>
      }
    >
      <Field label="Select Customer">
        {customersQuery.isError ? (
          <QueryErrorState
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
