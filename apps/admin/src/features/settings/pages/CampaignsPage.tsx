import { zodResolver } from "@hookform/resolvers/zod";
import { IconPlus as Plus, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate } from "@/shared/rbac";
import type { CampaignDTO } from "@zay/types";
import { Button, Drawer, Field, Input, PageHeader, Select } from "@zay/ui";
import { useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { usePromotionsList } from "@/features/promotions/hooks/usePromotions";
import {
  useCampaignMutations,
  useCampaigns,
} from "@/features/settings/hooks/useCatalogAndOperations";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { RowActionsMenu } from "@/shared/components/RowActionsMenu";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatDateTime } from "@/shared/lib/format";
import { type CampaignFormValues, campaignFormSchema } from "../schemas/settings-schema";

export function CampaignsPage() {
  const list = useListParams();

  const query = useCampaigns({
    q: list.debouncedSearch || undefined,
    sort: list.sortKey || undefined,
    direction: list.sortDirection,
  });
  const promotionsQuery = usePromotionsList({ limit: 100 });

  const promoCodesByCampaignId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const promo of promotionsQuery.data?.promotions ?? []) {
      if (!promo.campaignId) {
        continue;
      }
      const existing = map.get(promo.campaignId);
      if (existing) {
        existing.push(promo.code);
      } else {
        map.set(promo.campaignId, [promo.code]);
      }
    }
    return map;
  }, [promotionsQuery.data?.promotions]);

  const createDrawer = useDisclosure();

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

  const handleCreate = async (vals: CampaignFormValues) => {
    await createMutation.mutateAsync({
      name: vals.name,
      campaignIdentifier: vals.campaignIdentifier,
      description: vals.description || null,
      budgetType: vals.budgetType,
      budgetLimit: vals.budgetLimit ?? null,
    });
    createDrawer.close();
    form.reset();
  };

  const { mutate: deleteCampaign } = deleteMutation;

  const columns = useMemo<DataTableColumn<CampaignDTO>[]>(
    () => [
      {
        key: "name",
        header: "Campaign",
        maxWidth: 220,
        sortable: true,
        sortValue: (c) => c.name,
        text: (c) => `${c.name} ${c.campaignIdentifier} ${c.description ?? ""}`,
        render: (c) => (
          <div>
            <p className="font-medium text-slate-900">{c.name}</p>
            <p className="font-mono text-xs text-slate-400">{c.campaignIdentifier}</p>
          </div>
        ),
      },
      {
        key: "promotions",
        header: "Promotions",
        render: (c) => {
          const codes = promoCodesByCampaignId.get(c.id) ?? [];
          return codes.length === 0 ? (
            <span className="text-xs text-slate-400">—</span>
          ) : (
            <span className="font-mono text-xs text-slate-600">{codes.join(", ")}</span>
          );
        },
      },
      {
        key: "budget",
        header: "Budget",
        sortable: true,
        sortValue: (c) => c.budgetUsed,
        text: (c) => `${c.budgetUsed} ${c.budgetLimit ?? "unlimited"} ${c.budgetType}`,
        render: (c) => (
          <span className="text-xs tabular-nums text-slate-600">
            {c.budgetUsed} / {c.budgetLimit ?? "∞"} ({c.budgetType})
          </span>
        ),
      },
      {
        key: "createdAt",
        header: "Created",
        nowrap: true,
        sortable: true,
        sortValue: (c) => c.createdAt,
        render: (c) => (
          <span className="text-xs text-slate-500">{formatDateTime(c.createdAt)}</span>
        ),
      },
      {
        key: "actions",
        header: "",
        align: "right",
        render: (c) => (
          <PermissionGate permission="products:write">
            <RowActionsMenu
              ariaLabel={`Actions for campaign ${c.name}`}
              groups={[
                [
                  {
                    destructive: true,
                    label: "Delete",
                    icon: <Trash2 className="h-3.5 w-3.5" />,
                    onSelect: () => deleteCampaign(c.id),
                  },
                ],
              ]}
            />
          </PermissionGate>
        ),
      },
    ],
    [deleteCampaign, promoCodesByCampaignId],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campaigns"
        description="Track promotional budgets, redemption caps, and campaign schedules."
        actions={
          <PermissionGate permission="products:write">
            <Button onClick={createDrawer.open}>
              <Plus className="h-4 w-4" />
              Create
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
        count={query.data?.count ?? query.data?.campaigns.length ?? 0}
        searchValue={list.search}
        onSearchChange={list.setSearch}
        searchableName="campaign name or identifier"
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        emptyTitle="No campaigns yet"
        emptyDescription="Group promo codes under campaigns with budgets."
      />

      <Drawer
        open={createDrawer.isOpen}
        onClose={createDrawer.close}
        title="Create Campaign"
        footer={
          <>
            <Button variant="secondary" onClick={createDrawer.close}>
              Cancel
            </Button>
            <Button type="submit" form="campaign-form" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </>
        }
      >
        <form
          id="campaign-form"
          onSubmit={form.handleSubmit(handleCreate)}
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
