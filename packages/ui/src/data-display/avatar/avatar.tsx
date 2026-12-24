import { Avatar as BaseAvatar } from "@base-ui/react/avatar";
import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "#utils";

export type AvatarSize = "sm" | "md" | "lg";

export interface AvatarProps extends HTMLAttributes<HTMLSpanElement> {
  src?: string;
  alt?: string;
  fallback: string;
  size?: AvatarSize;
}

const SIZE_CLASSES: Record<AvatarSize, string> = {
  sm: "h-7 w-7 text-[11px]",
  md: "h-9 w-9 text-xs",
  lg: "h-12 w-12 text-sm",
};

export const Avatar = forwardRef<HTMLSpanElement, AvatarProps>(function Avatar(
  { src, alt = "", fallback, size = "md", className, ...props },
  ref,
) {
  return (
    <BaseAvatar.Root
      ref={ref}
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--zay-bg-muted,#f1f5f9)] font-semibold text-[var(--zay-fg,#334155)] select-none",
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    >
      {src && <BaseAvatar.Image src={src} alt={alt} className="h-full w-full object-cover" />}
      <BaseAvatar.Fallback className="flex h-full w-full items-center justify-center">
        {fallback}
      </BaseAvatar.Fallback>
    </BaseAvatar.Root>
  );
});
