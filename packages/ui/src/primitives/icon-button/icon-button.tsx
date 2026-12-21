import { forwardRef } from "react";
import { cn } from "#utils";
import { Button, type ButtonProps, type ButtonSize } from "../button/button.js";

export type IconButtonSize = "xs" | ButtonSize;

export interface IconButtonProps extends Omit<ButtonProps, "aria-label" | "size"> {
  "aria-label": string;
  size?: IconButtonSize;
}

const ICON_SIZE_CLASSES: Record<IconButtonSize, string> = {
  xs: "h-7 w-7 p-0",
  sm: "h-8 w-8 p-0",
  md: "h-9 w-9 p-0",
  lg: "h-10 w-10 p-0",
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { className, size = "md", ...props },
  ref,
) {
  const buttonSize: ButtonSize = size === "xs" ? "sm" : size;

  return (
    <Button
      ref={ref}
      size={buttonSize}
      className={cn(ICON_SIZE_CLASSES[size], className)}
      {...props}
    />
  );
});
