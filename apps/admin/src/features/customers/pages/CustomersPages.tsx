import { zodResolver } from "@hookform/resolvers/zod";
import { PermissionGate } from "@zay/admin-sdk";
import type { CustomerDTO, CustomerGroupDTO } from "@zay/types";
import {
  Badge,
  Button,
  Card,
  Combobox,
  type ComboboxOption,
  Drawer,
  Field,
  Input,
  PageHeader,
} from "@zay/ui";
import { ArrowLeft, MapPin, Plus, Trash2, UserPlus, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router-dom";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import {
  DetailLoadingSkeleton,
  NotFoundCard,
  QueryErrorCard,
} from "@/shared/components/QueryState";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { formatDateTime } from "@/shared/lib/format";
import {
  useCreateCustomer,
  useCustomerDetail,
  useCustomerDetailActions,
  useCustomerGroupMutations,
  useCustomerGroups,
  useCustomersList,
} from "../hooks/useCustomers";
import {
  type CreateCustomerFormValues,
  type CustomerAddressFormValues,
  type CustomerGroupFormValues,
  createCustomerFormSchema,
  customerAddressFormSchema,
  customerGroupFormSchema,
  type EditCustomerFormValues,
  editCustomerFormSchema,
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

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [editOpen, setEditOpen] = useState(false);
  const [addressOpen, setAddressOpen] = useState(false);

  const { data, isLoading, error, refetch } = useCustomerDetail(id);
  const { updateMutation, addAddressMutation, deleteMutation } = useCustomerDetailActions(id ?? "");

  const customer = data?.customer;

  const editForm = useForm<EditCustomerFormValues>({
    resolver: zodResolver(editCustomerFormSchema),
    defaultValues: { firstName: "", lastName: "", phone: "", companyName: "" },
  });

  const addrForm = useForm<CustomerAddressFormValues>({
    resolver: zodResolver(customerAddressFormSchema),
    defaultValues: {
      addressName: "Home",
      address1: "",
      city: "",
      postalCode: "",
      countryCode: "us",
    },
  });

  useEffect(() => {
    if (editOpen && customer) {
      editForm.reset({
        firstName: customer.firstName ?? "",
        lastName: customer.lastName ?? "",
        phone: customer.phone ?? "",
        companyName: customer.companyName ?? "",
      });
    }
  }, [customer, editForm, editOpen]);

  useEffect(() => {
    if (addressOpen) {
      addrForm.reset({
        addressName: "Home",
        address1: "",
        city: "",
        postalCode: "",
        countryCode: "us",
      });
    }
  }, [addrForm, addressOpen]);

  async function onUpdate(vals: EditCustomerFormValues) {
    await updateMutation.mutateAsync({
      firstName: vals.firstName || null,
      lastName: vals.lastName || null,
      phone: vals.phone || null,
      companyName: vals.companyName || null,
    });
    setEditOpen(false);
  }

  async function onAddAddress(vals: CustomerAddressFormValues) {
    await addAddressMutation.mutateAsync({
      addressName: vals.addressName || null,
      address1: vals.address1,
      city: vals.city,
      postalCode: vals.postalCode || null,
      countryCode: vals.countryCode.toLowerCase(),
      isDefaultShipping: (customer?.addresses.length ?? 0) === 0,
    });
    setAddressOpen(false);
  }

  async function handleDelete() {
    await deleteMutation.mutateAsync();
    navigate("/customers");
  }

  if (isLoading) {
    return <DetailLoadingSkeleton />;
  }

  if (error) {
    return <QueryErrorCard error={error} onRetry={() => void refetch()} />;
  }

  if (!customer) {
    return (
      <NotFoundCard label="Customer not found." backTo="/customers" backLabel="Back to Customers" />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link to="/customers" className="rounded-xl p-2 text-slate-500 hover:bg-slate-200/60">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">
              {[customer.firstName, customer.lastName].filter(Boolean).join(" ") || customer.email}
            </h1>
            <p className="text-xs text-slate-500">{customer.email}</p>
          </div>
        </div>
        <PermissionGate permission="customers:write">
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setEditOpen(true)}>
              Edit Profile
            </Button>
            <Button
              variant="danger"
              disabled={deleteMutation.isPending}
              onClick={() => void handleDelete()}
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </Button>
          </div>
        </PermissionGate>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Saved Addresses ({customer.addresses.length})
              </h2>
              <PermissionGate permission="customers:write">
                <Button size="sm" onClick={() => setAddressOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  Add Address
                </Button>
              </PermissionGate>
            </div>
            {customer.addresses.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">No saved addresses yet.</p>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {customer.addresses.map((addr) => (
                  <div key={addr.id} className="rounded-xl bg-slate-50 p-4 text-xs text-slate-700">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <MapPin className="h-3.5 w-3.5 text-indigo-600" />
                        {addr.addressName ?? "Address"}
                      </span>
                      {addr.isDefaultShipping && <Badge variant="success">Default</Badge>}
                    </div>
                    <p>{addr.address1}</p>
                    <p>
                      {addr.city} {addr.postalCode ?? ""}
                    </p>
                    <p className="uppercase text-slate-500">{addr.countryCode}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Profile Details</h2>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500">Account</dt>
                <dd>
                  <Badge variant={customer.hasAccount ? "success" : "neutral"}>
                    {customer.hasAccount ? "Registered" : "Guest"}
                  </Badge>
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Phone</dt>
                <dd className="text-slate-800">{customer.phone ?? "—"}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Company</dt>
                <dd className="text-slate-800">{customer.companyName ?? "—"}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Joined</dt>
                <dd className="text-slate-800">{formatDateTime(customer.createdAt)}</dd>
              </div>
            </dl>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Customer Groups</h2>
            {customer.groups.length === 0 ? (
              <p className="text-xs text-slate-500">Not assigned to any group.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {customer.groups.map((g) => (
                  <Badge key={g.id} variant="accent">
                    {g.name}
                  </Badge>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      <Drawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit Customer Profile"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="edit-customer-form" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </>
        }
      >
        <form
          id="edit-customer-form"
          onSubmit={editForm.handleSubmit(onUpdate)}
          className="space-y-4"
          noValidate
        >
          <Field label="First Name">
            <Input {...editForm.register("firstName")} />
          </Field>
          <Field label="Last Name">
            <Input {...editForm.register("lastName")} />
          </Field>
          <Field label="Phone">
            <Input {...editForm.register("phone")} />
          </Field>
          <Field label="Company">
            <Input {...editForm.register("companyName")} />
          </Field>
        </form>
      </Drawer>

      <Drawer
        open={addressOpen}
        onClose={() => setAddressOpen(false)}
        title="Add Customer Address"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddressOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="add-address-form" disabled={addAddressMutation.isPending}>
              {addAddressMutation.isPending ? "Adding..." : "Save Address"}
            </Button>
          </>
        }
      >
        <form
          id="add-address-form"
          onSubmit={addrForm.handleSubmit(onAddAddress)}
          className="space-y-4"
          noValidate
        >
          <Field label="Label">
            <Input {...addrForm.register("addressName")} placeholder="Home / Office" />
          </Field>
          <Field
            label="Street Address"
            required
            error={addrForm.formState.errors.address1?.message}
          >
            <Input {...addrForm.register("address1")} placeholder="123 Main St" />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="City" required error={addrForm.formState.errors.city?.message}>
              <Input {...addrForm.register("city")} />
            </Field>
            <Field label="Postal Code">
              <Input {...addrForm.register("postalCode")} />
            </Field>
          </div>
          <Field
            label="Country ISO2"
            required
            hint="2-letter country code (e.g. us, mm, gb)"
            error={addrForm.formState.errors.countryCode?.message}
          >
            <Input maxLength={2} {...addrForm.register("countryCode")} />
          </Field>
        </form>
      </Drawer>
    </div>
  );
}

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
