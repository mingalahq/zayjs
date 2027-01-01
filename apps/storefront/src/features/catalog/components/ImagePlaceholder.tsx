"use client";

import { useState } from "react";
import { getInitials } from "@/shared/lib/format";

interface ImagePlaceholderProps {
  title: string;
  subtitle?: string;
  size?: "card" | "detail";
}

interface ProductImageProps {
  src?: string | null;
  title: string;
  subtitle?: string;
  size?: "card" | "detail";
  imgClassName?: string;
}

export function ImagePlaceholder({ title, subtitle, size = "card" }: ImagePlaceholderProps) {
  const isDetail = size === "detail";

  return (
    <div
      aria-hidden="true"
      className={
        isDetail
          ? "flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-stone-100 via-neutral-100 to-stone-200/70 p-10 text-center dark:from-neutral-800 dark:via-neutral-900 dark:to-neutral-800/80"
          : "flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-stone-100 via-neutral-100 to-stone-200/70 p-6 text-center transition duration-500 group-hover:scale-[1.02] dark:from-neutral-800 dark:via-neutral-900 dark:to-neutral-800/80"
      }
    >
      <span
        className={
          isDetail
            ? "flex h-24 w-24 items-center justify-center rounded-3xl bg-white/85 text-2xl font-semibold tracking-wider text-neutral-700 shadow-xs dark:bg-neutral-800/90 dark:text-neutral-200"
            : "flex h-16 w-16 items-center justify-center rounded-2xl bg-white/80 text-lg font-semibold tracking-wider text-neutral-700 shadow-xs dark:bg-neutral-800/90 dark:text-neutral-200"
        }
      >
        {getInitials(title)}
      </span>
      {subtitle && (
        <span className="mt-5 max-w-full truncate text-xs font-medium uppercase tracking-[0.2em] text-neutral-400">
          {subtitle}
        </span>
      )}
    </div>
  );
}

export function ProductImage({
  src,
  title,
  subtitle,
  size = "card",
  imgClassName = "h-full w-full object-cover",
}: ProductImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return <ImagePlaceholder title={title} subtitle={subtitle} size={size} />;
  }

  return (
    // biome-ignore lint/performance/noImgElement: merchant product URLs can be dynamic external/local-disk origins outside Next.js static remotePatterns
    <img src={src} alt={title} onError={() => setFailedSrc(src)} className={imgClassName} />
  );
}
