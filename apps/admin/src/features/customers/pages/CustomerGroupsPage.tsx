import { zodResolver } from "@hookform/resolvers/zod";
import { PermissionGate } from "@zay/admin-sdk";
import type { CustomerGroupDTO } from "@zay/types";
import { Button, Combobox, type ComboboxOption, Drawer, Field, Input, PageHeader } from "@zay/ui";
import { Plus, UserPlus, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { formatDateTime } from "@/shared/lib/format";
import {
  useCustomerGroupMutations,
  useCustomerGroups,
  useCustomersList,
} from "../hooks/useCustomers";
import { type CustomerGroupFormValues, customerGroupFormSchema } from "../schemas/customer.schema";

export function CustomerGroupsPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [assignGroup, setAssignGroup] = useState<CustomerGroupDTO | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [selectedCustomerOption, setSelectedCustomerOption] = useState<ComboboxOption | null>(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const debouncedCustomerSearch = useDebouncedValue(customerSearch.trim(), 250);

  const groupsQuery = useCustomerGroups();
  const customersQuery = useCustomersList(
    { q: debouncedCustomerSearch || undefined, limit: 20 },
    Boolean(assignGroup),
  );
  const { createGroupMutation, assignMutation } = useCustomerGroupMutations();

  const form = useForm<CustomerGroupFormValues>({
    resolver: zodResolver(customerGroupFormSchema),
    defaultValues: { name: "" },
  });

  useEffect(() => {
    if (createOpen) {
      form.reset({ name: "" });
    }
  }, [createOpen, form]);

  async function onCreateGroup(vals: CustomerGroupFormValues) {
    await createGroupMutation.mutateAsync(vals.name);
    setCreateOpen(false);
  }

  async function onAssign() {
    if (!assignGroup || !selectedCustomerId) {
      return;
    }

    await assignMutation.mutateAsync({
      groupId: assignGroup.id,
      customerId: selectedCustomerId,
    });
    setAssignGroup(null);
    setSelectedCustomerId("");
    setSelectedCustomerOption(null);
    setCustomerSearch("");
  }

  const customerOptions: ComboboxOption[] = (customersQuery.data?.customers ?? []).map((c) => ({
    value: c.id,
    label:
      [c.firstName, c.lastName].filter(Boolean).length > 0
        ? `${[c.firstName, c.lastName].filter(Boolean).join(" ")} (${c.email})`
        : c.email,
  }));

  const columns: DataTableColumn<CustomerGroupDTO>[] = [
    {
      key: "name",
      header: "Group Name",
      render: (g) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <Users className="h-4 w-4" />
          </div>
          <span className="font-medium text-slate-900">{g.name}</span>
        </div>
      ),
    },
    {
      key: "createdAt",
      header: "Created",
      render: (g) => <span className="text-xs text-slate-500">{formatDateTime(g.createdAt)}</span>,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (g) => (
        <PermissionGate permission="customers:write">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setAssignGroup(g);
              setSelectedCustomerId("");
              setSelectedCustomerOption(null);
              setCustomerSearch("");
            }}
          >
            <UserPlus className="h-3.5 w-3.5" />
            Add Customer
          </Button>
        </PermissionGate>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer Groups"
        description="Organize customers into groups."
        actions={
          <PermissionGate permission="customers:write">
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Group
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={groupsQuery.data?.customer_groups ?? []}
        columns={columns}
        rowKey={(g) => g.id}
        loading={groupsQuery.isLoading}
        error={groupsQuery.error}
        onRetry={() => void groupsQuery.refetch()}
        emptyTitle="No customer groups"
        emptyDescription="Create customer groups for targeted pricing rules."
      />

      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Customer Group"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="create-group-form" disabled={createGroupMutation.isPending}>
              {createGroupMutation.isPending ? "Creating..." : "Create Group"}
            </Button>
          </>
        }
      >
        <form id="create-group-form" onSubmit={form.handleSubmit(onCreateGroup)} noValidate>
          <Field label="Group Name" required error={form.formState.errors.name?.message}>
            <Input {...form.register("name")} placeholder="e.g. VIP Wholesale" />
          </Field>
        </form>
      </Drawer>

      <Drawer
        open={Boolean(assignGroup)}
        onClose={() => setAssignGroup(null)}
        title="Assign Customer to Group"
        description={assignGroup ? `Group: ${assignGroup.name}` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAssignGroup(null)}>
              Cancel
            </Button>
            <Button
              disabled={!selectedCustomerId || assignMutation.isPending}
              onClick={() => void onAssign()}
            >
              {assignMutation.isPending ? "Assigning..." : "Assign Customer"}
            </Button>
          </>
        }
      >
        <Field label="Select Customer">
          <Combobox
            aria-label="Select Customer"
            filterMode="server"
            value={selectedCustomerId || null}
            selectedOption={selectedCustomerOption}
            loading={customersQuery.isFetching}
            onInputValueChange={setCustomerSearch}
            onValueChange={(nextId) => {
              setSelectedCustomerId(nextId ?? "");
              setSelectedCustomerOption(
                nextId ? (customerOptions.find((o) => o.value === nextId) ?? null) : null,
              );
            }}
            options={customerOptions}
            placeholder="Search customers by name or email..."
            emptyMessage="No matching customers."
          />
        </Field>
      </Drawer>
    </div>
  );
}
