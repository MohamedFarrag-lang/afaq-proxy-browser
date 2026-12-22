import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  readonly elevated?: boolean;
}

export function Card({
  elevated = false,
  className,
  ...props
}: CardProps) {
  return (
    <div
      className={cn(
        "min-w-0 max-w-full overflow-hidden rounded-2xl border border-[var(--border-subtle)] p-5 transition-colors duration-150",
        elevated ? "bg-[var(--bg-elevated)]" : "bg-[var(--bg-surface)]",
        className,
      )}
      {...props}
    />
  );
}
