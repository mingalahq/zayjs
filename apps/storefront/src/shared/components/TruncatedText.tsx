"use client";

import { cn, Tooltip, TooltipContent, TooltipTrigger } from "@zay/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";

export function TruncatedText({
  children,
  className,
  maxWidth = 220,
}: {
  children: ReactNode;
  className?: string;
  maxWidth?: number;
}) {
  const textRef = useRef<HTMLSpanElement>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);

  useEffect(() => {
    const element = textRef.current;
    if (!element) {
      return;
    }

    const updateOverflow = () => {
      setIsOverflowing(element.scrollWidth > element.clientWidth);
    };
    updateOverflow();

    const resizeObserver = new ResizeObserver(updateOverflow);
    resizeObserver.observe(element);
    const mutationObserver = new MutationObserver(updateOverflow);
    mutationObserver.observe(element, { childList: true, characterData: true, subtree: true });

    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, []);

  const content = (
    <span
      ref={textRef}
      className={cn("block max-w-full truncate", className)}
      style={{ maxWidth, width: "100%" }}
    >
      {children}
    </span>
  );

  if (!isOverflowing) {
    return content;
  }

  return (
    <Tooltip>
      <TooltipTrigger render={content} />
      <TooltipContent side="top">{children}</TooltipContent>
    </Tooltip>
  );
}
