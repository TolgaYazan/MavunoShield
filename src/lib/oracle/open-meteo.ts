import { WeatherDataError } from "../errors";

export type RainfallSource = "open-meteo-forecast" | "open-meteo-archive";

export interface DailyRainfall {
  /** Local calendar date in Africa/Nairobi, YYYY-MM-DD. */
  date: string;
  /** Daily precipitation total in millimetres. */
  rainfallMm: number;
}

export interface RainfallSeries {
  latitude: number;
  longitude: number;
  timezone: string;
  days: DailyRainfall[];
  totalMm: number;
  startDate: string;
  endDate: string;
  source: RainfallSource;
  sourceLabel: string;
  fetchedAt: string;
}

interface OpenMeteoDailyResponse {
  latitude?: number;
  longitude?: number;
  timezone?: string;
  daily?: {
    time?: string[];
    precipitation_sum?: Array<number | null>;
  };
  error?: boolean;
  reason?: string;
}

const FORECAST_ENDPOINT = "https://api.open-meteo.com/v1/forecast";
const ARCHIVE_API_ENDPOINT = "https://archive-api.open-meteo.com/v1/archive";

const CACHE_TTL_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12_000;

interface CacheEntry {
  expiresAt: number;
  value: RainfallSeries;
}

const cacheHost = globalThis as typeof globalThis & {
  __mavunoWeatherCache?: Map<string, CacheEntry>;
};
const weatherCache = (cacheHost.__mavunoWeatherCache ??= new Map<string, CacheEntry>());

