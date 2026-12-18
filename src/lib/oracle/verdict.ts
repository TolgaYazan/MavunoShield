import { TRIGGER_THRESHOLD_MM } from "../pricing";

export type VerdictMode = "live" | "historical" | "simulated";
export type VerdictKind = "DROUGHT" | "NO_DROUGHT";

export const VERDICT_MODES: VerdictMode[] = ["simulated", "historical", "live"];

export const THRESHOLD_LABEL = `Under ${TRIGGER_THRESHOLD_MM} mm over 30 days`;

export const MODE_META: Record<
  VerdictMode,
  {
    label: string;
    shortLabel: string;
    description: string;
    simulated: boolean;
    badge: string;
  }
> = {
  simulated: {
    label: "Simulated drought (demo)",
    shortLabel: "Simulated",
    description:
      "Operator-entered rainfall figure for a live demo. Clearly labelled as simulated; Fiber settlement is real.",
    simulated: true,
    badge: "SIMULATED",
  },
  historical: {
    label: "Historical replay",
    shortLabel: "Historical",
    description:
      "Replays a real past 30-day window using Open-Meteo's ERA5 historical archive. Verdict is computed from the data.",
    simulated: false,
    badge: "HISTORICAL REPLAY",
  },
  live: {
    label: "Live Open-Meteo",
    shortLabel: "Live",
    description:
      "Sums the last 30 complete days of observed rainfall for the policy's ward from Open-Meteo, then compares with the trigger.",
    simulated: false,
    badge: "LIVE DATA",
  },
};

export interface VerdictInput {
  mode: VerdictMode;
  rainfallMm: number;
  thresholdMm?: number;
  windowDays?: number;
}

export interface VerdictAssessment {
  mode: VerdictMode;
  kind: VerdictKind;
  drought: boolean;
  rainfallMm: number;
  thresholdMm: number;
  windowDays: number;
  /** Short result sentence, e.g. "Drought trigger met". */
  headline: string;
  /** Factual summary of the number versus the trigger. */
  detail: string;
  /** What produced the number (and whether it was simulated). */
  sourceLabel: string;
  simulated: boolean;
}

export function decideVerdict(input: VerdictInput): VerdictAssessment {
  if (!Number.isFinite(input.rainfallMm) || input.rainfallMm < 0) {
    throw new Error("Rainfall must be a non-negative number");
  }
  const thresholdMm = input.thresholdMm ?? TRIGGER_THRESHOLD_MM;
  const windowDays = input.windowDays ?? 30;
  const rainfallMm = Math.round(input.rainfallMm * 10) / 10;
  const drought = rainfallMm < thresholdMm;
  const meta = MODE_META[input.mode];

  const sourceLabel =
    input.mode === "live"
      ? `Open-Meteo observed rainfall (last ${windowDays} complete days)`
      : input.mode === "historical"
        ? "Open-Meteo historical archive (ERA5 reanalysis)"
        : "Simulated verdict for demo — not live weather";

  return {
    mode: input.mode,
    kind: drought ? "DROUGHT" : "NO_DROUGHT",
    drought,
    rainfallMm,
    thresholdMm,
    windowDays,
    headline: drought ? "Drought trigger met" : "Rainfall trigger not met",
    detail: drought
      ? `${rainfallMm.toFixed(1)} mm over ${windowDays} days is below the ${thresholdMm} mm trigger.`
      : `${rainfallMm.toFixed(1)} mm over ${windowDays} days meets or exceeds the ${thresholdMm} mm trigger.`,
    sourceLabel,
    simulated: meta.simulated,
  };
}

export function verdictKindLabel(kind: VerdictKind | string | null | undefined): string {
  if (kind === "DROUGHT") return "Drought";
  if (kind === "NO_DROUGHT") return "No drought";
  return "Pending";
}
