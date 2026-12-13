import { zodResolver } from "@hookform/resolvers/zod";
import { PermissionGate } from "@zay/admin-sdk";
import type { CampaignDTO } from "@zay/types";
import { Badge, Button, Card, Drawer, Field, Input, PageHeader, Select } from "@zay/ui";
import { Megaphone, Plus, Tag, Trash2 } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import {
  useCampaignMutations,
  useCampaigns,
  useCatalogTaxonomyMutations,
  useProductTypesAndTags,
  useReasonMutations,
  useReturnAndRefundReasons,
} from "@/features/settings/hooks/useCatalogAndOperations";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { formatDateTime } from "@/shared/lib/format";
import { type CampaignFormValues, campaignFormSchema } from "../schemas/settings.schema";

export function CampaignsPage() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const query = useCampaigns();
  const { createMutation, deleteMutation } = useCampaignMutations();

  const form = useForm<CampaignFormValues>({
    resolver: zodResolver(campaignFormSchema),
    defaultValues: {
      name: "",
      campaignIdentifier: "",
      description: "",
      budgetType: "usage",
      budgetLimit: 100,
    },
  });

  async function onCreate(vals: CampaignFormValues) {
    await createMutation.mutateAsync({
      name: vals.name,
      campaignIdentifier: vals.campaignIdentifier,
      description: vals.description || null,
      budgetType: vals.budgetType,
      budgetLimit: vals.budgetLimit ?? null,
    });
    setDrawerOpen(false);
    form.reset();
  }

  const columns: DataTableColumn<CampaignDTO>[] = [
    {
      key: "name",
      header: "Campaign",
      render: (c) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <Megaphone className="h-4 w-4" />
          </div>
          <div>
            <p className="font-medium text-slate-900">{c.name}</p>
            <p className="font-mono text-xs text-slate-400">{c.campaignIdentifier}</p>
          </div>
        </div>
      ),
    },
    {
      key: "budget",
      header: "Budget",
      render: (c) => (
        <Badge variant="accent">
          {c.budgetUsed} / {c.budgetLimit ?? "∞"} ({c.budgetType})
        </Badge>
      ),
    },
    {
      key: "createdAt",
      header: "Created",
      render: (c) => <span className="text-xs text-slate-500">{formatDateTime(c.createdAt)}</span>,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (c) => (
        <PermissionGate permission="products:write">
          <Button size="sm" variant="danger" onClick={() => deleteMutation.mutate(c.id)}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </PermissionGate>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campaigns"
        description="Track promotional budgets, redemption caps, and campaign schedules."
        actions={
          <PermissionGate permission="products:write">
            <Button onClick={() => setDrawerOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Campaign
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={query.data?.campaigns ?? []}
        columns={columns}
        rowKey={(c) => c.id}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        emptyTitle="No campaigns yet"
        emptyDescription="Group promo codes under campaigns with budgets."
      />

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Create Campaign"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="campaign-form" disabled={createMutation.isPending}>
              Create Campaign
            </Button>
          </>
        }
      >
        <form
          id="campaign-form"
          onSubmit={form.handleSubmit(onCreate)}
          className="space-y-4"
          noValidate
        >
          <Field label="Campaign Name" required error={form.formState.errors.name?.message}>
            <Input {...form.register("name")} placeholder="e.g. Launch Sale" />
          </Field>
          <Field
            label="Identifier"
            required
            error={form.formState.errors.campaignIdentifier?.message}
          >
            <Input {...form.register("campaignIdentifier")} placeholder="launch-2026" />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Budget Type">
              <Controller
                control={form.control}
                name="budgetType"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={(v) => field.onChange(v)}
                    options={[
                      { value: "usage", label: "Usage Count" },
                      { value: "spend", label: "Spend Limit" },
                    ]}
                  />
                )}
              />
            </Field>
            <Field
              label="Budget Limit"
              hint="Leave blank for unlimited"
              error={form.formState.errors.budgetLimit?.message}
            >
              <Input type="number" {...form.register("budgetLimit")} />
            </Field>
          </div>
          <Field label="Description">
            <Input {...form.register("description")} placeholder="Optional notes" />
          </Field>
        </form>
      </Drawer>
    </div>
  );
}

