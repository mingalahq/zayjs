import { zodResolver } from "@hookform/resolvers/zod";
import { PermissionGate } from "@zay/admin-sdk";
import type { CustomerDTO } from "@zay/types";
import { Badge, Button, Drawer, Field, Input, PageHeader } from "@zay/ui";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { formatDateTime } from "@/shared/lib/format";
import { useCreateCustomer, useCustomersList } from "../hooks/useCustomers";
import {
  type CreateCustomerFormValues,
  createCustomerFormSchema,
} from "../schemas/customer.schema";

const CUSTOMER_COLUMNS: DataTableColumn<CustomerDTO>[] = [
  {
    key: "email",
    header: "Customer",
    render: (c) => (
      <div>
        <p className="font-medium text-slate-900">
          {[c.firstName, c.lastName].filter(Boolean).join(" ") || c.email}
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
    render: (c) => <span className="text-xs text-slate-500">{formatDateTime(c.createdAt)}</span>,
  },
];

export function CustomersPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const debouncedSearch = useDebouncedValue(search, 250);

  const { data, isLoading, error, refetch } = useCustomersList({
    q: debouncedSearch,
    limit: 20,
    offset,
  });
  const createMutation = useCreateCustomer();

  const form = useForm<CreateCustomerFormValues>({
    resolver: zodResolver(createCustomerFormSchema),
    defaultValues: { email: "", firstName: "", lastName: "", phone: "", companyName: "" },
  });

  useEffect(() => {
    if (drawerOpen) {
      form.reset();
    }
  }, [drawerOpen, form]);

  async function onCreate(vals: CreateCustomerFormValues) {
    const res = await createMutation.mutateAsync({
      email: vals.email,
      firstName: vals.firstName || null,
      lastName: vals.lastName || null,
      phone: vals.phone || null,
      companyName: vals.companyName || null,
    });
    setDrawerOpen(false);
    navigate(`/customers/${res.customer.id}`);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        description="Manage customers and saved addresses."
        actions={
          <div className="flex items-center gap-2">
            <Link to="/customers/groups">
              <Button variant="secondary">Customer Groups</Button>
            </Link>
            <PermissionGate permission="customers:write">
              <Button onClick={() => setDrawerOpen(true)}>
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
        onRowClick={(c) => navigate(`/customers/${c.id}`)}
        loading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        searchValue={search}
        onSearchChange={(q) => {
          setSearch(q);
          setOffset(0);
        }}
        searchPlaceholder="Search by email or name..."
        count={data?.count}
        limit={20}
        offset={offset}
        onPageChange={setOffset}
        emptyTitle="No customers found"
        emptyDescription="Customers appear here after checkout or creation."
      />

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Create Customer"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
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
