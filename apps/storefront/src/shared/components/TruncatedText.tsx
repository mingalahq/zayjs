"use client";

import { cn, Tooltip, TooltipContent, TooltipTrigger } from "@zay/ui";
import { type ReactNode, useCallback, useRef, useState } from "react";

export function TruncatedText({
  className,
  maxWidth = 220,
  children,
}: {
  className?: string;
  maxWidth?: number;
  children: ReactNode;
}) {
  const textRef = useRef<HTMLSpanElement>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);

  const updateOverflow = useCallback(() => {
    const element = textRef.current;

    if (!element) {
      return;
    }

    setIsOverflowing(element.scrollWidth > element.clientWidth);
  }, []);

  return (
    <Tooltip>
      <TooltipTrigger
        disabled={!isOverflowing}
        onMouseEnter={updateOverflow}
        onFocus={updateOverflow}
        render={
          <span
            ref={textRef}
            className={cn("block max-w-full truncate", className)}
            style={{ maxWidth, width: "100%" }}
          />
        }
      >
        {children}
      </TooltipTrigger>
      {isOverflowing && <TooltipContent side="top">{children}</TooltipContent>}
    </Tooltip>
  );
}
