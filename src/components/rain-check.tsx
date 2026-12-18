"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, CloudRain, LoaderCircle, RefreshCw, Undo2 } from "lucide-react";
import { cn, formatKes } from "@/lib/format";
import type { RainfallSeries } from "@/lib/oracle/open-meteo";
import { decideVerdict, type VerdictAssessment, type VerdictMode } from "@/lib/oracle/verdict";
import type { EvaluationResult, Policy } from "@/lib/types";

type RainMode = "live" | "simulated";

interface PreviewState {
  loading: boolean;
  error: string | null;
  series: RainfallSeries | null;
}

export function RainCheck({
  policies,
  initialPolicyId,
}: {
  policies: Policy[];
  initialPolicyId?: string;
}) {
  const router = useRouter();
  const lockedPolicies = policies.filter((policy) => policy.status === "LOCKED");
  const initial =
    initialPolicyId && lockedPolicies.some((policy) => policy.id === initialPolicyId)
      ? initialPolicyId
      : (lockedPolicies[0]?.id ?? "");

  const [selectedPolicyId, setSelectedPolicyId] = useState(initial);
  const [mode, setMode] = useState<RainMode>("live");
  const [simulatedRainfall, setSimulatedRainfall] = useState("8.4");
  const [preview, setPreview] = useState<PreviewState>({ loading: false, error: null, series: null });
  const [retry, setRetry] = useState(0);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<EvaluationResult | null>(null);

  const policy = useMemo(
    () => lockedPolicies.find((item) => item.id === selectedPolicyId) ?? null,
    [lockedPolicies, selectedPolicyId],
  );

  useEffect(() => {
    setResult(null);
    setError(null);
  }, [selectedPolicyId, mode]);

  useEffect(() => {
    if (!policy || mode !== "live") {
      setPreview({ loading: false, error: null, series: null });
      return;
    }
    const controller = new AbortController();
    setPreview({ loading: true, error: null, series: null });
    const params = new URLSearchParams({
      county: policy.county,
      ward: policy.ward,
      mode: "live",
      days: String(policy.windowDays),
    });

    fetch(`/api/weather?${params.toString()}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as { series?: RainfallSeries; error?: string };
        if (!response.ok || !payload.series) throw new Error("unavailable");
        setPreview({ loading: false, error: null, series: payload.series });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setPreview({ loading: false, error: "We could not load the rainfall right now.", series: null });
      });

    return () => controller.abort();
  }, [policy, mode, retry]);

  const manualValue = Number(simulatedRainfall);
  const manualValid =
    simulatedRainfall.trim() !== "" &&
    Number.isFinite(manualValue) &&
    manualValue >= 0 &&
    manualValue <= 300;

  const rainfall = mode === "simulated" ? (manualValid ? manualValue : null) : (preview.series?.totalMm ?? null);
  const canPreview = Boolean(policy && rainfall !== null);

  const assessment: VerdictAssessment | null =
    policy && rainfall !== null
      ? decideVerdict({
          mode: (mode === "simulated" ? "simulated" : "live") as VerdictMode,
          rainfallMm: rainfall,
          thresholdMm: policy.thresholdMm,
          windowDays: policy.windowDays,
        })
      : null;

  const sourceReady =
    mode === "simulated" ? manualValid : Boolean(preview.series) && !preview.loading && !preview.error;
  const canRun = Boolean(policy && assessment && sourceReady && !checking);

  async function completeCheck() {
    if (!policy || !assessment || !canRun) return;
    setChecking(true);
    setError(null);
    setResult(null);

    const body: Record<string, unknown> = { mode };
    if (mode === "simulated") body.simulatedRainfallMm = Number(simulatedRainfall);

    try {
      const response = await fetch(`/api/policies/${policy.id}/evaluate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as Partial<EvaluationResult> & { error?: string };
      if (!response.ok) {
        console.error(payload.error);
        setError("We could not complete the rainfall check. Please try again.");
        return;
      }
      setResult(payload as EvaluationResult);
      router.refresh();
    } catch {
      setError("We could not complete the rainfall check. Check your connection and try again.");
    } finally {
      setChecking(false);
    }
  }

  if (policies.length === 0) {
    return (
      <div className="rounded-[18px] border border-dashed border-line px-6 py-12 text-center">
        <p className="font-display text-[25px] tracking-[-0.02em] text-forest-950">No cover to check.</p>
        <p className="mx-auto mt-2 max-w-xs text-[12px] leading-relaxed text-muted">
          Get covered first, then come back when you want to check the rain.
        </p>
        <Link href="/quote" className="btn btn-primary mt-6">
          Get covered
        </Link>
      </div>
    );
  }

  if (!lockedPolicies.length) {
    return (
      <div className="rounded-[18px] border border-dashed border-line px-6 py-12 text-center">
        <p className="font-display text-[25px] tracking-[-0.02em] text-forest-950">No active cover.</p>
        <p className="mx-auto mt-2 max-w-xs text-[12px] leading-relaxed text-muted">
          You need an active cover before you can check the rainfall.
        </p>
        <div className="mt-6 flex justify-center gap-2.5">
          <Link href="/policies" className="btn btn-secondary">
            View policies
          </Link>
          <Link href="/quote" className="btn btn-primary">
            Get covered
          </Link>
        </div>
      </div>
    );
  }

  if (result) {
    const paid = result.policy.status === "PAID_OUT";
    const resultRain = result.verdict.rainfallMm;
    return (
      <div className="animate-fade-up">
        <section className="rounded-[20px] bg-forest-950 p-6 text-white">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10">
            {paid ? <CheckCircle2 className="h-5 w-5 text-sun-300" /> : <Undo2 className="h-5 w-5 text-forest-200" />}
          </span>
          <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.14em] text-forest-100/60">
            {paid ? "Payout complete" : "Rain check complete"}
          </p>
          <h2 className="mt-2 max-w-[320px] font-display text-[31px] leading-[1.05] tracking-[-0.025em]">
            {paid ? "The payout is in your wallet." : "No payout this time."}
          </h2>
          <p className="mt-3 max-w-[330px] text-[12px] leading-relaxed text-forest-100/65">
            {paid
              ? `${formatKes(result.policy.coverKes)} was added to your wallet after the dry spell.`
              : `${resultRain.toFixed(1)} mm of rain reached the ${result.policy.thresholdMm} mm trigger.`}
          </p>
          <p className="tabular mt-6 border-t border-white/10 pt-4 font-display text-[39px] leading-none text-sun-300">
            {paid ? "+" : ""}
            {paid ? formatKes(result.policy.coverKes) : `${resultRain.toFixed(1)} mm`}
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link
              href={paid ? "/wallet" : `/policies/${result.policy.id}`}
              className="inline-flex h-10 items-center gap-2 rounded-[9px] bg-sun-300 px-4 text-[12px] font-bold text-forest-950"
            >
              {paid ? "Open wallet" : "View cover"}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href={`/policies/${result.policy.id}`}
              className="inline-flex h-10 items-center px-2 text-[11.5px] font-semibold text-forest-100/70"
            >
              View details
            </Link>
          </div>
        </section>
        <p className="mt-4 text-center text-[9.5px] text-muted/70">
          {result.verdict.simulated ? "Demo rainfall amount" : "Open-Meteo rainfall"}
        </p>
      </div>
    );
  }

  return (
    <div>
      <section className="rounded-[16px] border border-line bg-[#fbfaf7] p-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Checking cover</p>
            <p className="mt-1.5 text-[13.5px] font-semibold text-forest-950">
              {policy ? `${policy.ward}, ${policy.county}` : "Choose a cover"}
            </p>
            <p className="mt-1 text-[10.5px] text-muted">
              {policy ? `${formatKes(policy.coverKes)} · Under ${policy.thresholdMm} mm` : "No active cover"}
            </p>
          </div>
          {lockedPolicies.length > 1 ? (
            <select
              className="field h-9 w-auto max-w-[160px] text-[11px]"
              value={selectedPolicyId}
              onChange={(event) => setSelectedPolicyId(event.target.value)}
              aria-label="Choose cover"
            >
              {lockedPolicies.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.ward}
                </option>
              ))}
            </select>
          ) : (
            <span className="rounded-full border border-line px-2.5 py-1 text-[9.5px] font-semibold text-muted">
              Active
            </span>
          )}
        </div>
      </section>

      <section className="mt-6">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Rainfall source</p>
        <div className="mt-2 grid grid-cols-2 rounded-[10px] border border-line">
          {[
            { key: "live" as const, label: "Live weather" },
            { key: "simulated" as const, label: "Demo amount" },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setMode(item.key)}
              disabled={checking}
              aria-pressed={mode === item.key}
              className={cn(
                "h-11 text-[11.5px] font-semibold transition-colors first:rounded-l-[9px] last:rounded-r-[9px]",
                mode === item.key ? "bg-forest-950 text-white" : "text-muted",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {mode === "live" ? (
        <section className="mt-6 rounded-[16px] border border-line bg-[#fbfaf7] p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                Rain, last {policy?.windowDays ?? 30} days
              </p>
              {preview.loading ? (
                <div className="skeleton mt-3 h-10 w-36 rounded-[7px]" />
              ) : preview.error ? (
                <p className="mt-2 text-[11.5px] leading-relaxed text-clay-600">{preview.error}</p>
              ) : (
                <p className="tabular mt-2 font-display text-[38px] leading-none tracking-[-0.03em] text-forest-950">
                  {preview.series ? `${preview.series.totalMm.toFixed(1)} mm` : "—"}
                </p>
              )}
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-forest-100 text-forest-700">
              <CloudRain className="h-5 w-5" />
            </span>
          </div>

          {preview.error && (
            <button
              type="button"
              className="mt-3 inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-forest-900 underline underline-offset-2"
              onClick={() => setRetry((value) => value + 1)}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Try again
            </button>
          )}

          {preview.series && (
            <p className="mt-3 border-t border-line pt-3 text-[9.5px] text-muted">
              {preview.series.startDate} to {preview.series.endDate} · Open-Meteo
            </p>
          )}
        </section>
      ) : (
        <section className="mt-6 rounded-[16px] border border-line bg-[#fbfaf7] p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Demo rainfall amount</p>
          <div className="mt-3 flex items-baseline gap-2">
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={300}
              step={0.1}
              value={simulatedRainfall}
              onChange={(event) => setSimulatedRainfall(event.target.value)}
              disabled={checking}
              className={cn(
                "tabular w-[104px] border-0 border-b border-line bg-transparent px-0 pb-1 font-display text-[42px] leading-none tracking-[-0.03em] text-forest-950 outline-none focus:border-forest-800",
                !manualValid && "border-clay-400",
              )}
              aria-label="Demo rainfall in millimetres"
            />
            <span className="text-[12px] text-muted">mm</span>
          </div>
          <input
            type="range"
            min={0}
            max={40}
            step={0.5}
            value={manualValid ? Math.min(40, manualValue) : 0}
            onChange={(event) => setSimulatedRainfall(event.target.value)}
            disabled={checking}
            aria-label="Demo rainfall slider"
            className="range mt-5"
            style={{
              background: `linear-gradient(to right, #a3573d 0%, #a3573d ${(Math.min(40, manualValid ? manualValue : 0) / 40) * 100}%, #dedcd3 ${(Math.min(40, manualValid ? manualValue : 0) / 40) * 100}%, #dedcd3 100%)`,
            }}
          />
          <div className="mt-3 flex justify-between text-[9.5px] text-muted">
            <span>0 mm</span>
            <span>{policy?.thresholdMm ?? 15} mm trigger</span>
            <span>40 mm</span>
          </div>
          {!manualValid && (
            <p className="mt-2 text-[10.5px] font-medium text-clay-600">Enter a value between 0 and 300 mm.</p>
          )}
        </section>
      )}

      {canPreview && assessment && (
        <section className="mt-6 rounded-[16px] border border-line bg-[#fbfaf7] p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                {assessment.drought ? "Payout due" : "No payout"}
              </p>
              <p className="mt-1.5 text-[13px] font-semibold text-forest-950">
                {assessment.drought ? "Rainfall is below the trigger." : "Rainfall reached the trigger."}
              </p>
              <p className="mt-1 text-[10.5px] text-muted">
                {assessment.rainfallMm.toFixed(1)} mm {assessment.drought ? "is under" : "is at or above"}{" "}
                {assessment.thresholdMm} mm.
              </p>
            </div>
            <span
              className={cn(
                "rounded-full px-2.5 py-1 text-[9.5px] font-semibold",
                assessment.drought ? "bg-clay-100 text-clay-600" : "bg-forest-100 text-forest-700",
              )}
            >
              {assessment.drought ? "Below" : "Above"}
            </span>
          </div>
        </section>
      )}

      {error && (
        <p role="alert" className="mt-5 border-l-2 border-clay-400 pl-3 text-[11.5px] leading-relaxed text-clay-600">
          {error}
        </p>
      )}

      <button
        type="button"
        className="btn btn-primary mt-6 w-full"
        disabled={!canRun}
        onClick={completeCheck}
      >
        {checking ? (
          <>
            <LoaderCircle className="h-4 w-4 animate-spin" />
            Checking rainfall
          </>
        ) : (
          <>
            Complete rain check
            <ArrowRight className="h-4 w-4" />
          </>
        )}
      </button>

      <p className="mt-4 text-center text-[9.5px] leading-relaxed text-muted/70">
        {mode === "simulated"
          ? "Demo amount only. This will still update your cover."
          : "Based on the last 30 complete days of rainfall in your ward."}
      </p>
    </div>
  );
}
