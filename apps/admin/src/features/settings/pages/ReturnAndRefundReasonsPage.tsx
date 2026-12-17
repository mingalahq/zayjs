import { IconPlus as Plus, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import { Button, Card, Input, PageHeader } from "@zay/ui";
import { useState } from "react";
import {
  useReasonMutations,
  useReturnAndRefundReasons,
} from "@/features/settings/hooks/useCatalogAndOperations";
import { useConfirm } from "@/shared/components/ConfirmProvider";

export function ReturnAndRefundReasonsPage() {
  const confirm = useConfirm();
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
                    disabled={deleteReturnReason.isPending}
                    onClick={() => {
                      void confirm({
                        title: "Delete Return Reason",
                        description: `Delete return reason "${r.label}" (${r.value})?`,
                        confirmLabel: "Delete Reason",
                        onConfirm: async () => {
                          await deleteReturnReason.mutateAsync(r.id);
                        },
                      });
                    }}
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
                    disabled={deleteRefundReason.isPending}
                    onClick={() => {
                      void confirm({
                        title: "Delete Refund Reason",
                        description: `Delete refund reason "${r.label}"?`,
                        confirmLabel: "Delete Reason",
                        onConfirm: async () => {
                          await deleteRefundReason.mutateAsync(r.id);
                        },
                      });
                    }}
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
