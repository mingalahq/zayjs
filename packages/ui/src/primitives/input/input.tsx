import { Input as BaseInput } from "@base-ui/react/input";
import { IconEye as Eye, IconEyeOff as EyeOff } from "@tabler/icons-react";
import { type ComponentPropsWithoutRef, forwardRef, useState } from "react";
import { cn } from "#utils";

export type ControlSize = "sm" | "md" | "lg";

export interface InputProps extends Omit<ComponentPropsWithoutRef<typeof BaseInput>, "size"> {
  invalid?: boolean;
  showPasswordToggle?: boolean;
  size?: ControlSize;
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
  "w-full rounded-xl bg-surface-subtle text-fg placeholder:text-fg-subtle ring-1 ring-border transition focus:bg-surface focus:outline-none focus:ring-2 focus:ring-ring data-[invalid]:ring-danger aria-[invalid=true]:ring-danger disabled:cursor-not-allowed disabled:opacity-50";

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
    invalid,
    showPasswordToggle = true,
    disabled,
    size = "md",
    type,
    "aria-invalid": ariaInvalid,
    className,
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
        className="absolute top-1/2 right-2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-fg-subtle transition hover:bg-surface-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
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
