import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Wallet } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { cn, formatDate, formatKes, rusdBaseToKes } from "@/lib/format";
import { listLedger, listPolicies } from "@/lib/policies";
import { getKesPerRusd } from "@/lib/pricing";
import { LEDGER_KIND_META } from "@/lib/status-meta";
import type { LedgerEntry } from "@/lib/types";

export const metadata: Metadata = {
  title: "Wallet",
  description: "Your payouts, premiums and balance.",
};

export const dynamic = "force-dynamic";

function ActivityRow({
  entry,
  policyName,
  fxRate,
}: {
  entry: LedgerEntry;
  policyName: string | null;
  fxRate: number;
}) {
  const meta = LEDGER_KIND_META[entry.kind];
  const incoming = entry.direction === "in";
  const amountKes = rusdBaseToKes(entry.amountBase, fxRate);

  return (
    <li className="flex items-center gap-3 border-b border-line py-4 last:border-b-0">
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
          incoming ? "bg-forest-100 text-forest-700" : "bg-cream-100 text-forest-700",
        )}
      >
        {incoming ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] font-semibold text-forest-950">{meta?.label ?? "Money movement"}</p>
        <p className="mt-0.5 truncate text-[10.5px] text-muted">
          {policyName ? `${policyName} · ` : ""}
          {formatDate(entry.createdAt)}
        </p>
      </div>
      <p
        className={cn(
          "tabular shrink-0 text-[13px] font-semibold",
          incoming ? "text-forest-700" : "text-forest-950",
        )}
      >
        {incoming ? "+" : "−"}
        {formatKes(amountKes)}
      </p>
    </li>
  );
}

export default async function WalletPage() {
  const user = await requireUser();
  const fxRate = getKesPerRusd();
  const policies = listPolicies({ userId: user.id });
  const ledger = listLedger({ userId: user.id, limit: 100 }).filter(
    (entry) => LEDGER_KIND_META[entry.kind],
  );
  const policyById = new Map(policies.map((policy) => [policy.id, `${policy.ward}, ${policy.county}`]));

  const payoutKinds = new Set(["payout", "premium_refund"]);
  const walletBalanceBase = ledger.reduce((sum, entry) => {
    if (entry.direction !== "in" || !payoutKinds.has(entry.kind)) return sum;
    return sum + BigInt(entry.amountBase);
  }, 0n);
  const walletBalanceKes = rusdBaseToKes(walletBalanceBase, fxRate);

  return (
    <div className="animate-fade-up">
      <PageHeader eyebrow="Money" title="Wallet." description="Payouts land here automatically when your cover pays out." />

      <section className="rounded-[20px] bg-forest-950 p-5 text-white sm:p-6">
        <div className="flex items-center justify-between gap-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-forest-100/65">
            Available balance
          </p>
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 text-forest-100/70">
            <Wallet className="h-4 w-4" />
          </span>
        </div>
        <p className="tabular mt-4 font-display text-[46px] leading-none tracking-[-0.035em] text-sun-300 sm:text-[52px]">
          {formatKes(walletBalanceKes)}
        </p>
      </section>

      <section className="mt-7">
        <div className="flex items-end justify-between gap-4">
          <h2 className="text-[14px] font-semibold tracking-[-0.015em] text-forest-950">Activity</h2>
          <Link href="/policies" className="text-[11px] font-semibold text-muted transition hover:text-forest-900">
            View policies
          </Link>
        </div>

        {ledger.length === 0 ? (
          <div className="mt-3 rounded-[16px] border border-dashed border-line px-5 py-10 text-center">
            <p className="font-display text-[23px] tracking-[-0.02em] text-forest-950">No money yet.</p>
            <p className="mt-2 text-[11.5px] text-muted">Premiums and payouts will appear here.</p>
          </div>
        ) : (
          <ul className="mt-2 rounded-[16px] border border-line bg-[#fbfaf7] px-4">
            {ledger.map((entry) => (
              <ActivityRow
                key={entry.id}
                entry={entry}
                policyName={entry.policyId ? (policyById.get(entry.policyId) ?? null) : null}
                fxRate={fxRate}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
