import { zodResolver } from "@hookform/resolvers/zod";
import { IconMapPin as MapPin, IconPlus as Plus, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate, useCanPermission } from "@zay/admin-sdk";
import type { OrderDTO, OrderEventDTO } from "@zay/types";
import { Badge, Button, Card, Drawer, Field, Input, Select, StatusBadge } from "@zay/ui";
import { COUNTRY_OPTIONS, DEFAULT_COUNTRY_CODE, formatOrderNumber } from "@zay/utils";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { useNavigate, useParams } from "react-router-dom";
import { OrderEventIcon } from "@/features/orders/components/OrderTimelineTable";
import { useCustomerOrderActivity, useOrdersList } from "@/features/orders/hooks/useOrders";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import {
  CustomerDetailLoading,
  NotFoundState,
  QueryErrorState,
} from "@/shared/components/QueryState";
import { clampPaginationOffset, DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { ROUTES } from "@/shared/constants/routes";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatDateTime, formatMinorAmount, formatPersonName } from "@/shared/lib/format";
import { useCustomerDetail, useCustomerDetailActions } from "../hooks/useCustomers";
import {
  type CustomerAddressFormValues,
  customerAddressFormSchema,
  type EditCustomerFormValues,
  editCustomerFormSchema,
} from "../schemas/customer-schema";

type CustomerDetailOverlay = { type: "edit" } | { type: "address" };

const CUSTOMER_ORDER_COLUMNS: DataTableColumn<OrderDTO>[] = [
  {
    key: "order",
    header: "Order",
    nowrap: true,
    render: (order) => (
      <span className="font-semibold tabular-nums text-slate-900">
        {formatOrderNumber(order.displayId)}
      </span>
    ),
  },
  {
    key: "date",
    header: "Placed",
    nowrap: true,
    render: (order) => (
      <span className="text-xs text-slate-500">{formatDateTime(order.createdAt)}</span>
    ),
  },
  {
    key: "payment",
    header: "Payment",
    render: (order) => <StatusBadge status={order.paymentStatus} />,
  },
  {
    key: "fulfillment",
    header: "Fulfillment",
    render: (order) => <StatusBadge status={order.fulfillmentStatus} />,
  },
  {
    key: "total",
    header: "Total",
    align: "right",
    nowrap: true,
    render: (order) => (
      <span className="font-semibold tabular-nums text-slate-900">
        {formatMinorAmount(order.total, order.currencyCode)}
      </span>
    ),
  },
];

const ACTIVITY_COLUMNS: DataTableColumn<OrderEventDTO>[] = [
  {
    key: "activity",
    header: "Activity",
    render: (event) => (
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100">
          <OrderEventIcon type={event.type} />
        </span>
        <span className="min-w-0 break-words font-medium text-slate-800">{event.message}</span>
      </div>
    ),
  },
  {
    key: "actor",
    header: "Actor",
    render: (event) => (
      <span className="break-all text-xs text-slate-500">{event.actor ?? "—"}</span>
    ),
  },
  {
    key: "date",
    header: "Timestamp",
    align: "right",
    nowrap: true,
    render: (event) => (
      <span className="text-xs text-slate-500">{formatDateTime(event.createdAt)}</span>
    ),
  },
];

