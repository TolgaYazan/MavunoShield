import type { Crop, Ward } from "./wards";

/**
 * Hackathon demo economics. RUSD is a USD stablecoin on CKB Testnet, so KES
 * values are converted at a fixed, clearly labelled demo FX rate. No live FX
 * feed or real money is involved.
 */
export const DEFAULT_KES_PER_RUSD = 130;
export const BASE_RATE = 0.08;
export const TRIGGER_THRESHOLD_MM = 15;
export const POLICY_WINDOW_DAYS = 30;

export const COVER_MIN_KES = 500;
export const COVER_MAX_KES = 2500;
export const COVER_STEP_KES = 100;
export const DEFAULT_COVER_KES = 2500;

export const RUSD_BASE_UNITS = 100_000_000n;

export function getKesPerRusd(): number {
  const configured = Number(process.env.KES_PER_RUSD ?? DEFAULT_KES_PER_RUSD);
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_KES_PER_RUSD;
}

/** Converts whole KES to integer RUSD base units (8 decimals), half-up. */
export function kesToRusdBase(kes: number, fxRate = DEFAULT_KES_PER_RUSD): bigint {
  if (!Number.isFinite(kes) || kes < 0) throw new Error("KES amount must be a non-negative number");
  // Work in hundredths so decimal FX rates are handled exactly, rounding half-up.
  const numerator = BigInt(Math.round(kes * 100)) * RUSD_BASE_UNITS;
  const denominator = BigInt(Math.round(fxRate * 100));
  if (denominator <= 0n) throw new Error("FX rate must be positive");
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  return remainder * 2n >= denominator ? quotient + 1n : quotient;
}

export function rusdBaseToNumber(base: bigint | string): number {
  return Number(BigInt(base)) / Number(RUSD_BASE_UNITS);
}

export type CoverBand = "essential" | "standard" | "max";

export function coverBand(coverKes: number): CoverBand {
  if (coverKes <= 1000) return "essential";
  if (coverKes < 2000) return "standard";
  return "max";
}

/**
 * Premium formula: cover × 8% base rate × ward risk multiplier, rounded to
 * the nearest KES 5 with a KES 40 floor (so small covers still work on testnet).
 */
export function calculatePremiumKes(
  coverKes: number,
  riskMultiplier: number,
  options: { floorKes?: number } = {},
): number {
  const floor = options.floorKes ?? 40;
  const raw = coverKes * BASE_RATE * riskMultiplier;
  const rounded = Math.round(raw / 5) * 5;
  return Math.max(floor, rounded);
}

export interface QuoteResult {
  county: string;
  ward: string;
  crop: Crop | string;
  coverKes: number;
  premiumKes: number;
  riskMultiplier: number;
  baseRate: number;
  fxRate: number;
  thresholdMm: number;
  windowDays: number;
  coverRusdBase: string;
  premiumRusdBase: string;
  coverRusd: number;
  premiumRusd: number;
  payoutMultiple: number;
  estimatedPayoutKes: number;
  coverBand: CoverBand;
}

export function calculateQuote(
  input: Pick<Ward, "county" | "ward" | "riskMultiplier"> & {
    crop: Crop | string;
    coverKes: number;
    fxRate?: number;
    thresholdMm?: number;
    windowDays?: number;
  },
): QuoteResult {
  const fxRate = input.fxRate ?? getKesPerRusd();
  const coverKes = Math.min(COVER_MAX_KES, Math.max(COVER_MIN_KES, Math.round(input.coverKes)));
  const premiumKes = calculatePremiumKes(coverKes, input.riskMultiplier);
  const coverRusdBase = kesToRusdBase(coverKes, fxRate);
  const premiumRusdBase = kesToRusdBase(premiumKes, fxRate);
  const coverRusd = rusdBaseToNumber(coverRusdBase);
  const premiumRusd = rusdBaseToNumber(premiumRusdBase);

  return {
    county: input.county,
    ward: input.ward,
    crop: input.crop,
    coverKes,
    premiumKes,
    riskMultiplier: input.riskMultiplier,
    baseRate: BASE_RATE,
    fxRate,
    thresholdMm: input.thresholdMm ?? TRIGGER_THRESHOLD_MM,
    windowDays: input.windowDays ?? POLICY_WINDOW_DAYS,
    coverRusdBase: coverRusdBase.toString(),
    premiumRusdBase: premiumRusdBase.toString(),
    coverRusd,
    premiumRusd,
    payoutMultiple: premiumRusd > 0 ? Math.round((coverRusd / premiumRusd) * 10) / 10 : 0,
    estimatedPayoutKes: coverKes,
    coverBand: coverBand(coverKes),
  };
}

export function formatRiskMultiplier(multiplier: number): string {
  return `${multiplier.toFixed(2)}×`;
}