export function CatalogTaxonomySettingsPage() {
  const [typeInput, setTypeInput] = useState("");
  const [tagInput, setTagInput] = useState("");
  const { typesQuery, tagsQuery } = useProductTypesAndTags();
  const { createType, deleteType, createTag, deleteTag } = useCatalogTaxonomyMutations();

  async function addType(e: React.FormEvent) {
    e.preventDefault();

    if (!typeInput.trim()) {
      return;
    }

    await createType.mutateAsync(typeInput.trim());
    setTypeInput("");
  }

  async function addTag(e: React.FormEvent) {
    e.preventDefault();

    if (!tagInput.trim()) {
      return;
    }

    await createTag.mutateAsync(tagInput.trim());
    setTagInput("");
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Product Types & Tags"
        description="Organize catalog products with reusable types and merchandising tags."
      />

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Product Types</h2>
          <PermissionGate permission="products:write">
            <form onSubmit={addType} className="flex gap-2">
              <Input
                value={typeInput}
                onChange={(e) => setTypeInput(e.target.value)}
                placeholder="e.g. Apparel, Accessories"
              />
              <Button type="submit" size="sm" disabled={createType.isPending}>
                <Plus className="h-3.5 w-3.5" />
                Add
              </Button>
            </form>
          </PermissionGate>
          <div className="flex flex-wrap gap-2">
            {(typesQuery.data?.product_types ?? []).map((t) => (
              <div
                key={t.id}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-50 px-3 py-1.5 text-xs ring-1 ring-slate-200/70"
              >
                <span className="font-medium text-slate-800">{t.value}</span>
                <PermissionGate permission="products:write">
                  <button
                    type="button"
                    onClick={() => deleteType.mutate(t.id)}
                    className="cursor-pointer text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </PermissionGate>
              </div>
            ))}
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Product Tags</h2>
          <PermissionGate permission="products:write">
            <form onSubmit={addTag} className="flex gap-2">
              <Input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                placeholder="e.g. Organic, Bestseller"
              />
              <Button type="submit" size="sm" disabled={createTag.isPending}>
                <Tag className="h-3.5 w-3.5" />
                Add
              </Button>
            </form>
          </PermissionGate>
          <div className="flex flex-wrap gap-2">
            {(tagsQuery.data?.product_tags ?? []).map((t) => (
              <div
                key={t.id}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-50 px-3 py-1.5 text-xs ring-1 ring-slate-200/70"
              >
                <span className="font-medium text-slate-800">{t.value}</span>
                <PermissionGate permission="products:write">
                  <button
                    type="button"
                    onClick={() => deleteTag.mutate(t.id)}
                    className="cursor-pointer text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </PermissionGate>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

export function ReturnAndRefundReasonsPage() {
  const [retValue, setRetValue] = useState("");
  const [retLabel, setRetLabel] = useState("");
  const [refLabel, setRefLabel] = useState("");

  const { returnQuery, refundQuery } = useReturnAndRefundReasons();
  const { createReturnReason, deleteReturnReason, createRefundReason, deleteRefundReason } =
    useReasonMutations();

  async function onAddReturn(e: React.FormEvent) {
    e.preventDefault();

    if (!retValue.trim() || !retLabel.trim()) {
      return;
    }

    await createReturnReason.mutateAsync({
      value: retValue.trim(),
      label: retLabel.trim(),
    });
    setRetValue("");
    setRetLabel("");
  }

  async function onAddRefund(e: React.FormEvent) {
    e.preventDefault();

    if (!refLabel.trim()) {
      return;
    }

    await createRefundReason.mutateAsync({ label: refLabel.trim() });
    setRefLabel("");
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Refund Reasons"
        description="Standardize reason codes used when processing returns and refunds."
      />

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Return Reasons</h2>
          <PermissionGate permission="settings:manage">
            <form onSubmit={onAddReturn} className="flex gap-2">
              <Input
                value={retValue}
                onChange={(e) => setRetValue(e.target.value)}
                placeholder="code (wrong_size)"
                className="w-36"
              />
              <Input
                value={retLabel}
                onChange={(e) => setRetLabel(e.target.value)}
                placeholder="Label (Wrong Size)"
              />
              <Button type="submit" size="sm" disabled={createReturnReason.isPending}>
                <Plus className="h-3.5 w-3.5" />
                Add
              </Button>
            </form>
          </PermissionGate>
          <div className="divide-y divide-slate-100">
            {(returnQuery.data?.return_reasons ?? []).map((r) => (
              <div key={r.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <p className="font-medium text-slate-900">{r.label}</p>
                  <p className="font-mono text-slate-400">{r.value}</p>
                </div>
                <PermissionGate permission="settings:manage">
                  <button
                    type="button"
                    onClick={() => deleteReturnReason.mutate(r.id)}
                    className="cursor-pointer text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </PermissionGate>
              </div>
            ))}
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Refund Reasons</h2>
          <PermissionGate permission="settings:manage">
            <form onSubmit={onAddRefund} className="flex gap-2">
              <Input
                value={refLabel}
                onChange={(e) => setRefLabel(e.target.value)}
                placeholder="Label (Damaged in transit)"
              />
              <Button type="submit" size="sm" disabled={createRefundReason.isPending}>
                <Plus className="h-3.5 w-3.5" />
                Add
              </Button>
            </form>
          </PermissionGate>
          <div className="divide-y divide-slate-100">
            {(refundQuery.data?.refund_reasons ?? []).map((r) => (
              <div key={r.id} className="flex items-center justify-between py-2.5 text-xs">
                <p className="font-medium text-slate-900">{r.label}</p>
                <PermissionGate permission="settings:manage">
                  <button
                    type="button"
                    onClick={() => deleteRefundReason.mutate(r.id)}
                    className="cursor-pointer text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </PermissionGate>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
