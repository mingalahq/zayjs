"use client";

import { Button, Card, Field, Input } from "@zay/ui";
import type { UseFormReturn } from "react-hook-form";
import { useUpdateProfile } from "../hooks/useProfile";
import type { ProfileFormValues } from "../schemas/account.schema";

export function ProfileTab({
  email,
  profileForm,
}: {
  email: string;
  profileForm: UseFormReturn<ProfileFormValues>;
}) {
  const profileMutation = useUpdateProfile();

  return (
    <section id="account-panel-profile" role="tabpanel" aria-labelledby="account-tab-profile">
      <Card className="max-w-xl space-y-5">
        <div>
          <h2 className="text-base font-semibold text-neutral-950">Profile details</h2>
          <p className="text-xs text-neutral-500">
            Keep your contact information up to date for deliveries.
          </p>
        </div>

        <form
          onSubmit={profileForm.handleSubmit((vals) => profileMutation.mutate(vals))}
          className="space-y-4"
          noValidate
        >
          <Field label="Email">
            <Input value={email} disabled className="bg-neutral-50 text-neutral-500" />
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="First name" error={profileForm.formState.errors.firstName?.message}>
              <Input {...profileForm.register("firstName")} placeholder="Kyaw" />
            </Field>
            <Field label="Last name" error={profileForm.formState.errors.lastName?.message}>
              <Input {...profileForm.register("lastName")} placeholder="Kyaw" />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Phone" error={profileForm.formState.errors.phone?.message}>
              <Input {...profileForm.register("phone")} placeholder="+95 9..." />
            </Field>
            <Field
              label="Company (optional)"
              error={profileForm.formState.errors.companyName?.message}
            >
              <Input {...profileForm.register("companyName")} placeholder="Acme Co." />
            </Field>
          </div>

          <div className="pt-1">
            <Button type="submit" disabled={profileMutation.isPending}>
              {profileMutation.isPending ? "Saving..." : "Save profile"}
            </Button>
          </div>
        </form>
      </Card>
    </section>
  );
}