function CustomerAddressesCard({
  addresses,
  onAddAddress,
}: {
  addresses: Array<{
    id: string;
    addressName?: string | null;
    isDefaultShipping?: boolean;
    company?: string | null;
    address1: string;
    address2?: string | null;
    city: string;
    province?: string | null;
    postalCode?: string | null;
    countryCode: string;
    phone?: string | null;
  }>;
  onAddAddress: () => void;
}) {
  return (
    <Card>
      <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-center">
        <h2 className="text-sm font-semibold text-slate-900">
          Saved Addresses ({addresses.length})
        </h2>
        <PermissionGate permission="customers:write">
          <Button size="sm" onClick={onAddAddress}>
            <Plus className="h-3.5 w-3.5" />
            Add
          </Button>
        </PermissionGate>
      </div>
      {addresses.length === 0 ? (
        <p className="mt-4 text-xs text-slate-500">No saved addresses yet.</p>
      ) : (
        <div className="mt-4 space-y-3">
          {addresses.map((addr) => (
            <div
              key={addr.id}
              className="min-w-0 rounded-xl bg-slate-50 p-4 text-xs text-slate-700"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 font-semibold text-slate-900">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                  {addr.addressName ?? "Address"}
                </span>
                {addr.isDefaultShipping && <Badge variant="success">Default</Badge>}
              </div>
              {addr.company && <p>{addr.company}</p>}
              <p>{addr.address1}</p>
              {addr.address2 && <p>{addr.address2}</p>}
              <p>
                {addr.city}
                {addr.province ? `, ${addr.province}` : ""}
                {addr.postalCode ? ` ${addr.postalCode}` : ""}
              </p>
              <p className="uppercase text-slate-500">{addr.countryCode}</p>
              {addr.phone && <p>{addr.phone}</p>}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function useSyncPaginationOffset(
  isLoading: boolean,
  hasError: boolean,
  currentOffset: number,
  clampedOffset: number,
  setOffset: (offset: number) => void,
) {
  useEffect(() => {
    if (!isLoading && !hasError && currentOffset !== clampedOffset) {
      setOffset(clampedOffset);
    }
  }, [clampedOffset, currentOffset, hasError, isLoading, setOffset]);
}

function CustomerProfileCard({
  customer,
}: {
  customer: {
    hasAccount: boolean;
    phone?: string | null;
    companyName?: string | null;
    createdAt: string;
  };
}) {
  return (
    <Card className="space-y-4">
      <h2 className="text-sm font-semibold text-slate-900">Profile Details</h2>
      <dl className="space-y-3 text-xs">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <dt className="text-slate-500">Account</dt>
          <dd>
            <Badge variant={customer.hasAccount ? "success" : "neutral"}>
              {customer.hasAccount ? "Registered" : "Guest"}
            </Badge>
          </dd>
        </div>
        <div className="flex min-w-0 items-center justify-between gap-3">
          <dt className="text-slate-500">Phone</dt>
          <dd className="break-words text-right text-slate-800">{customer.phone ?? "—"}</dd>
        </div>
        <div className="flex min-w-0 items-center justify-between gap-3">
          <dt className="text-slate-500">Company</dt>
          <dd className="break-words text-right text-slate-800">{customer.companyName ?? "—"}</dd>
        </div>
        <div className="flex min-w-0 items-center justify-between gap-3">
          <dt className="text-slate-500">Joined</dt>
          <dd className="text-right text-slate-800">{formatDateTime(customer.createdAt)}</dd>
        </div>
      </dl>
    </Card>
  );
}

function CustomerGroupsCard({ groups }: { groups: Array<{ id: string; name: string }> }) {
  return (
    <Card className="space-y-3">
      <h2 className="text-sm font-semibold text-slate-900">Customer Groups</h2>
      {groups.length === 0 ? (
        <p className="text-xs text-slate-500">Not assigned to any group.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {groups.map((group) => (
            <Badge key={group.id} variant="accent">
              {group.name}
            </Badge>
          ))}
        </div>
      )}
    </Card>
  );
}

function toCustomerUpdatePayload(vals: EditCustomerFormValues) {
  return {
    firstName: vals.firstName || null,
    lastName: vals.lastName || null,
    phone: vals.phone || null,
    companyName: vals.companyName || null,
  };
}

function toEditCustomerFormValues(customer: {
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  companyName?: string | null;
}): EditCustomerFormValues {
  return {
    firstName: customer.firstName ?? "",
    lastName: customer.lastName ?? "",
    phone: customer.phone ?? "",
    companyName: customer.companyName ?? "",
  };
}

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const overlay = useDisclosure<CustomerDetailOverlay>();
  const canReadOrders = useCanPermission("orders:read");
  const queryPrefixBase = id ? `customer_${id}` : "customer";
  const ordersList = useListParams({ queryPrefix: `${queryPrefixBase}_orders` });
  const activityList = useListParams({ queryPrefix: `${queryPrefixBase}_activity` });

  const isEditOpen = overlay.isOpen && overlay.data?.type === "edit";
  const isAddressOpen = overlay.isOpen && overlay.data?.type === "address";

  const { data, isLoading, error, refetch } = useCustomerDetail(id);
  const { updateMutation, addAddressMutation, deleteMutation } = useCustomerDetailActions(id ?? "");

  const customer = data?.customer;
  const ordersQuery = useOrdersList(
    {
      customerId: customer?.id,
      q: ordersList.debouncedSearch || undefined,
      limit: DEFAULT_PAGE_SIZE,
      offset: ordersList.offset,
    },
    canReadOrders && Boolean(customer?.id),
  );
  const ordersCount = ordersQuery.data?.count ?? 0;
  const ordersOffset = clampPaginationOffset(ordersList.offset, ordersCount, DEFAULT_PAGE_SIZE);
  const customerOrders = ordersQuery.data?.orders ?? [];

  const activity = useCustomerOrderActivity(
    customer?.id,
    { limit: DEFAULT_PAGE_SIZE, offset: activityList.offset },
    canReadOrders,
  );
  const activityCount = activity.data?.count ?? 0;
  const activityOffset = clampPaginationOffset(
    activityList.offset,
    activityCount,
    DEFAULT_PAGE_SIZE,
  );
  const activityEvents = activity.data?.events ?? [];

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
      countryCode: DEFAULT_COUNTRY_CODE,
    },
  });

  useEffect(() => {
    if (isEditOpen && customer) {
      editForm.reset(toEditCustomerFormValues(customer));
    }
  }, [customer, editForm, isEditOpen]);

  useEffect(() => {
    if (isAddressOpen) {
      addrForm.reset({
        addressName: "Home",
        address1: "",
        city: "",
        postalCode: "",
        countryCode: DEFAULT_COUNTRY_CODE,
      });
    }
  }, [addrForm, isAddressOpen]);

  useSyncPaginationOffset(
    ordersQuery.isLoading,
    Boolean(ordersQuery.error),
    ordersList.offset,
    ordersOffset,
    ordersList.setOffset,
  );

  useSyncPaginationOffset(
    activity.isLoading,
    Boolean(activity.error),
    activityList.offset,
    activityOffset,
    activityList.setOffset,
  );

  const handleUpdate = async (vals: EditCustomerFormValues) => {
    await updateMutation.mutateAsync(toCustomerUpdatePayload(vals));
    overlay.close();
  };

  const handleAddAddress = async (vals: CustomerAddressFormValues) => {
    await addAddressMutation.mutateAsync({
      addressName: vals.addressName || null,
      address1: vals.address1,
      city: vals.city,
      postalCode: vals.postalCode || null,
      countryCode: vals.countryCode.toLowerCase(),
      isDefaultShipping: (customer?.addresses.length ?? 0) === 0,
    });
    overlay.close();
  };

  if (isLoading) {
    return <CustomerDetailLoading />;
  }

  if (error) {
    return <QueryErrorState error={error} onRetry={() => void refetch()} />;
  }

  if (!customer) {
    return <NotFoundState label="Customer not found." />;
  }

  const displayName = formatPersonName(customer.firstName, customer.lastName, customer.email);

  const handleDelete = () => {
    void confirm({
      title: "Delete customer?",
      description: `${displayName} and their saved addresses will be permanently removed.`,
      confirmLabel: "Delete",
      variant: "danger",
      onConfirm: async () => {
        await deleteMutation.mutateAsync();
        navigate(ROUTES.customers);
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-semibold text-slate-900">
            {formatPersonName(customer.firstName, customer.lastName, customer.email)}
          </h1>
          <p className="text-xs text-slate-500">{customer.email}</p>
        </div>
        <PermissionGate permission="customers:write">
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button variant="secondary" onClick={() => overlay.open({ type: "edit" })}>
              Edit
            </Button>
            <Button variant="danger" disabled={deleteMutation.isPending} onClick={handleDelete}>
              <Trash2 className="h-4 w-4" />
              Delete
            </Button>
          </div>
        </PermissionGate>
      </div>

      <div className="space-y-6">
        <CustomerProfileCard customer={customer} />

        <CustomerAddressesCard
          addresses={customer.addresses}
          onAddAddress={() => overlay.open({ type: "address" })}
        />

        <CustomerGroupsCard groups={customer.groups} />

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Orders</h2>
            {canReadOrders && !ordersQuery.isLoading && !ordersQuery.error && (
              <span className="text-xs text-slate-400">
                {ordersCount} {ordersCount === 1 ? "order" : "orders"}
              </span>
            )}
          </div>
          {canReadOrders ? (
            <DataTable
              rows={customerOrders}
              columns={CUSTOMER_ORDER_COLUMNS}
              rowKey={(order) => order.id}
              onRowClick={(order) => navigate(ROUTES.orderDetail(order.id))}
              loading={ordersQuery.isLoading}
              error={ordersQuery.error}
              onRetry={() => void ordersQuery.refetch()}
              count={ordersCount}
              limit={DEFAULT_PAGE_SIZE}
              offset={ordersOffset}
              onPageChange={ordersList.setOffset}
              searchValue={ordersList.search}
              onSearchChange={ordersList.setSearch}
              searchableName="order"
              emptyTitle="No orders yet"
              emptyDescription="Orders placed by this customer will appear here."
            />
          ) : (
            <Card className="text-xs text-slate-500">
              Order history requires orders:read permission.
            </Card>
          )}
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Activity</h2>
            {canReadOrders && !activity.isLoading && !activity.error && (
              <span className="text-xs text-slate-400">{activityCount} events</span>
            )}
          </div>
          {canReadOrders ? (
            <DataTable
              rows={activityEvents}
              columns={ACTIVITY_COLUMNS}
              rowKey={(event) => event.id}
              loading={activity.isLoading}
              error={activity.error}
              onRetry={() => void activity.refetch()}
              count={activityCount}
              limit={DEFAULT_PAGE_SIZE}
              offset={activityOffset}
              onPageChange={activityList.setOffset}
              emptyTitle="No activity yet"
              emptyDescription="Order events will appear here."
            />
          ) : (
            <Card className="text-xs text-slate-500">
              Order activity requires orders:read permission.
            </Card>
          )}
        </section>
      </div>

      <Drawer
        open={isEditOpen}
        onClose={overlay.close}
        title="Edit Customer Profile"
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              Cancel
            </Button>
            <Button type="submit" form="edit-customer-form" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </>
        }
      >
        <form
          id="edit-customer-form"
          onSubmit={editForm.handleSubmit(handleUpdate)}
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
        open={isAddressOpen}
        onClose={overlay.close}
        title="Add Customer Address"
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              Cancel
            </Button>
            <Button type="submit" form="add-address-form" disabled={addAddressMutation.isPending}>
              {addAddressMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </>
        }
      >
        <form
          id="add-address-form"
          onSubmit={addrForm.handleSubmit(handleAddAddress)}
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
          <Field label="Country" required error={addrForm.formState.errors.countryCode?.message}>
            <Controller
              control={addrForm.control}
              name="countryCode"
              render={({ field }) => (
                <Select
                  value={(field.value ?? "").toLowerCase()}
                  onValueChange={field.onChange}
                  options={[...COUNTRY_OPTIONS]}
                  placeholder="Select country"
                  invalid={Boolean(addrForm.formState.errors.countryCode)}
                />
              )}
            />
          </Field>
        </form>
      </Drawer>
    </div>
  );
}
