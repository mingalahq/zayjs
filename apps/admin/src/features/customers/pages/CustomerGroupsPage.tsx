import { zodResolver } from "@hookform/resolvers/zod";
import { IconPlus as Plus, IconUserPlus as UserPlus } from "@tabler/icons-react";
import { PermissionGate } from "@/shared/rbac";
import type { CustomerGroupDTO } from "@zay/types";
import { Button, Drawer, Field, Input, PageHeader } from "@zay/ui";
import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { RowActionsMenu } from "@/shared/components/RowActionsMenu";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatDateTime } from "@/shared/lib/format";
import { AssignCustomerDrawer } from "../components/AssignCustomerDrawer";
import { useCustomerGroupMutations, useCustomerGroups } from "../hooks/useCustomers";
import { type CustomerGroupFormValues, customerGroupFormSchema } from "../schemas/customer-schema";

type CustomerGroupOverlay = { type: "create" } | { type: "assign"; group: CustomerGroupDTO };

export function CustomerGroupsPage() {
  const list = useListParams();
  const overlay = useDisclosure<CustomerGroupOverlay>();

  const isCreateOpen = overlay.isOpen && overlay.data?.type === "create";
  const assignGroup = overlay.isOpen && overlay.data?.type === "assign" ? overlay.data.group : null;

  const groupsQuery = useCustomerGroups({
    q: list.debouncedSearch || undefined,
    sort: list.sortKey || undefined,
    direction: list.sortDirection,
  });
  const { createGroupMutation, assignMutation } = useCustomerGroupMutations();

  const form = useForm<CustomerGroupFormValues>({
    resolver: zodResolver(customerGroupFormSchema),
    defaultValues: { name: "" },
  });

  const openCreateDrawer = () => {
    form.reset({ name: "" });
    overlay.open({ type: "create" });
  };

  const handleCreateGroup = async (vals: CustomerGroupFormValues) => {
    await createGroupMutation.mutateAsync(vals.name);
    overlay.close();
  };

  const handleAssignCustomer = async (groupId: string, customerId: string) => {
    await assignMutation.mutateAsync({ groupId, customerId });
    overlay.close();
  };

  const columns = useMemo<DataTableColumn<CustomerGroupDTO>[]>(
    () => [
      {
        key: "name",
        header: "Group Name",
        sortable: true,
        maxWidth: 220,
        text: (g) => g.name,
        render: (g) => <span className="font-medium text-slate-900">{g.name}</span>,
      },
      {
        key: "createdAt",
        header: "Created",
        nowrap: true,
        sortable: true,
        render: (g) => (
          <span className="text-xs text-slate-500">{formatDateTime(g.createdAt)}</span>
        ),
      },
      {
        key: "actions",
        header: "",
        align: "right",
        render: (g) => (
          <PermissionGate permission="customers:write">
            <RowActionsMenu
              ariaLabel={`Actions for customer group ${g.name}`}
              groups={[
                [
                  {
                    label: "Assign Customer",
                    icon: <UserPlus className="h-3.5 w-3.5" />,
                    onSelect: () => overlay.open({ type: "assign", group: g }),
                  },
                ],
              ]}
            />
          </PermissionGate>
        ),
      },
    ],
    [overlay.open],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer Groups"
        description="Organize customers into groups."
        actions={
          <PermissionGate permission="customers:write">
            <Button onClick={openCreateDrawer}>
              <Plus className="h-4 w-4" />
              Create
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
        searchValue={list.search}
        onSearchChange={list.setSearch}
        searchableName="customer group name"
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        emptyTitle="No customer groups"
        emptyDescription="Create customer groups for targeted pricing rules."
      />

      <Drawer
        open={isCreateOpen}
        onClose={overlay.close}
        title="Create Customer Group"
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              Cancel
            </Button>
            <Button type="submit" form="create-group-form" disabled={createGroupMutation.isPending}>
              {createGroupMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </>
        }
      >
        <form id="create-group-form" onSubmit={form.handleSubmit(handleCreateGroup)} noValidate>
          <Field label="Group Name" required error={form.formState.errors.name?.message}>
            <Input {...form.register("name")} placeholder="e.g. VIP Wholesale" />
          </Field>
        </form>
      </Drawer>

      <AssignCustomerDrawer
        group={assignGroup}
        onClose={overlay.close}
        isPending={assignMutation.isPending}
        onAssign={handleAssignCustomer}
      />
    </div>
  );
}
