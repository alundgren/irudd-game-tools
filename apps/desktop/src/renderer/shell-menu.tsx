import { useState, type ReactNode } from "react";
import { ToolbarButton } from "@ui-sdk/react/toolbar";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";

export function ShellMenu({
  label,
  text,
  children,
  hiddenFromAgent,
  id,
  className,
  hint,
  inToolbar,
}: {
  label: string;
  text: ReactNode;
  children: ReactNode;
  hiddenFromAgent?: boolean;
  id?: string;
  className?: string;
  hint?: string;
  inToolbar?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        {...(inToolbar ? { render: <ToolbarButton /> } : {})}
        aria-label={label}
        title={hint ?? label}
        id={id}
        className={className ?? "shell-menu-trigger"}
        {...(hiddenFromAgent ? { "data-agent-hidden": "" } : {})}
      >
        {text}
      </PopoverTrigger>
      <PopoverContent
        className="shell-menu shell-control-menu"
        aria-label={label}
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest("button")) setOpen(false);
        }}
        {...(hiddenFromAgent ? { "data-agent-hidden": "" } : {})}
      >
        <PopoverTitle data-workshop-sr-only>{label}</PopoverTitle>
        {children}
      </PopoverContent>
    </Popover>
  );
}
