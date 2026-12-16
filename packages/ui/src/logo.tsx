import type { SVGProps } from "react";
import { cn } from "./utils.js";

export type ZayLogoVariant = "default" | "admin" | "storefront";

export interface ZayLogoProps extends Omit<SVGProps<SVGSVGElement>, "width" | "height"> {
  size?: number;
  variant?: ZayLogoVariant;
}

const ARIA_LABELS: Record<ZayLogoVariant, string> = {
  default: "ZayJS",
  admin: "Zay Admin",
  storefront: "Zay Storefront",
};

/**
 * Zay brand mark: monochrome rounded square with product-specific white geometry
 * (`default`: ZayJS hexagon-Z, `admin`: console grid-Z, `storefront`: shopping bag-Z).
 */
export function ZayLogo({
  size = 32,
  variant = "default",
  className,
  ...props
}: ZayLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={ARIA_LABELS[variant]}
      className={cn("shrink-0", className)}
      {...props}
    >
      <rect width="64" height="64" rx="14" fill="#000000" />
      {variant === "admin" && (
        <>
          <rect
            x="14"
            y="14"
            width="15"
            height="15"
            rx="3.5"
            stroke="#FFFFFF"
            strokeWidth="3.6"
            strokeLinejoin="round"
          />
          <rect
            x="35"
            y="14"
            width="15"
            height="15"
            rx="3.5"
            stroke="#FFFFFF"
            strokeWidth="3.6"
            strokeLinejoin="round"
          />
          <rect
            x="14"
            y="35"
            width="15"
            height="15"
            rx="3.5"
            stroke="#FFFFFF"
            strokeWidth="3.6"
            strokeLinejoin="round"
          />
          <path
            d="M36 37 H49 L36 48 H49"
            stroke="#FFFFFF"
            strokeWidth="3.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
      {variant === "storefront" && (
        <>
          <path
            d="M17 24 H47 L44.5 47.5 C44.2 50 42.1 52 39.5 52 H24.5 C21.9 52 19.8 50 19.5 47.5 L17 24 Z"
            stroke="#FFFFFF"
            strokeWidth="3.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M24 24 V20 C24 15.6 27.6 12 32 12 C36.4 12 40 15.6 40 20 V24"
            stroke="#FFFFFF"
            strokeWidth="3.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M25.5 33 H38.5 L25.5 43.5 H38.5"
            stroke="#FFFFFF"
            strokeWidth="3.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
      {variant === "default" && (
        <>
          <path
            d="M29 12.2 Q32 10.5 35 12.2 L47.6 19.5 Q50.6 21.25 50.6 24.7 L50.6 39.3 Q50.6 42.75 47.6 44.5 L35 51.8 Q32 53.5 29 51.8 L16.4 44.5 Q13.4 42.75 13.4 39.3 L13.4 24.7 Q13.4 21.25 16.4 19.5 Z"
            stroke="#FFFFFF"
            strokeWidth="4.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M23.5 24 H40.5 L23.5 40 H40.5"
            stroke="#FFFFFF"
            strokeWidth="4.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </svg>
  );
}
