import Link from "next/link";
import { ArrowRight, ArrowUpRight, CloudSun, ShieldPlus } from "lucide-react";
import { StatusBadge } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { formatDate, formatKes, firstName, timeAgo } from "@/lib/format";
import { getDashboardData } from "@/lib/policies";
import type { Policy } from "@/lib/types";

export const dynamic = "force-dynamic";

function CoverCard({ policy }: { policy: Policy }) {
  const active = policy.status === "LOCKED";
  const paid = policy.status === "PAID_OUT";

  return (
    <section className="rounded-[20px] bg-forest-950 p-5 text-white shadow-[0_18px_50px_-30px_rgba(20,32,24,0.7)] sm:p-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-forest-100/70">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              active ? "animate-soft-pulse bg-sun-300" : paid ? "bg-sun-300" : "bg-forest-300"
            }`}
          />
          {active ? "Cover active" : paid ? "Payout sent" : policy.status === "RETURNED" ? "Cover ended" : "Your cover"}
        </div>
        <Link href={`/policies/${policy.id}`} className="text-forest-100/50 transition hover:text-white">
          <ArrowUpRight className="h-4 w-4" />
        </Link>
      </div>

      <h2 className="mt-5 font-display text-[28px] leading-[1.06] tracking-[-0.02em] sm:text-[32px]">
        {policy.ward}, {policy.county}
      </h2>
      <p className="mt-1.5 text-[11.5px] text-forest-200/70">
        {policy.crop} · {policy.windowDays}-day cover
      </p>

      <div className="mt-6 border-t border-white/10 pt-5">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-forest-200/55">
          {paid ? "Paid to your wallet" : "Cover amount"}
        </p>
        <p className="tabular mt-2 font-display text-[40px] leading-none tracking-[-0.03em] text-sun-300 sm:text-[46px]">
          {paid ? "+" : ""}
          {formatKes(policy.coverKes)}
        </p>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 text-[11px]">
        <div>
          <p className="text-forest-200/55">Premium</p>
          <p className="mt-1 font-semibold text-white">{formatKes(policy.premiumKes)}</p>
        </div>
        <div>
          <p className="text-forest-200/55">Rain trigger</p>
          <p className="mt-1 font-semibold text-white">Under {policy.thresholdMm} mm</p>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        {active ? (
          <>
            <Link
              href={`/rain?policy=${policy.id}`}
              className="inline-flex h-10 items-center gap-2 rounded-[9px] bg-sun-300 px-4 text-[12px] font-bold text-forest-950 transition hover:bg-sun-200"
            >
              <CloudSun className="h-4 w-4" />
              Check rainfall
            </Link>
            <Link
              href={`/policies/${policy.id}`}
              className="inline-flex h-10 items-center gap-1.5 px-2 text-[12px] font-semibold text-forest-100/70 transition hover:text-white"
            >
              View cover
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </>
        ) : paid ? (
          <>
            <Link
              href="/wallet"
              className="inline-flex h-10 items-center gap-2 rounded-[9px] bg-sun-300 px-4 text-[12px] font-bold text-forest-950 transition hover:bg-sun-200"
            >
              Open wallet
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href={`/policies/${policy.id}`}
              className="inline-flex h-10 items-center gap-1.5 px-2 text-[12px] font-semibold text-forest-100/70 transition hover:text-white"
            >
              View cover
            </Link>
          </>
        ) : (
          <>
            <Link
              href={`/policies/${policy.id}`}
              className="inline-flex h-10 items-center gap-2 rounded-[9px] bg-sun-300 px-4 text-[12px] font-bold text-forest-950 transition hover:bg-sun-200"
            >
              View cover
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/quote"
              className="inline-flex h-10 items-center gap-1.5 px-2 text-[12px] font-semibold text-forest-100/70 transition hover:text-white"
            >
              Get new cover
            </Link>
          </>
        )}
      </div>
    </section>
  );
}

function PolicyRow({ policy }: { policy: Policy }) {
  return (
    <Link
      href={`/policies/${policy.id}`}
      className="flex items-center justify-between gap-4 border-b border-line py-4 transition-colors last:border-b-0 hover:bg-white/40"
    >
      <div className="min-w-0">
        <p className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-forest-950">
          {policy.ward}
        </p>
        <p className="mt-1 text-[10.5px] text-muted">
          {formatKes(policy.coverKes)} · {timeAgo(policy.createdAt)}
        </p>
      </div>
      <StatusBadge status={policy.status} size="sm" />
    </Link>
  );
}

export default async function HomePage() {
  const user = await requireUser();
  const dashboard = getDashboardData(user.id);
  const active = dashboard.activePolicy;
  const greetingName = firstName(user.name);
  const recent = dashboard.policies
    .filter(
      (policy) =>
        policy.id !== active?.id && (policy.status === "PAID_OUT" || policy.status === "RETURNED"),
    )
    .slice(0, 3);

  return (
    <div className="animate-fade-up">
      <header className="mb-7 flex items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            {formatDate(new Date().toISOString())}
          </p>
          <h1 className="mt-2.5 font-display text-[34px] leading-[1.02] tracking-[-0.025em] text-forest-950 sm:text-[40px]">
            Habari, {greetingName}.
          </h1>
          <p className="mt-2 text-[12.5px] text-muted">Your season, at a glance.</p>
        </div>
        <Link
          href="/quote"
          className="mt-1 inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[9px] border border-line bg-white/40 px-3 text-[11.5px] font-semibold text-forest-950 transition hover:bg-white"
        >
          <ShieldPlus className="h-4 w-4" />
          <span className="hidden sm:inline">New cover</span>
          <span className="sm:hidden">New</span>
        </Link>
      </header>

      <div
        className={
          recent.length > 0
            ? "grid gap-8 lg:grid-cols-[minmax(0,1.22fr)_minmax(0,0.78fr)] lg:items-start"
            : ""
        }
      >
        <div>
          {active ? (
            <CoverCard policy={active} />
          ) : (
            <section className="rounded-[20px] bg-forest-950 p-6 text-white">
              <p className="eyebrow eyebrow-on-dark">Drought cover</p>
              <h2 className="mt-4 max-w-[320px] font-display text-[32px] leading-[1.04] tracking-[-0.025em]">
                Protect your next harvest.
              </h2>
              <p className="mt-3 max-w-[330px] text-[12.5px] leading-relaxed text-forest-100/70">
                Cover from KES 500. If the rain fails, the payout comes straight to your wallet.
              </p>
              <Link
                href="/quote"
                className="mt-6 inline-flex h-11 items-center gap-2 rounded-[9px] bg-sun-300 px-5 text-[12.5px] font-bold text-forest-950"
              >
                Get covered
                <ArrowRight className="h-4 w-4" />
              </Link>
            </section>
          )}
        </div>

        {recent.length > 0 && (
          <section>
            <div className="flex items-end justify-between gap-4">
              <h2 className="text-[14px] font-semibold tracking-[-0.015em] text-forest-950">
                Recent policies
              </h2>
              <Link
                href="/policies"
                className="inline-flex items-center gap-1 pb-0.5 text-[11px] font-semibold text-muted transition hover:text-forest-900"
              >
                See all
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
            <div className="mt-2 rounded-[16px] border border-line bg-[#fbfaf7] px-4">
              {recent.map((policy) => (
                <PolicyRow key={policy.id} policy={policy} />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
