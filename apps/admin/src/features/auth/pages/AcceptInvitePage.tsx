import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconAlertCircle as AlertCircle,
  IconShieldCheck as ShieldCheck,
} from "@tabler/icons-react";
import { Badge, Button, Card, Field, Input, Skeleton, ZayLogo } from "@zay/ui";
import { useForm } from "react-hook-form";
import { Link, useSearchParams } from "react-router-dom";
import { APP_NAME } from "@/shared/constants/brand";
import { useAcceptInvite, useInvitePreview } from "../hooks/useInvite";
import { type AcceptInviteFormValues, acceptInviteSchema } from "../schemas/auth.schema";

export function AcceptInvitePage() {
  const [searchParams] = useSearchParams();

  const token = searchParams.get("token")?.trim() ?? "";
  const { invite, loadError, loading } = useInvitePreview(token);
  const onSubmit = useAcceptInvite(token);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AcceptInviteFormValues>({
    resolver: zodResolver(acceptInviteSchema),
    defaultValues: { name: "", password: "", confirmPassword: "" },
  });

  const renderContent = () => {
    if (loading) {
      return (
        <div className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      );
    }

    if (loadError || !invite) {
      return (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-xl bg-rose-50 p-3.5 text-xs text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>{loadError ?? "Invite link is invalid."}</p>
          </div>
          <Link to="/login" className="block w-full">
            <Button variant="secondary" className="w-full">
              Back to Sign In
            </Button>
          </Link>
        </div>
      );
    }

    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-3 text-xs">
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500">Invited account</p>
            <p className="truncate font-semibold text-slate-900">{invite.email}</p>
          </div>
          <Badge variant="accent">
            <ShieldCheck className="h-3 w-3" />
            {invite.roleName}
          </Badge>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <Field label="Full Name" required error={errors.name?.message}>
            <Input {...register("name")} placeholder="Su Su" autoComplete="name" />
          </Field>
          <Field label="Password" required error={errors.password?.message}>
            <Input
              type="password"
              {...register("password")}
              placeholder="Minimum 8 characters"
              autoComplete="new-password"
            />
          </Field>
          <Field label="Confirm Password" required error={errors.confirmPassword?.message}>
            <Input
              type="password"
              {...register("confirmPassword")}
              placeholder="Re-enter password"
              autoComplete="new-password"
            />
          </Field>
          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? "Creating account..." : "Accept Invite & Sign In"}
          </Button>
        </form>
      </>
    );
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 sm:p-6">
      <Card className="w-full max-w-md space-y-6">
        <div className="flex items-center gap-3">
          <ZayLogo variant="admin" size={40} />
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-slate-900">Join {APP_NAME}</h1>
            <p className="text-xs text-slate-500">Accept your team invitation</p>
          </div>
        </div>

        {renderContent()}
      </Card>
    </div>
  );
}
