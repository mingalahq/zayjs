import { IconDots as MoreHorizontal } from "@tabler/icons-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@zay/ui";
import { Fragment, type ReactNode } from "react";

export interface RowActionItem {
  disabled?: boolean;
  destructive?: boolean;
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
}

export interface RowActionsMenuProps {
  ariaLabel?: string;
  groups: RowActionItem[][];
}

export function RowActionsMenu({ ariaLabel = "Row actions", groups }: RowActionsMenuProps) {
  const nonEmptyGroups = groups.filter((group) => group.length > 0);
  if (nonEmptyGroups.length === 0) {
    return null;
  }

  return (
    <div className="flex justify-end">
      <DropdownMenu>
        <DropdownMenuTrigger
          type="button"
          aria-label={ariaLabel}
          onClick={(event) => event.stopPropagation()}
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-fg-subtle transition hover:bg-surface-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {nonEmptyGroups.map((group, groupIndex) => (
            <Fragment key={group.map((item) => item.label).join("|")}>
              {groupIndex > 0 && <DropdownMenuSeparator />}
              {group.map((item) => (
                <DropdownMenuItem
                  key={item.label}
                  disabled={item.disabled}
                  destructive={item.destructive}
                  onSelect={item.onSelect}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </DropdownMenuItem>
              ))}
            </Fragment>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
