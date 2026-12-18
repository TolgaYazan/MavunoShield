import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, CloudSun } from "lucide-react";
import { StatusBadge } from "@/components/ui";
import { getCurrentUser, requireUser } from "@/lib/auth";
import { cn, formatDate, formatKes } from "@/lib/format";
import { getPolicy, getPolicyDetails } from "@/lib/policies";
import { getStatusMeta } from "@/lib/status-meta";
import type { Policy, PolicyEvent } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const user = await getCurrentUser();
  const policy = user ? getPolicy(id) : undefined;
  const owned = policy && policy.userId === user?.id ? policy : undefined;
  return {
    title: owned ? `Policy ${owned.id}` : "Policy",
    description: owned
      ? `${owned.ward}, ${owned.county} — ${formatKes(owned.coverKes)} drought cover.`
      : "Your drought cover details.",
  };
}

const USER_EVENT_TYPES = new Set([
  "quote_created",
  "premium_paid",
  "payout_locked",
  "payout_settled",
  "hold_cancelled",
  "hold_expired",
  "activation_failed",
  "premium_refunded",
]);

function friendlyEvent(event: PolicyEvent, policy: Policy): { title: string; detail: string } {
  switch (event.type) {
    case "quote_created":
      return {
        title: "Cover created",
        detail: `${formatKes(policy.coverKes)} cover for ${policy.crop.toLowerCase()}.`,
      };
    case "premium_paid":
      return {
        title: "Premium paid",
        detail: `${formatKes(policy.premiumKes)} received. Your cover is being activated.`,
      };
    case "payout_locked":
      return {
        title: "Cover active",
        detail: "Your payout is protected for the season.",
      };
    case "payout_settled":
      return {
        title: "Payout sent to wallet",
        detail: `${formatKes(policy.coverKes)} was added to your wallet.`,
      };
    case "hold_cancelled":
      return {
        title: "No payout this season",
        detail: "Rainfall reached the trigger, so this cover did not pay out.",
      };
    case "hold_expired":
      return {
        title: "Cover ended",
        detail: "The rainfall check was not completed in time.",
      };
    case "activation_failed":
      return {
        title: "Cover not started",
        detail: "You were not charged for this cover.",
      };
    case "premium_refunded":
      return {
        title: "Premium refunded",
        detail: `${formatKes(policy.premiumKes)} was returned to your wallet.`,
      };
    default:
      return {
        title: event.title,
        detail: event.detail ?? "",
      };
  }
}

function getTimeline(events: PolicyEvent[], policy: Policy) {
  const seen = new Set<string>();
  return [...events]
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
    .filter((event) => {
      if (!USER_EVENT_TYPES.has(event.type) || seen.has(event.type)) return false;
      seen.add(event.type);
      return true;
    })
    .map((event) => ({ ...event, ...friendlyEvent(event, policy) }));
}

function RainResult({ policy }: { policy: Policy }) {
  if (policy.rainfallMm === null) return null;

  const rainfall = policy.rainfallMm;
  const drought = policy.verdict === "DROUGHT";
  const max = Math.max(30, Math.ceil(Math.max(rainfall, policy.thresholdMm) * 1.25));
  const fillPct = Math.max(2, Math.min(100, (rainfall / max) * 100));
  const thresholdPct = Math.min(100, (policy.thresholdMm / max) * 100);
  const source = policy.verdictMode === "simulated" ? "Demo rainfall" : "Open-Meteo rainfall";

  return (
    <section className="mt-6 rounded-[16px] border border-line bg-[#fbfaf7] p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Rainfall check</p>
          <p className="tabular mt-2 font-display text-[34px] leading-none tracking-[-0.03em] text-forest-950">
            {rainfall.toFixed(1)} <span className="text-[13px] tracking-normal text-muted">mm</span>
          </p>
        </div>
        <span
          className={cn(
            "rounded-full px-2.5 py-1 text-[9.5px] font-semibold",
            drought ? "bg-clay-100 text-clay-600" : "bg-forest-100 text-forest-700",
          )}
        >
          {drought ? "Below trigger" : "Above trigger"}
        </span>
      </div>

      <div className="relative mt-5 h-1.5 rounded-full bg-cream-200">
        <div
          className={cn("h-full rounded-full", drought ? "bg-clay-500" : "bg-forest-600")}
          style={{ width: `${fillPct}%` }}
        />
        <div
          className="absolute -top-1 h-3.5 w-px bg-forest-950"
          style={{ left: `${thresholdPct}%` }}
          title={`Trigger: ${policy.thresholdMm} mm`}
        />
      </div>
      <div className="mt-2 flex items-center justify-between text-[9.5px] text-muted">
        <span>0 mm</span>
        <span>{policy.thresholdMm} mm trigger</span>
        <span>{max} mm</span>
      </div>
      <p className="mt-3 text-[10px] text-muted">
        {source} · {formatDate(policy.settledAt ?? policy.updatedAt)}
      </p>
    </section>
  );
}

