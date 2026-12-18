export const RUSD_DECIMALS = 8;
export const RUSD_BASE = 100_000_000n;

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Formats an integer RUSD base-unit amount (8 decimals) without floating-point
 * rounding surprises. Defaults to 2 display decimals, half-up.
 */
export function formatRusd(
  base: string | bigint | number,
  options: { decimals?: number; symbol?: boolean; signed?: boolean } = {},
): string {
  const { decimals = 2, symbol = true, signed = false } = options;
  let value: bigint;
  try {
    value = typeof base === "bigint" ? base : BigInt(base);
  } catch {
    return symbol ? "— RUSD" : "—";
  }
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const unit = 10n ** BigInt(RUSD_DECIMALS);
  const whole = abs / unit;
  const fraction = abs % unit;

  let displayedFraction = 0n;
  if (decimals > 0) {
    const factor = 10n ** BigInt(RUSD_DECIMALS - decimals);
    const kept = fraction / factor;
    const remainder = fraction % factor;
    displayedFraction = remainder * 2n >= factor ? kept + 1n : kept;
  }
  let displayedWhole = whole;
  if (displayedFraction >= 10n ** BigInt(decimals)) {
    displayedWhole += 1n;
    displayedFraction = 0n;
  }

  const wholeText = displayedWhole.toLocaleString("en-US");
  const fractionText =
    decimals > 0 ? `.${displayedFraction.toString().padStart(decimals, "0")}` : "";
  const sign = negative ? "-" : signed ? "+" : "";
  return `${sign}${wholeText}${fractionText}${symbol ? " RUSD" : ""}`;
}

/** Converts an integer RUSD base-unit amount to a rounded KES display amount. */
export function rusdBaseToKes(base: string | bigint, fxRate: number): number {
  try {
    const value = typeof base === "bigint" ? base : BigInt(base);
    return Math.round((Number(value) / Number(RUSD_BASE)) * fxRate);
  } catch {
    return 0;
  }
}

/** Exact RUSD string with trailing zeros trimmed (max 8 decimals). */
export function formatRusdExact(base: string | bigint): string {
  const value = BigInt(base);
  const unit = RUSD_BASE;
  const whole = value / unit;
  const fraction = value % unit;
  if (fraction === 0n) return `${whole.toLocaleString("en-US")} RUSD`;
  const text = fraction.toString().padStart(RUSD_DECIMALS, "0").replace(/0+$/, "");
  return `${whole.toLocaleString("en-US")}.${text} RUSD`;
}

export function formatKes(amount: number, options: { decimals?: number } = {}): string {
  const { decimals = 0 } = options;
  return `KES ${amount.toLocaleString("en-KE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatNumber(value: number, decimals = 1): string {
  return value.toLocaleString("en-KE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatMm(value: number, decimals = 1): string {
  return `${formatNumber(value, decimals)} mm`;
}

export function formatDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-KE", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
    timeZone: "Africa/Nairobi",
  }).format(date);
}

export function formatDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-KE", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Africa/Nairobi",
  }).format(date);
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diff = Date.now() - then;
  const abs = Math.abs(diff);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (abs < minute) return diff >= 0 ? "just now" : "in a moment";
  if (abs < hour) return `${Math.round(abs / minute)}m ${diff >= 0 ? "ago" : "from now"}`;
  if (abs < day) return `${Math.round(abs / hour)}h ${diff >= 0 ? "ago" : "from now"}`;
  if (abs < 7 * day) return `${Math.round(abs / day)}d ${diff >= 0 ? "ago" : "from now"}`;
  return formatDate(iso);
}

export function shortHash(hash: string | null | undefined, edge = 6): string {
  if (!hash) return "—";
  if (hash.length <= edge * 2 + 1) return hash;
  return `${hash.slice(0, edge + 2)}…${hash.slice(-edge)}`;
}

export function kesToRusdNumber(kes: number, fxRate: number): number {
  return kes / fxRate;
}

/** First name / display greeting from a full name. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

export function initialsFromName(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "M"
  );
}

export function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
