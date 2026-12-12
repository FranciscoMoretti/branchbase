import type { ReactNode } from "react";

export const Disclosure = ({
  summary,
  children,
  className,
  open,
  onOpenChange,
}: {
  summary: string;
  children: ReactNode;
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) => (
  <details
    className={className}
    open={open}
    onToggle={
      onOpenChange && ((event) => onOpenChange(event.currentTarget.open))
    }
  >
    <summary>{summary}</summary>
    {children}
  </details>
);
