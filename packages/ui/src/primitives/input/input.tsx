import { Input as BaseInput } from "@base-ui/react/input";
import { type ComponentPropsWithoutRef, forwardRef } from "react";
import { cn } from "#utils";

export type ControlSize = "sm" | "md" | "lg";

export interface InputProps extends Omit<ComponentPropsWithoutRef<typeof BaseInput>, "size"> {
  size?: ControlSize;
  invalid?: boolean;
}

const SIZE_CLASSES: Record<ControlSize, string> = {
  sm: "px-2.5 py-1.5 text-xs",
  md: "px-3.5 py-2 text-sm",
  lg: "px-4 py-2.5 text-base",
};

export const CONTROL_BASE_CLASSES =
  "w-full rounded-xl bg-[var(--zay-bg-subtle,#f8fafc)] text-[var(--zay-fg,#0f172a)] placeholder:text-[var(--zay-fg-subtle,#94a3b8)] ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))] transition focus:bg-[var(--zay-bg,#ffffff)] focus:outline-none focus:ring-2 focus:ring-[var(--zay-ring,#0f172a)] data-[invalid]:ring-[var(--zay-danger,#e11d48)] aria-[invalid=true]:ring-[var(--zay-danger,#e11d48)] disabled:cursor-not-allowed disabled:opacity-50";

/** Omits the attributes when valid so a surrounding `Field` can still mark the control invalid. */
export function getInvalidProps(isInvalid: boolean) {
  return isInvalid ? { "aria-invalid": true, "data-invalid": "" } : {};
}

/** Lets an explicit `aria-label` win over the label of a surrounding `Field`. */
export function getLabelProps(props: { "aria-label"?: string; "aria-labelledby"?: string }) {
  return props["aria-label"] && !props["aria-labelledby"] ? { "aria-labelledby": undefined } : {};
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, size = "md", invalid, "aria-invalid": ariaInvalid, ...props },
  ref,
) {
  const isInvalid = Boolean(invalid || ariaInvalid === true || ariaInvalid === "true");

  return (
    <BaseInput
      ref={ref}
      {...getInvalidProps(isInvalid)}
      className={cn(CONTROL_BASE_CLASSES, SIZE_CLASSES[size], className)}
      {...props}
    />
  );
});
