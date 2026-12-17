import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconArrowLeft as ArrowLeft,
  IconMapPin as MapPin,
  IconPlus as Plus,
  IconTrash as Trash2,
} from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import { Badge, Button, Card, Drawer, Field, Input } from "@zay/ui";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import {
  DetailLoadingSkeleton,
  NotFoundCard,
  QueryErrorCard,
} from "@/shared/components/QueryState";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { formatDateTime, formatPersonName } from "@/shared/lib/format";
import { useCustomerDetail, useCustomerDetailActions } from "../hooks/useCustomers";
import {
  type CustomerAddressFormValues,
  customerAddressFormSchema,
  type EditCustomerFormValues,
  editCustomerFormSchema,
} from "../schemas/customer.schema";

type CustomerDetailOverlay = { type: "edit" } | { type: "address" };

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const overlay = useDisclosure<CustomerDetailOverlay>();

  const isEditOpen = overlay.isOpen && overlay.data?.type === "edit";
  const isAddressOpen = overlay.isOpen && overlay.data?.type === "address";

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
    if (isEditOpen && customer) {
      editForm.reset({
        firstName: customer.firstName ?? "",
        lastName: customer.lastName ?? "",
        phone: customer.phone ?? "",
        companyName: customer.companyName ?? "",
      });
    }
  }, [customer, editForm, isEditOpen]);

  useEffect(() => {
    if (isAddressOpen) {
      addrForm.reset({
        addressName: "Home",
        address1: "",
        city: "",
        postalCode: "",
        countryCode: "us",
      });
    }
  }, [addrForm, isAddressOpen]);

  async function onUpdate(vals: EditCustomerFormValues) {
    await updateMutation.mutateAsync({
      firstName: vals.firstName || null,
      lastName: vals.lastName || null,
      phone: vals.phone || null,
      companyName: vals.companyName || null,
    });
    overlay.close();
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
    overlay.close();
  }

  function handleDelete() {
    if (!customer) {
      return;
    }

    const label = formatPersonName(customer.firstName, customer.lastName, customer.email);

    void confirm({
      title: "Delete customer?",
      description: `${label} and their saved addresses will be permanently removed.`,
      confirmLabel: "Delete Customer",
      variant: "danger",
      onConfirm: async () => {
        await deleteMutation.mutateAsync();
        navigate("/customers");
      },
    });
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
              {formatPersonName(customer.firstName, customer.lastName, customer.email)}
            </h1>
            <p className="text-xs text-slate-500">{customer.email}</p>
          </div>
        </div>
        <PermissionGate permission="customers:write">
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => overlay.open({ type: "edit" })}>
              Edit Profile
            </Button>
            <Button variant="danger" disabled={deleteMutation.isPending} onClick={handleDelete}>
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
                <Button size="sm" onClick={() => overlay.open({ type: "address" })}>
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
        open={isEditOpen}
        onClose={overlay.close}
        title="Edit Customer Profile"
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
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
        open={isAddressOpen}
        onClose={overlay.close}
        title="Add Customer Address"
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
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