/** Current calendar date in Africa/Nairobi (UTC+3, no daylight saving). */
export function nairobiToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Adds/subtracts days from a YYYY-MM-DD calendar date. */
export function addDays(date: string, delta: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Invalid date: ${date}`);
  const [year, month, day] = date.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(utc.getTime())) throw new Error(`Invalid date: ${date}`);
  utc.setUTCDate(utc.getUTCDate() + delta);
  return utc.toISOString().slice(0, 10);
}

export function isValidDateString(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year, month, day] = date.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

function assertCoordinates(latitude: number, longitude: number): void {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new WeatherDataError("Latitude must be between -90 and 90");
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new WeatherDataError("Longitude must be between -180 and 180");
  }
}

function roundMm(value: number): number {
  return Math.round(value * 10) / 10;
}

async function fetchOpenMeteo(url: string): Promise<OpenMeteoDailyResponse> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { accept: "application/json", "user-agent": "MavunoShield-Hackathon/0.1" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "network error";
    throw new WeatherDataError(`Could not reach Open-Meteo (${detail}). Try again shortly.`);
  }

  let payload: OpenMeteoDailyResponse;
  try {
    payload = (await response.json()) as OpenMeteoDailyResponse;
  } catch {
    throw new WeatherDataError(`Open-Meteo returned an unreadable response (HTTP ${response.status}).`);
  }

  if (!response.ok || payload.error) {
    throw new WeatherDataError(
      payload.reason
        ? `Open-Meteo: ${payload.reason}`
        : `Open-Meteo request failed with HTTP ${response.status}.`,
    );
  }

  if (!payload.daily?.time || !payload.daily.precipitation_sum) {
    throw new WeatherDataError("Open-Meteo response did not include daily precipitation data.");
  }

  return payload;
}

function toSeries(
  payload: OpenMeteoDailyResponse,
  options: {
    latitude: number;
    longitude: number;
    source: RainfallSource;
    sourceLabel: string;
    startDate: string;
    endDate: string;
    fetchedAt: string;
  },
): RainfallSeries {
  const times = payload.daily?.time ?? [];
  const totals = payload.daily?.precipitation_sum ?? [];
  const days: DailyRainfall[] = times.map((date, index) => ({
    date,
    rainfallMm: roundMm(Math.max(0, Number(totals[index] ?? 0) || 0)),
  }));
  if (days.length === 0) {
    throw new WeatherDataError("Open-Meteo returned no daily rainfall records for this location.");
  }
  const totalMm = roundMm(days.reduce((sum, day) => sum + day.rainfallMm, 0));
  return {
    latitude: Number(payload.latitude ?? options.latitude),
    longitude: Number(payload.longitude ?? options.longitude),
    timezone: payload.timezone ?? "Africa/Nairobi",
    days,
    totalMm,
    startDate: options.startDate,
    endDate: options.endDate,
    source: options.source,
    sourceLabel: options.sourceLabel,
    fetchedAt: options.fetchedAt,
  };
}

function getCached(key: string): RainfallSeries | null {
  const hit = weatherCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt < Date.now()) {
    weatherCache.delete(key);
    return null;
  }
  return hit.value;
}

function setCached(key: string, value: RainfallSeries): void {
  // Keep the in-memory cache small (prices/wards used during a demo).
  if (weatherCache.size > 120) weatherCache.clear();
  weatherCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
}

/**
 * Observed rainfall for the last `days` complete calendar days in Nairobi,
 * using Open-Meteo's Forecast API `past_days` (model/observation history).
 * Today's partial day is excluded.
 */
export async function fetchLiveRainfall(
  latitude: number,
  longitude: number,
  days = 30,
  now: Date = new Date(),
): Promise<RainfallSeries> {
  assertCoordinates(latitude, longitude);
  const windowDays = Math.max(1, Math.min(90, Math.round(days)));
  const today = nairobiToday(now);
  const key = `live:${latitude.toFixed(4)}:${longitude.toFixed(4)}:${windowDays}:${today}`;
  const cached = getCached(key);
  if (cached) return cached;

  const url = new URL(FORECAST_ENDPOINT);
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set("daily", "precipitation_sum");
  url.searchParams.set("timezone", "Africa/Nairobi");
  // +1 extra day, because "today" is returned as the final row and excluded.
  url.searchParams.set("past_days", String(windowDays + 1));
  url.searchParams.set("forecast_days", "1");

  const payload = await fetchOpenMeteo(url.toString());
  const times = payload.daily?.time ?? [];
  const totals = payload.daily?.precipitation_sum ?? [];
  const completedDays: DailyRainfall[] = [];
  for (let i = 0; i < times.length; i += 1) {
    if (times[i] < today) {
      completedDays.push({
        date: times[i],
        rainfallMm: roundMm(Math.max(0, Number(totals[i] ?? 0) || 0)),
      });
    }
  }
  const selected = completedDays.slice(-windowDays);
  if (selected.length === 0) {
    throw new WeatherDataError("Open-Meteo did not return completed daily rainfall records.");
  }

  const series = toSeries(
    {
      ...payload,
      daily: {
        time: selected.map((day) => day.date),
        precipitation_sum: selected.map((day) => day.rainfallMm),
      },
    },
    {
      latitude,
      longitude,
      source: "open-meteo-forecast",
      sourceLabel: "Open-Meteo observed rainfall",
      startDate: selected[0].date,
      endDate: selected[selected.length - 1].date,
      fetchedAt: new Date().toISOString(),
    },
  );
  setCached(key, series);
  return series;
}

/**
 * Historical rainfall over a 30-day window ending on `endDate` (inclusive),
 * using Open-Meteo's historical archive (ERA5 reanalysis). Archive data has a
 * multi-day publication delay, so `endDate` should be a past date.
 */
export async function fetchHistoricalRainfall(
  latitude: number,
  longitude: number,
  endDate: string,
  days = 30,
): Promise<RainfallSeries> {
  assertCoordinates(latitude, longitude);
  if (!isValidDateString(endDate)) {
    throw new WeatherDataError("Historical window end date must be YYYY-MM-DD.");
  }
  const windowDays = Math.max(1, Math.min(92, Math.round(days)));
  const startDate = addDays(endDate, -(windowDays - 1));
  const key = `archive:${latitude.toFixed(4)}:${longitude.toFixed(4)}:${startDate}:${endDate}`;
  const cached = getCached(key);
  if (cached) return cached;

  const url = new URL(ARCHIVE_API_ENDPOINT);
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set("start_date", startDate);
  url.searchParams.set("end_date", endDate);
  url.searchParams.set("daily", "precipitation_sum");
  url.searchParams.set("timezone", "Africa/Nairobi");

  const payload = await fetchOpenMeteo(url.toString());
  const series = toSeries(payload, {
    latitude,
    longitude,
    source: "open-meteo-archive",
    sourceLabel: "Open-Meteo historical archive (ERA5 reanalysis)",
    startDate,
    endDate,
    fetchedAt: new Date().toISOString(),
  });
  setCached(key, series);
  return series;
}

export function clearWeatherCache(): void {
  weatherCache.clear();
}
