import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export type BadgeVariant = "accent" | "neutral" | "amber";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  readonly variant?: BadgeVariant;
}

const badgeVariants: Record<BadgeVariant, string> = {
  accent:
    "bg-[var(--accent-soft)] text-[var(--accent-primary)] border-[var(--accent-primary)]/25",
  neutral:
    "bg-[var(--bg-elevated)] text-[var(--fg-secondary)] border-[var(--border-subtle)]",
  amber:
    "bg-[var(--amber-soft)] text-[var(--amber-fg)] border-[var(--amber-fg)]/20",
};

export function Badge({
  variant = "neutral",
  className,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5",
        badgeVariants[variant],
        className,
      )}
      {...props}
    />
  );
}
