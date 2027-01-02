"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, Button, Card, Field, Input } from "@zay/ui";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { useLookupOrder } from "@/features/orders/hooks/useOrders";
import {
  type TrackOrderFormValues,
  trackOrderSchema,
} from "@/features/orders/schemas/orders-schema";
import { ZayApiError } from "@/shared/api/client";
import { ROUTES } from "@/shared/constants/routes";

function formatLookupError(err: unknown): string {
  if (err instanceof ZayApiError && err.status === 404) {
    return "We couldn't find an order matching that number and email.";
  }

  if (err instanceof ZayApiError && err.status === 429) {
    return "Too many lookup attempts. Please wait a moment and try again.";
  }

  return "Unable to look up your order right now. Please try again.";
}

export function TrackOrderForm() {
  const lookupMutation = useLookupOrder();

  const form = useForm<TrackOrderFormValues>({
    resolver: zodResolver(trackOrderSchema),
    defaultValues: {
      orderNumber: "",
      email: "",
    },
  });

  const handleTrackOrder = (values: TrackOrderFormValues) => {
    lookupMutation.mutate(values);
  };

  return (
    <Card className="mx-auto w-full max-w-md space-y-6 p-6 sm:p-8">
      <div className="space-y-1.5">
        <h1 className="text-xl font-semibold tracking-tight text-neutral-950">Track your order</h1>
        <p className="text-sm text-neutral-500">
          Enter your order number and checkout email to view live order and shipping status.
        </p>
      </div>

      {lookupMutation.isError && (
        <Alert variant="danger">{formatLookupError(lookupMutation.error)}</Alert>
      )}

      <form onSubmit={form.handleSubmit(handleTrackOrder)} className="space-y-4" noValidate>
        <Field label="Order number" required error={form.formState.errors.orderNumber?.message}>
          <Input
            {...form.register("orderNumber")}
            placeholder="#0042"
            autoComplete="off"
            invalid={Boolean(form.formState.errors.orderNumber)}
          />
        </Field>

        <Field label="Email address" required error={form.formState.errors.email?.message}>
          <Input
            type="email"
            {...form.register("email")}
            placeholder="kyawkyaw@example.com"
            autoComplete="email"
            invalid={Boolean(form.formState.errors.email)}
          />
        </Field>

        <Button type="submit" className="w-full" disabled={lookupMutation.isPending}>
          {lookupMutation.isPending ? "Finding order..." : "Track order"}
        </Button>
      </form>

      <p className="text-center text-xs text-neutral-500">
        Have an account?{" "}
        <Link href={ROUTES.account} className="font-medium text-neutral-900 underline">
          Sign in to view all orders
        </Link>
      </p>
    </Card>
  );
}
