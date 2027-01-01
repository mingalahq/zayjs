import { Input as BaseInput } from "@base-ui/react/input";
import { IconEye as Eye, IconEyeOff as EyeOff } from "@tabler/icons-react";
import { type ComponentPropsWithoutRef, forwardRef, useState } from "react";
import { cn } from "#utils";

export type ControlSize = "sm" | "md" | "lg";

export interface InputProps extends Omit<ComponentPropsWithoutRef<typeof BaseInput>, "size"> {
  size?: ControlSize;
  invalid?: boolean;
  showPasswordToggle?: boolean;
}

const SIZE_CLASSES: Record<ControlSize, string> = {
  sm: "px-2.5 py-1.5 text-xs",
  md: "px-3.5 py-2 text-sm",
  lg: "px-4 py-2.5 text-base",
};

const PASSWORD_PADDING_CLASSES: Record<ControlSize, string> = {
  sm: "pr-8",
  md: "pr-10",
  lg: "pr-11",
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
  {
    className,
    size = "md",
    invalid,
    showPasswordToggle = true,
    type,
    disabled,
    "aria-invalid": ariaInvalid,
    ...props
  },
  ref,
) {
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const isInvalid = Boolean(invalid || ariaInvalid === true || ariaInvalid === "true");
  const isPasswordWithToggle = type === "password" && showPasswordToggle;

  if (!isPasswordWithToggle) {
    return (
      <BaseInput
        ref={ref}
        type={type}
        disabled={disabled}
        {...getInvalidProps(isInvalid)}
        className={cn(CONTROL_BASE_CLASSES, SIZE_CLASSES[size], className)}
        {...props}
      />
    );
  }

  return (
    <div className="relative w-full">
      <BaseInput
        ref={ref}
        type={isPasswordVisible ? "text" : "password"}
        disabled={disabled}
        {...getInvalidProps(isInvalid)}
        className={cn(
          CONTROL_BASE_CLASSES,
          SIZE_CLASSES[size],
          PASSWORD_PADDING_CLASSES[size],
          className,
        )}
        {...props}
      />
      <button
        type="button"
        disabled={disabled}
        aria-label={isPasswordVisible ? "Hide password" : "Show password"}
        aria-pressed={isPasswordVisible}
        onClick={() => setIsPasswordVisible((prev) => !prev)}
        className="absolute top-1/2 right-2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[var(--zay-fg-subtle,#94a3b8)] transition hover:bg-[var(--zay-bg-muted,#f1f5f9)] hover:text-[var(--zay-fg,#0f172a)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--zay-ring,#0f172a)] disabled:pointer-events-none disabled:opacity-50"
      >
        {isPasswordVisible ? (
          <EyeOff className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Eye className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
    </div>
  );
});
