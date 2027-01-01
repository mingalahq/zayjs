import { zodResolver } from "@hookform/resolvers/zod";
import { IconPlus as Plus } from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import type { CustomerDTO } from "@zay/types";
import { Badge, Button, Drawer, Field, Input, PageHeader } from "@zay/ui";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import type { DataTableFilterDefinition } from "@/shared/components/DataTableFilters";
import { CREATED_DATE_FILTER_KEYS, UPDATED_DATE_FILTER_KEYS } from "@/shared/constants/filters";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { ROUTES } from "@/shared/constants/routes";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatDateTime, formatPersonName } from "@/shared/lib/format";
import { useCreateCustomer, useCustomersList } from "../hooks/useCustomers";
import {
  type CreateCustomerFormValues,
  createCustomerFormSchema,
} from "../schemas/customer-schema";

const FILTER_DEFINITIONS: readonly DataTableFilterDefinition[] = [
  {
    key: "has_account",
    label: "Account",
    type: "select",
    options: [
      { value: "true", label: "Registered" },
      { value: "false", label: "Guest" },
    ],
    searchable: false,
  },
  {
    key: "created",
    label: "Created",
    type: "date-range",
  },
  {
    key: "updated",
    label: "Updated",
    type: "date-range",
  },
];

const CUSTOMER_FILTER_KEYS = [
  "has_account",
  ...CREATED_DATE_FILTER_KEYS,
  ...UPDATED_DATE_FILTER_KEYS,
] as const;

const CUSTOMER_COLUMNS: DataTableColumn<CustomerDTO>[] = [
  {
    key: "email",
    header: "Customer",
    maxWidth: 220,
    text: (c) => formatPersonName(c.firstName, c.lastName, c.email),
    sortable: true,
    sortValue: (c) => c.email,
    render: (c) => (
      <div>
        <p className="font-medium text-slate-900">
          {formatPersonName(c.firstName, c.lastName, c.email)}
        </p>
        <p className="text-xs text-slate-500">{c.email}</p>
      </div>
    ),
  },
  {
    key: "account",
    header: "Account",
    render: (c) => (
      <Badge variant={c.hasAccount ? "success" : "neutral"}>
        {c.hasAccount ? "Registered" : "Guest"}
      </Badge>
    ),
  },
  {
    key: "groups",
    header: "Groups",
    render: (c) =>
      c.groups.length === 0 ? (
        <span className="text-xs text-slate-400">—</span>
      ) : (
        <div className="flex flex-wrap gap-1">
          {c.groups.map((g) => (
            <Badge key={g.id} variant="accent">
              {g.name}
            </Badge>
          ))}
        </div>
      ),
  },
  {
    key: "addresses",
    header: "Addresses",
    render: (c) => <span className="text-xs text-slate-600">{c.addresses.length} saved</span>,
  },
  {
    key: "created",
    header: "Created",
    align: "right",
    nowrap: true,
    sortable: true,
    sortValue: (c) => c.createdAt,
    render: (c) => <span className="text-xs text-slate-500">{formatDateTime(c.createdAt)}</span>,
  },
];

export function CustomersPage() {
  const navigate = useNavigate();
  const createDrawer = useDisclosure();
  const list = useListParams();
  const {
    search,
    debouncedSearch,
    offset,
    sortKey,
    sortDirection,
    setSearch,
    setOffset,
    setSort,
    getFilter,
    setFilters,
    clearFilters,
  } = list;

  const hasAccount = getFilter("has_account");
  const createdPreset = getFilter("created_preset");
  const createdAfter = getFilter("created_after");
  const createdBefore = getFilter("created_before");
  const updatedPreset = getFilter("updated_preset");
  const updatedAfter = getFilter("updated_after");
  const updatedBefore = getFilter("updated_before");

  const filterValues = {
    has_account: hasAccount,
    created_preset: createdPreset,
    created_after: createdAfter,
    created_before: createdBefore,
    updated_preset: updatedPreset,
    updated_after: updatedAfter,
    updated_before: updatedBefore,
  };

  const { data, isLoading, error, refetch } = useCustomersList({
    q: debouncedSearch,
    hasAccount,
    createdAfter,
    createdBefore,
    updatedAfter,
    updatedBefore,
    limit: DEFAULT_PAGE_SIZE,
    offset,
    sort: sortKey,
    direction: sortDirection,
  });
  const createMutation = useCreateCustomer();

  const form = useForm<CreateCustomerFormValues>({
    resolver: zodResolver(createCustomerFormSchema),
    defaultValues: {
      email: "",
      firstName: "",
      lastName: "",
      phone: "",
      companyName: "",
    },
  });

  useEffect(() => {
    if (createDrawer.isOpen) {
      form.reset();
    }
  }, [createDrawer.isOpen, form]);

  async function onCreate(vals: CreateCustomerFormValues) {
    const result = await createMutation.mutateAsync({
      email: vals.email,
      firstName: vals.firstName || null,
      lastName: vals.lastName || null,
      phone: vals.phone || null,
      companyName: vals.companyName || null,
    });
    createDrawer.close();
    navigate(ROUTES.customerDetail(result.customer.id));
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        description="Manage customers and saved addresses."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              render={<Link to={ROUTES.customerGroups} />}
              nativeButton={false}
              variant="secondary"
            >
              Customer Groups
            </Button>
            <PermissionGate permission="customers:write">
              <Button onClick={createDrawer.open}>
                <Plus className="h-4 w-4" />
                Create Customer
              </Button>
            </PermissionGate>
          </div>
        }
      />

      <DataTable
        rows={data?.customers ?? []}
        columns={CUSTOMER_COLUMNS}
        rowKey={(c) => c.id}
        onRowClick={(c) => navigate(ROUTES.customerDetail(c.id))}
        loading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        count={data?.count}
        limit={DEFAULT_PAGE_SIZE}
        offset={offset}
        onPageChange={setOffset}
        searchValue={search}
        onSearchChange={setSearch}
        searchableName="customer name or email"
        filterDefinitions={FILTER_DEFINITIONS}
        filterValues={filterValues}
        onFilterValuesChange={setFilters}
        onClearAllFilters={() => clearFilters(CUSTOMER_FILTER_KEYS)}
        sortKey={sortKey}
        sortDirection={sortDirection}
        onSortChange={(sort) => setSort(sort.key, sort.direction)}
        emptyTitle="No customers found"
        emptyDescription="Customers appear here after checkout or creation."
      />

      <Drawer
        open={createDrawer.isOpen}
        onClose={createDrawer.close}
        title="Create Customer"
        footer={
          <>
            <Button variant="secondary" onClick={createDrawer.close}>
              Cancel
            </Button>
            <Button type="submit" form="create-customer-form" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Creating..." : "Create Customer"}
            </Button>
          </>
        }
      >
        <form
          id="create-customer-form"
          onSubmit={form.handleSubmit(onCreate)}
          className="space-y-4"
          noValidate
        >
          <Field label="Email" required error={form.formState.errors.email?.message}>
            <Input type="email" {...form.register("email")} placeholder="kyawkyaw@example.com" />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="First Name">
              <Input {...form.register("firstName")} placeholder="Kyaw" />
            </Field>
            <Field label="Last Name">
              <Input {...form.register("lastName")} placeholder="Kyaw" />
            </Field>
          </div>
          <Field label="Phone">
            <Input {...form.register("phone")} />
          </Field>
          <Field label="Company">
            <Input {...form.register("companyName")} />
          </Field>
        </form>
      </Drawer>
    </div>
  );
}
