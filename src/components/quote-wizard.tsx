"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, LoaderCircle, TriangleAlert } from "lucide-react";
import { cn, formatKes } from "@/lib/format";
import {
  calculateQuote,
  COVER_MIN_KES,
  COVER_STEP_KES,
  DEFAULT_COVER_KES,
  TRIGGER_THRESHOLD_MM,
} from "@/lib/pricing";
import { COUNTIES, CROPS, type Crop, type Ward } from "@/lib/wards";

const STEPS = ["Farm", "Cover", "Review"];
const ACTIVATION_STEPS = ["Confirm details", "Collect premium", "Activate cover"];

function getWard(countyName: string, wardName: string): Ward {
  const county = COUNTIES.find((item) => item.name === countyName) ?? COUNTIES[0];
  return county.wards.find((item) => item.ward === wardName) ?? county.wards[0];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function QuoteWizard({
  fxRate,
  farmerName,
  maxCoverKes,
  initialCounty = "Nakuru",
  initialWard = "Nakuru Town East",
}: {
  fxRate: number;
  farmerName: string;
  maxCoverKes: number;
  initialCounty?: string;
  initialWard?: string;
}) {
  const router = useRouter();
  const initialWardObj = getWard(initialCounty, initialWard);
  const initialCountyObj = COUNTIES.find((c) => c.name === initialWardObj.county) ?? COUNTIES[0];
  const initialCoverKes = Math.max(
    COVER_MIN_KES,
    Math.min(DEFAULT_COVER_KES, maxCoverKes),
  );

  const [step, setStep] = useState(0);
  const [countyName, setCountyName] = useState(initialCountyObj.name);
  const [wardName, setWardName] = useState(initialWardObj.ward);
  const [crop, setCrop] = useState<Crop>(initialWardObj.crops[0]);
  const [coverKes, setCoverKes] = useState(initialCoverKes);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [activeStep, setActiveStep] = useState(0);
  const errorRef = useRef<HTMLDivElement>(null);

  const county = COUNTIES.find((item) => item.name === countyName) ?? COUNTIES[0];
  const ward = getWard(countyName, wardName);
  const quote = useMemo(
    () =>
      calculateQuote({
        county: ward.county,
        ward: ward.ward,
        crop,
        coverKes,
        riskMultiplier: ward.riskMultiplier,
        fxRate,
        thresholdMm: TRIGGER_THRESHOLD_MM,
        windowDays: 30,
      }),
    [ward, crop, coverKes, fxRate],
  );

  useEffect(() => {
    if (!submitting) {
      setActiveStep(0);
      return;
    }
    const timerOne = window.setTimeout(() => setActiveStep((value) => Math.max(value, 1)), 900);
    const timerTwo = window.setTimeout(() => setActiveStep((value) => Math.max(value, 2)), 2700);
    return () => {
      window.clearTimeout(timerOne);
      window.clearTimeout(timerTwo);
    };
  }, [submitting]);

  function handleCountyChange(nextCountyName: string) {
    const nextCounty = COUNTIES.find((item) => item.name === nextCountyName) ?? COUNTIES[0];
    const nextWard = nextCounty.wards[0];
    setCountyName(nextCounty.name);
    setWardName(nextWard.ward);
    setCrop(nextWard.crops[0]);
  }

  function handleWardChange(nextWardName: string) {
    const nextWard = county.wards.find((item) => item.ward === nextWardName) ?? county.wards[0];
    setWardName(nextWard.ward);
    if (!nextWard.crops.includes(crop)) setCrop(nextWard.crops[0]);
  }

  function scrollToError() {
    window.setTimeout(() => errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    if (step < 2) {
      setStep((value) => Math.min(2, value + 1));
      return;
    }
    setError(null);

    setSubmitting(true);
    setActiveStep(0);
    try {
      const response = await fetch("/api/policies", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          farmerName,
          farmerPhone: "",
          county: ward.county,
          ward: ward.ward,
          crop,
          coverKes,
        }),
      });
      const payload = (await response.json()) as {
        policy?: { id: string };
        policyId?: string;
        error?: string;
      };

      if (!response.ok) {
        if (payload.policyId) {
          router.push(`/policies/${payload.policyId}`);
          return;
        }
        console.error(payload.error);
        setError("We could not activate your cover. Please try again.");
        setSubmitting(false);
        scrollToError();
        return;
      }

      if (!payload.policy?.id) {
        setError("We could not activate your cover. Please try again.");
        setSubmitting(false);
        scrollToError();
        return;
      }

      setActiveStep(3);
      await sleep(650);
      router.push(`/policies/${payload.policy.id}`);
    } catch {
      setError("We could not activate your cover. Check your connection and try again.");
      setSubmitting(false);
      scrollToError();
    }
  }

  const coverPct = Math.max(
    0,
    Math.min(100, ((coverKes - COVER_MIN_KES) / Math.max(1, maxCoverKes - COVER_MIN_KES)) * 100),
  );

  if (maxCoverKes < COVER_MIN_KES) {
    return (
      <div className="rounded-[18px] border border-dashed border-line px-6 py-12 text-center">
        <p className="font-display text-[25px] tracking-[-0.02em] text-forest-950">
          New covers are fully allocated.
        </p>
        <p className="mx-auto mt-2 max-w-sm text-[12px] leading-relaxed text-muted">
          We cannot issue a new cover right now. Please check back shortly.
        </p>
        <Link href="/policies" className="btn btn-primary mt-6">
          View my policies
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_290px] lg:gap-16">
        <form onSubmit={handleSubmit} className="min-w-0" noValidate>
          <div className="mb-8">
            <div className="grid grid-cols-3 gap-1.5">
              {STEPS.map((label, index) => (
                <div key={label}>
                  <div
                    className={cn(
                      "h-[3px] rounded-full transition-colors",
                      index <= step ? "bg-forest-950" : "bg-line",
                    )}
                  />
                  <p
                    className={cn(
                      "mt-2 text-[9.5px] font-semibold uppercase tracking-[0.12em]",
                      index === step ? "text-forest-950" : "text-muted/70",
                    )}
                  >
                    {label}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <fieldset disabled={submitting}>
            {step === 0 && (
              <section className="animate-fade-up">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Step 1 of 3</p>
                <h2 className="mt-3 font-display text-[29px] leading-[1.06] tracking-[-0.025em] text-forest-950">
                  Where is your farm?
                </h2>

                <div className="mt-7 grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="county" className="field-label">
                      County
                    </label>
                    <select
                      id="county"
                      className="field"
                      value={countyName}
                      onChange={(event) => handleCountyChange(event.target.value)}
                    >
                      {COUNTIES.map((item) => (
                        <option key={item.id} value={item.name}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="ward" className="field-label">
                      Ward
                    </label>
                    <select
                      id="ward"
                      className="field"
                      value={ward.ward}
                      onChange={(event) => handleWardChange(event.target.value)}
                    >
                      {county.wards.map((item) => (
                        <option key={item.id} value={item.ward}>
                          {item.ward}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="crop" className="field-label">
                      Crop
                    </label>
                    <select
                      id="crop"
                      className="field"
                      value={crop}
                      onChange={(event) => setCrop(event.target.value as Crop)}
                    >
                      {CROPS.filter((item) => ward.crops.includes(item)).map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </section>
            )}

            {step === 1 && (
              <section className="animate-fade-up">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Step 2 of 3</p>
                <h2 className="mt-3 font-display text-[29px] leading-[1.06] tracking-[-0.025em] text-forest-950">
                  How much cover?
                </h2>

                <div className="mt-8 rounded-[16px] border border-line bg-[#fbfaf7] p-5">
                  <p className="tabular font-display text-[46px] leading-none tracking-[-0.04em] text-forest-950">
                    {formatKes(coverKes)}
                  </p>
                  <p className="mt-2 text-[11.5px] text-muted">Paid to your wallet if the rain fails.</p>

                  <div className="mt-8">
                    <input
                      type="range"
                      min={COVER_MIN_KES}
                      max={maxCoverKes}
                      step={COVER_STEP_KES}
                      value={coverKes}
                      onChange={(event) => setCoverKes(Number(event.target.value))}
                      className="range"
                      aria-label="Cover amount in Kenyan shillings"
                      style={{
                        background: `linear-gradient(to right, #142018 0%, #142018 ${coverPct}%, #dedcd3 ${coverPct}%, #dedcd3 100%)`,
                      }}
                    />
                    <div className="mt-3 flex justify-between text-[10px] font-medium text-muted">
                      <span>KES {COVER_MIN_KES}</span>
                      <span>KES {maxCoverKes.toLocaleString("en-KE")}</span>
                    </div>
                  </div>

                  <div className="mt-7 flex items-center justify-between border-t border-line pt-4">
                    <span className="text-[11.5px] text-muted">Your premium</span>
                    <span className="tabular text-[15px] font-semibold text-forest-950">
                      {formatKes(quote.premiumKes)}
                    </span>
                  </div>
                </div>
              </section>
            )}

            {step === 2 && (
              <section className="animate-fade-up">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Step 3 of 3</p>
                <h2 className="mt-3 font-display text-[29px] leading-[1.06] tracking-[-0.025em] text-forest-950">
                  Review your cover.
                </h2>

                <div className="mt-7 rounded-[16px] border border-line bg-[#fbfaf7] px-5">
                  <dl className="divide-y divide-line">
                    <div className="flex items-center justify-between gap-4 py-4">
                      <dt className="text-[11.5px] text-muted">Farm</dt>
                      <dd className="text-right text-[13px] font-semibold text-forest-950">
                        {ward.ward}, {ward.county}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-4">
                      <dt className="text-[11.5px] text-muted">Crop</dt>
                      <dd className="text-[13px] font-semibold text-forest-950">{crop}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-4">
                      <dt className="text-[11.5px] text-muted">Cover amount</dt>
                      <dd className="tabular text-[13px] font-semibold text-forest-950">{formatKes(coverKes)}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-4">
                      <dt className="text-[11.5px] text-muted">Premium</dt>
                      <dd className="tabular text-[13px] font-semibold text-forest-950">{formatKes(quote.premiumKes)}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-4">
                      <dt className="text-[11.5px] text-muted">Rain trigger</dt>
                      <dd className="text-[13px] font-semibold text-forest-950">Under {quote.thresholdMm} mm</dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-4">
                      <dt className="text-[11.5px] text-muted">Cover holder</dt>
                      <dd className="text-right text-[13px] font-semibold text-forest-950">{farmerName}</dd>
                    </div>
                  </dl>
                </div>
              </section>
            )}
          </fieldset>

          {error && (
            <div
              ref={errorRef}
              role="alert"
              className="mt-6 flex items-start gap-2.5 border-l-2 border-clay-400 pl-3 text-[12px] font-medium leading-relaxed text-clay-600"
            >
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="mt-8 flex items-center gap-3">
            {step > 0 && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setError(null);
                  setStep((value) => Math.max(0, value - 1));
                }}
                disabled={submitting}
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
            )}
            <button type="submit" className="btn btn-primary flex-1 sm:flex-none" disabled={submitting}>
              {submitting ? (
                <>
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  Activating
                </>
              ) : step === 2 ? (
                <>
                  Activate cover
                  <ArrowRight className="h-4 w-4" />
                </>
              ) : (
                <>
                  Continue
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>

        <aside className="hidden lg:sticky lg:top-10 lg:block">
          <div className="border-t border-forest-950 pt-5">
            <p className="eyebrow">You pay</p>
            <p className="tabular mt-4 font-display text-[44px] leading-none tracking-[-0.035em] text-forest-950">
              {formatKes(quote.premiumKes)}
            </p>
            <p className="mt-2 text-[11.5px] text-muted">one-time premium</p>
          </div>

          <dl className="mt-7 space-y-4 border-t border-line pt-5">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-[11.5px] text-muted">Payout</dt>
              <dd className="tabular text-[12.5px] font-semibold text-forest-950">{formatKes(quote.coverKes)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-[11.5px] text-muted">Rain trigger</dt>
              <dd className="text-[12.5px] font-semibold text-forest-950">Under {quote.thresholdMm} mm</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-[11.5px] text-muted">Cover period</dt>
              <dd className="text-[12.5px] font-semibold text-forest-950">{quote.windowDays} days</dd>
            </div>
          </dl>

          <p className="mt-6 text-[10px] leading-[1.7] text-muted">
            Your cover starts as soon as your premium is paid. If rainfall stays below the trigger, the payout goes to
            your wallet.
          </p>
        </aside>
      </div>

      {submitting && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-forest-950/35 p-5 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Activating cover"
        >
          <div className="animate-pop w-full max-w-sm rounded-[20px] border border-line bg-[#fbfaf7] p-6">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-full border border-line">
                {activeStep >= 3 ? (
                  <Check className="h-4 w-4 text-forest-700" strokeWidth={2.5} />
                ) : (
                  <LoaderCircle className="h-4 w-4 animate-spin text-forest-700" />
                )}
              </span>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">MavunoShield</p>
                <h3 className="mt-0.5 text-[16px] font-semibold text-forest-950">
                  {activeStep >= 3 ? "Cover active" : "Setting up your cover"}
                </h3>
              </div>
            </div>

            <ol className="mt-6 space-y-4">
              {ACTIVATION_STEPS.map((label, index) => {
                const done = activeStep > index || activeStep >= 3;
                const current = activeStep === index && activeStep < 3;
                return (
                  <li key={label} className="flex items-center gap-3 text-[12.5px]">
                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[9px] font-semibold",
                        done
                          ? "border-forest-800 bg-forest-800 text-white"
                          : current
                            ? "border-sun-400 text-forest-950"
                            : "border-line text-muted",
                      )}
                    >
                      {done ? <Check className="h-3 w-3" strokeWidth={3} /> : index + 1}
                    </span>
                    <span className={cn(done || current ? "text-forest-950" : "text-muted")}>{label}</span>
                    {current && <LoaderCircle className="ml-auto h-3.5 w-3.5 animate-spin text-muted" />}
                  </li>
                );
              })}
            </ol>

            <p className="mt-6 border-t border-line pt-4 text-[10.5px] leading-relaxed text-muted">
              Please keep this screen open. Your cover will be ready in a moment.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
