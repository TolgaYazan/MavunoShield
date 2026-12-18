import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ShieldPlus } from "lucide-react";
import { StatusBadge } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { cn, formatDate, formatKes } from "@/lib/format";
import { listPolicies } from "@/lib/policies";
import type { Policy, PolicyStatus } from "@/lib/types";

export const metadata: Metadata = {
  title: "Policies",
  description: "Your drought cover policies and payouts.",
};

export const dynamic = "force-dynamic";

type FilterKey = "all" | "active" | "paid_out" | "returned" | "other";

const FILTERS: Array<{ key: FilterKey; label: string; statuses?: PolicyStatus[] }> = [
  { key: "all", label: "All" },
  { key: "active", label: "Active", statuses: ["ACTIVATING", "LOCKED"] },
  { key: "paid_out", label: "Paid out", statuses: ["PAID_OUT"] },
  { key: "returned", label: "No payout", statuses: ["RETURNED", "EXPIRED"] },
  {
    key: "other",
    label: "Other",
    statuses: ["QUOTED", "ACTIVATION_FAILED", "REFUNDED", "REFUND_PENDING"],
  },
];

function matchesFilter(policy: Policy, filter: FilterKey): boolean {
  const config = FILTERS.find((item) => item.key === filter);
  if (!config?.statuses) return true;
  return config.statuses.includes(policy.status);
}

function PolicyCard({ policy }: { policy: Policy }) {
  return (
    <Link
      href={`/policies/${policy.id}`}
      className="group rounded-[16px] border border-line bg-[#fbfaf7] p-4 transition-colors hover:border-forest-200 hover:bg-white"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[14px] font-semibold tracking-[-0.015em] text-forest-950">
            {policy.ward}, {policy.county}
          </p>
          <p className="mt-1 text-[10.5px] text-muted">
            {policy.crop} · {formatDate(policy.createdAt)}
          </p>
        </div>
        <StatusBadge status={policy.status} size="sm" />
      </div>

      <div className="mt-5 flex items-end justify-between gap-4">
        <div>
          <p className="text-[9.5px] font-semibold uppercase tracking-[0.13em] text-muted">Cover amount</p>
          <p className="tabular mt-1.5 font-display text-[27px] leading-none tracking-[-0.03em] text-forest-950">
            {formatKes(policy.coverKes)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[9.5px] text-muted">Premium</p>
          <p className="tabular mt-1 text-[12px] font-semibold text-forest-950">{formatKes(policy.premiumKes)}</p>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-[10.5px] text-muted">
        <span>Under {policy.thresholdMm} mm · {policy.windowDays} days</span>
        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
      </div>
    </Link>
  );
}

export default async function PoliciesPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const activeFilter: FilterKey = FILTERS.some((item) => item.key === params.filter)
    ? (params.filter as FilterKey)
    : "all";

  const allPolicies = listPolicies({ userId: user.id });
  const filtered = allPolicies.filter((policy) => matchesFilter(policy, activeFilter));

  return (
    <div className="animate-fade-up">
      <header className="mb-7 flex items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Your cover</p>
          <h1 className="mt-2.5 font-display text-[32px] leading-[1.02] tracking-[-0.025em] text-forest-950 sm:text-[38px]">
            Policies.
          </h1>
        </div>
        <Link
          href="/quote"
          className="mt-1 inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[9px] bg-forest-950 px-3 text-[11.5px] font-semibold text-white"
        >
          <ShieldPlus className="h-4 w-4" />
          New cover
        </Link>
      </header>

      <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:px-0" role="tablist" aria-label="Filter policies">
        {FILTERS.map((filter) => {
          const active = filter.key === activeFilter;
          const count = allPolicies.filter((policy) => matchesFilter(policy, filter.key)).length;
          return (
            <Link
              key={filter.key}
              href={filter.key === "all" ? "/policies" : `/policies?filter=${filter.key}`}
              role="tab"
              aria-selected={active}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[10.5px] font-semibold transition-colors",
                active
                  ? "border-forest-950 bg-forest-950 text-white"
                  : "border-line bg-transparent text-muted hover:text-forest-900",
              )}
            >
              {filter.label}
              <span className={cn("text-[9px]", active ? "text-white/60" : "text-muted/60")}>{count}</span>
            </Link>
          );
        })}
      </div>

      {allPolicies.length === 0 ? (
        <div className="mt-10 rounded-[18px] border border-dashed border-line px-6 py-12 text-center">
          <p className="font-display text-[25px] tracking-[-0.02em] text-forest-950">No cover yet.</p>
          <p className="mx-auto mt-2 max-w-xs text-[12px] leading-relaxed text-muted">
            Protect your farm from a dry season in a few quick steps.
          </p>
          <Link href="/quote" className="btn btn-primary mt-6">
            Get covered
          </Link>
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-10 rounded-[18px] border border-dashed border-line px-6 py-12 text-center">
          <p className="font-display text-[24px] tracking-[-0.02em] text-forest-950">Nothing here.</p>
          <p className="mt-2 text-[12px] text-muted">Try another filter.</p>
        </div>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {filtered.map((policy) => (
            <PolicyCard key={policy.id} policy={policy} />
          ))}
        </div>
      )}
    </div>
  );
}
