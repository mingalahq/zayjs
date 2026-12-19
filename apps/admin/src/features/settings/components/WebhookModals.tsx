import { IconCheck as Check, IconCopy as Copy } from "@tabler/icons-react";
import type { WebhookEndpointDTO } from "@zay/types";
import { Button, Checkbox, DialogModal, Drawer, Field, Input } from "@zay/ui";
import type { UseFormReturn } from "react-hook-form";
import type { CreateWebhookFormValues } from "../schemas/settings.schema";

export interface WebhookModalsProps {
  isCreateOpen: boolean;
  createdSecret: WebhookEndpointDTO | null;
  copiedSecret: boolean;
  eventPresets: readonly string[];
  selectedEvents: string[];
  form: UseFormReturn<CreateWebhookFormValues>;
  isCreating: boolean;
  onClose: () => void;
  onCreate: (vals: CreateWebhookFormValues) => void | Promise<void>;
  onCopySecret: (secret: string) => void;
}

export function WebhookModals({
  isCreateOpen,
  createdSecret,
  copiedSecret,
  eventPresets,
  selectedEvents,
  form,
  isCreating,
  onClose,
  onCreate,
  onCopySecret,
}: WebhookModalsProps) {
  return (
    <>
      <Drawer
        open={isCreateOpen}
        onClose={onClose}
        title="Add Webhook Endpoint"
        description="Payloads are signed with HMAC-SHA256 in the X-Zay-Signature header."
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="webhook-form" disabled={isCreating}>
              {isCreating ? "Creating..." : "Create Webhook"}
            </Button>
          </>
        }
      >
        <form
          id="webhook-form"
          onSubmit={form.handleSubmit(onCreate)}
          className="space-y-5"
          noValidate
        >
          <Field label="Endpoint URL" required error={form.formState.errors.url?.message}>
            <Input {...form.register("url")} placeholder="https://api.example.com/webhooks/zay" />
          </Field>

          <Field label="Description" error={form.formState.errors.description?.message}>
            <Input {...form.register("description")} placeholder="e.g. ERP fulfillment sync" />
          </Field>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-700">Subscribed Events</p>
            {form.formState.errors.events && (
              <p role="alert" className="text-xs text-rose-600">
                {form.formState.errors.events.message}
              </p>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {eventPresets.map((ev) => {
                const checked = selectedEvents.includes(ev);
                return (
                  <div
                    key={ev}
                    className="rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200/70"
                  >
                    <Checkbox
                      label={ev}
                      checked={checked}
                      onCheckedChange={(next) => {
                        const updated = next
                          ? [...selectedEvents, ev]
                          : selectedEvents.filter((item) => item !== ev);
                        form.setValue("events", updated, { shouldValidate: true });
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </form>
      </Drawer>

      <DialogModal
        open={Boolean(createdSecret)}
        onClose={onClose}
        ariaLabel="Save Webhook Signing Secret"
      >
        <div className="border-b border-slate-100 px-6 py-5">
          <h2 className="text-base font-semibold text-slate-900">Save Webhook Signing Secret</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            This secret is shown only once. Store it securely to verify X-Zay-Signature headers.
          </p>
        </div>
        {createdSecret && (
          <div className="space-y-3 px-6 py-5">
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-950 px-4 py-3 text-xs text-white">
              <code className="min-w-0 flex-1 truncate font-mono">{createdSecret.secret}</code>
              <Button
                size="sm"
                variant="secondary"
                className="shrink-0"
                onClick={() => onCopySecret(createdSecret.secret)}
              >
                {copiedSecret ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy
              </Button>
            </div>
            <p className="text-xs text-slate-500">
              Endpoint: <span className="break-all font-mono">{createdSecret.url}</span>
            </p>
          </div>
        )}
        <div className="flex items-center justify-end border-t border-slate-100 bg-slate-50/70 px-6 py-4">
          <Button onClick={onClose}>Done</Button>
        </div>
      </DialogModal>
    </>
  );
}
