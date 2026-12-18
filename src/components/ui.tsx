import type { ReactNode } from "react";
import { cn } from "@/lib/format";
import { getStatusMeta } from "@/lib/status-meta";
import type { PolicyStatus } from "@/lib/types";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("mb-7 md:mb-9", className)}>
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-[620px]">
          {eyebrow && <p className="eyebrow mb-3">{eyebrow}</p>}
          <h1 className="font-display text-[32px] leading-[1.04] tracking-[-0.025em] text-forest-950 sm:text-[36px] lg:text-[40px]">
            {title}
          </h1>
          {description && (
            <p className="mt-2.5 max-w-[520px] text-[13px] leading-[1.7] text-muted sm:text-[13.5px]">
              {description}
            </p>
          )}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

export function StatusBadge({
  status,
  size = "md",
  className,
}: {
  status: PolicyStatus;
  size?: "sm" | "md";
  className?: string;
}) {
  const meta = getStatusMeta(status);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-full border border-line bg-transparent font-semibold leading-none whitespace-nowrap text-forest-900",
        size === "sm" ? "px-2.5 py-1.5 text-[10.5px]" : "px-3 py-1.5 text-[11.5px]",
        className,
      )}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", meta.dotClass)} />
      {meta.label}
    </span>
  );
}

export function Pill({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "green" | "gold" | "clay" | "sky" | "dark" | "simulated";
  className?: string;
}) {
  const tones: Record<string, string> = {
    neutral: "border-line text-muted",
    green: "border-forest-200 text-forest-700",
    gold: "border-sun-200 text-sun-600",
    clay: "border-clay-200 text-clay-600",
    sky: "border-sky-200 text-sky-700",
    dark: "border-white/15 text-cream-50",
    simulated: "border-clay-200 text-clay-600",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border bg-transparent px-2.5 py-1.5 text-[10px] font-semibold leading-none tracking-[0.02em] whitespace-nowrap",
        tones[tone] ?? tones.neutral,
        className,
      )}
    >
      {children}
    </span>
  );
}

export function StatHint({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-[12px] leading-relaxed text-muted">{children}</p>;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-full border border-line text-forest-600">
        {icon}
      </div>
      <h3 className="font-display text-[24px] leading-tight tracking-[-0.02em] text-forest-950">{title}</h3>
      <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-muted">{description}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
