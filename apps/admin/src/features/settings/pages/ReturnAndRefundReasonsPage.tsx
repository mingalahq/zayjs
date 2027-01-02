import { zodResolver } from "@hookform/resolvers/zod";
import { IconPlus as Plus, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate } from "@/shared/rbac";
import { Button, Card, Input, PageHeader } from "@zay/ui";
import { useForm } from "react-hook-form";
import {
  useReasonMutations,
  useReturnAndRefundReasons,
} from "@/features/settings/hooks/useCatalogAndOperations";
import {
  type RefundReasonFormValues,
  type ReturnReasonFormValues,
  refundReasonFormSchema,
  returnReasonFormSchema,
} from "@/features/settings/schemas/settings-schema";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { QueryErrorState } from "@/shared/components/QueryState";
import { ActionsMenu } from "@/shared/components/ActionsMenu";

export function ReturnAndRefundReasonsPage() {
  const confirm = useConfirm();

  const returnReasonForm = useForm<ReturnReasonFormValues>({
    resolver: zodResolver(returnReasonFormSchema),
    defaultValues: { value: "", label: "" },
  });
  const refundReasonForm = useForm<RefundReasonFormValues>({
    resolver: zodResolver(refundReasonFormSchema),
    defaultValues: { label: "" },
  });

  const { returnQuery, refundQuery } = useReturnAndRefundReasons();
  const { createReturnReason, deleteReturnReason, createRefundReason, deleteRefundReason } =
    useReasonMutations();

  const handleAddReturn = async (values: ReturnReasonFormValues) => {
    await createReturnReason.mutateAsync(values);
    returnReasonForm.reset();
  };

  const handleAddRefund = async (values: RefundReasonFormValues) => {
    await createRefundReason.mutateAsync(values);
    refundReasonForm.reset();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Refund Reasons"
        description="Standardize reason codes used when processing returns and refunds."
      />

      {returnQuery.isError || refundQuery.isError ? (
        <QueryErrorState
          title="Unable to load return and refund reasons"
          error={returnQuery.error ?? refundQuery.error}
          onRetry={() => {
            if (returnQuery.isError) {
              void returnQuery.refetch();
            }
            if (refundQuery.isError) {
              void refundQuery.refetch();
            }
          }}
        />
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Return Reasons</h2>
          <PermissionGate permission="settings:manage">
            <form
              onSubmit={returnReasonForm.handleSubmit(handleAddReturn)}
              className="space-y-1.5"
              noValidate
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  {...returnReasonForm.register("value")}
                  aria-label="Return reason code"
                  placeholder="code (wrong_size)"
                  className="w-full shrink-0 sm:w-36"
                />
                <Input
                  {...returnReasonForm.register("label")}
                  aria-label="Return reason label"
                  placeholder="Label (Wrong Size)"
                />
                <Button
                  type="submit"
                  size="sm"
                  className="shrink-0"
                  disabled={createReturnReason.isPending}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              </div>
              {(returnReasonForm.formState.errors.value ||
                returnReasonForm.formState.errors.label) && (
                <p role="alert" className="text-xs text-rose-600">
                  {returnReasonForm.formState.errors.value?.message ??
                    returnReasonForm.formState.errors.label?.message}
                </p>
              )}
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
                  <ActionsMenu
                    ariaLabel={`Actions for return reason ${r.label}`}
                    groups={[
                      [
                        {
                          disabled: deleteReturnReason.isPending,
                          destructive: true,
                          label: "Delete",
                          icon: <Trash2 className="h-3.5 w-3.5" />,
                          onSelect: () => {
                            void confirm({
                              title: "Delete Return Reason",
                              description: `Delete return reason "${r.label}" (${r.value})?`,
                              confirmLabel: "Delete",
                              onConfirm: async () => {
                                await deleteReturnReason.mutateAsync(r.id);
                              },
                            });
                          },
                        },
                      ],
                    ]}
                  />
                </PermissionGate>
              </div>
            ))}
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Refund Reasons</h2>
          <PermissionGate permission="settings:manage">
            <form
              onSubmit={refundReasonForm.handleSubmit(handleAddRefund)}
              className="space-y-1.5"
              noValidate
            >
              <div className="flex gap-2">
                <Input
                  {...refundReasonForm.register("label")}
                  aria-label="Refund reason label"
                  placeholder="Label (Damaged in transit)"
                />
                <Button
                  type="submit"
                  size="sm"
                  className="shrink-0"
                  disabled={createRefundReason.isPending}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              </div>
              {refundReasonForm.formState.errors.label && (
                <p role="alert" className="text-xs text-rose-600">
                  {refundReasonForm.formState.errors.label.message}
                </p>
              )}
            </form>
          </PermissionGate>
          <div className="divide-y divide-slate-100">
            {(refundQuery.data?.refund_reasons ?? []).map((r) => (
              <div key={r.id} className="flex items-center justify-between py-2.5 text-xs">
                <p className="font-medium text-slate-900">{r.label}</p>
                <PermissionGate permission="settings:manage">
                  <ActionsMenu
                    ariaLabel={`Actions for refund reason ${r.label}`}
                    groups={[
                      [
                        {
                          disabled: deleteRefundReason.isPending,
                          destructive: true,
                          label: "Delete",
                          icon: <Trash2 className="h-3.5 w-3.5" />,
                          onSelect: () => {
                            void confirm({
                              title: "Delete Refund Reason",
                              description: `Delete refund reason "${r.label}"?`,
                              confirmLabel: "Delete",
                              onConfirm: async () => {
                                await deleteRefundReason.mutateAsync(r.id);
                              },
                            });
                          },
                        },
                      ],
                    ]}
                  />
                </PermissionGate>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