export default async function PolicyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const details = getPolicyDetails(id, user.id);
  if (!details) notFound();
  const { policy, events } = details;
  const meta = getStatusMeta(policy.status);
  const timeline = getTimeline(events, policy);
  const active = policy.status === "LOCKED";
  const paid = policy.status === "PAID_OUT";
  const returned = policy.status === "RETURNED";
  const needsAttention = ["ACTIVATION_FAILED", "REFUND_PENDING", "REFUNDED", "EXPIRED"].includes(policy.status);

  return (
    <div className="animate-fade-up">
      <Link
        href="/policies"
        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted transition hover:text-forest-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Policies
      </Link>

      <header className="mt-5 flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-[32px] leading-[1.04] tracking-[-0.025em] text-forest-950 sm:text-[38px]">
            {policy.ward}, {policy.county}
          </h1>
          <p className="mt-2 text-[11.5px] text-muted">
            {policy.crop} · {formatDate(policy.createdAt)}
          </p>
        </div>
        <div className="mt-1 shrink-0">
          <StatusBadge status={policy.status} size="sm" />
        </div>
      </header>

      <section className="mt-6 rounded-[20px] bg-forest-950 p-5 text-white sm:p-6">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-forest-100/60">
          {paid ? "Paid to your wallet" : "Cover amount"}
        </p>
        <p className="tabular mt-3 font-display text-[46px] leading-none tracking-[-0.035em] text-sun-300 sm:text-[52px]">
          {paid ? "+" : ""}
          {formatKes(policy.coverKes)}
        </p>
        <p className="mt-2.5 max-w-[320px] text-[11.5px] leading-relaxed text-forest-100/65">
          {active
            ? "Your cover is active. The payout is sent automatically if the rain fails."
            : paid
              ? "The dry spell triggered your cover. The payout is in your wallet."
              : returned
                ? "Rainfall reached the trigger, so this cover did not pay out."
                : meta.description}
        </p>

        <dl className="mt-6 grid grid-cols-3 gap-3 border-t border-white/10 pt-4">
          <div>
            <dt className="text-[9.5px] text-forest-200/55">Premium</dt>
            <dd className="mt-1 text-[11.5px] font-semibold text-white">{formatKes(policy.premiumKes)}</dd>
          </div>
          <div>
            <dt className="text-[9.5px] text-forest-200/55">Rain trigger</dt>
            <dd className="mt-1 text-[11.5px] font-semibold text-white">Under {policy.thresholdMm} mm</dd>
          </div>
          <div>
            <dt className="text-[9.5px] text-forest-200/55">Period</dt>
            <dd className="mt-1 text-[11.5px] font-semibold text-white">{policy.windowDays} days</dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          {active && (
            <Link
              href={`/rain?policy=${policy.id}`}
              className="inline-flex h-10 items-center gap-2 rounded-[9px] bg-sun-300 px-4 text-[12px] font-bold text-forest-950 transition hover:bg-sun-200"
            >
              <CloudSun className="h-4 w-4" />
              Check rainfall
            </Link>
          )}
          {paid && (
            <Link
              href="/wallet"
              className="inline-flex h-10 items-center gap-2 rounded-[9px] bg-sun-300 px-4 text-[12px] font-bold text-forest-950 transition hover:bg-sun-200"
            >
              Open wallet
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          {!active && !paid && (
            <Link
              href="/quote"
              className="inline-flex h-10 items-center gap-2 rounded-[9px] bg-sun-300 px-4 text-[12px] font-bold text-forest-950 transition hover:bg-sun-200"
            >
              Get new cover
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </section>

      {needsAttention && (
        <p className="mt-5 border-l-2 border-clay-400 pl-3 text-[11.5px] leading-relaxed text-clay-600">
          {meta.description}
        </p>
      )}

      <RainResult policy={policy} />

      <section className="mt-7 rounded-[16px] border border-line bg-[#fbfaf7] p-4">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">What this cover pays</p>
        <p className="mt-2 max-w-[640px] text-[12.5px] leading-relaxed text-forest-950">
          {formatKes(policy.coverKes)} is paid to your wallet if rainfall in {policy.ward} stays under{" "}
          {policy.thresholdMm} mm over {policy.windowDays} days. If the rain reaches the trigger, there is no payout.
        </p>
        <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-[10.5px] text-muted">
          <span>{policy.farmerName}</span>
          <span className="font-mono">{policy.id}</span>
        </div>
      </section>

      <section className="mt-7">
        <h2 className="text-[14px] font-semibold tracking-[-0.015em] text-forest-950">Activity</h2>
        {timeline.length === 0 ? (
          <p className="mt-3 rounded-[16px] border border-line bg-[#fbfaf7] px-4 py-6 text-[11.5px] text-muted">
            No activity yet.
          </p>
        ) : (
          <ol className="mt-2 rounded-[16px] border border-line bg-[#fbfaf7] px-4">
            {timeline.map((event) => (
              <li key={event.id} className="flex gap-3 border-b border-line py-4 last:border-b-0">
                <span
                  className={cn(
                    "mt-1 h-1.5 w-1.5 shrink-0 rounded-full",
                    event.level === "error"
                      ? "bg-clay-500"
                      : event.level === "warning"
                        ? "bg-sun-400"
                        : "bg-forest-500",
                  )}
                />
                <div className="min-w-0">
                  <p className="text-[12.5px] font-semibold text-forest-950">{event.title}</p>
                  {event.detail && <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">{event.detail}</p>}
                  <p className="mt-1 text-[9.5px] text-muted/70">{formatDate(event.at, true)}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
