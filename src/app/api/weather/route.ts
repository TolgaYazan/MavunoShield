import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { errorStatus } from "@/lib/errors";
import {
  addDays,
  fetchHistoricalRainfall,
  fetchLiveRainfall,
  isValidDateString,
  nairobiToday,
} from "@/lib/oracle/open-meteo";
import { TRIGGER_THRESHOLD_MM } from "@/lib/pricing";
import { findWard } from "@/lib/wards";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to check rainfall." }, { status: 401 });
  }

  try {
    const url = new URL(request.url);
    const county = url.searchParams.get("county");
    const wardName = url.searchParams.get("ward");
    const mode = url.searchParams.get("mode") === "historical" ? "historical" : "live";
    const days = Math.max(1, Math.min(90, Number(url.searchParams.get("days") ?? 30) || 30));

    let latitude: number | undefined;
    let longitude: number | undefined;
    let resolvedLabel: { county: string; ward: string } | null = null;

    if (county && wardName) {
      const ward = findWard(county, wardName);
      if (!ward) {
        return NextResponse.json(
          { error: "Unsupported county or ward for Phase 1." },
          { status: 400 },
        );
      }
      latitude = ward.latitude;
      longitude = ward.longitude;
      resolvedLabel = { county: ward.county, ward: ward.ward };
    } else {
      const latParam = url.searchParams.get("latitude");
      const lonParam = url.searchParams.get("longitude");
      if (latParam !== null && lonParam !== null) {
        latitude = Number(latParam);
        longitude = Number(lonParam);
      }
      if (
        latitude === undefined ||
        longitude === undefined ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude)
      ) {
        return NextResponse.json(
          { error: "Provide county and ward, or valid latitude and longitude." },
          { status: 400 },
        );
      }
    }

    if (mode === "historical") {
      const endDate = url.searchParams.get("endDate") ?? "";
      if (!isValidDateString(endDate)) {
        return NextResponse.json(
          { error: "Historical replay needs an end date in YYYY-MM-DD format." },
          { status: 400 },
        );
      }
      const latestArchiveDate = addDays(nairobiToday(), -5);
      if (endDate > nairobiToday()) {
        return NextResponse.json(
          { error: "Historical replay end date cannot be in the future." },
          { status: 400 },
        );
      }
      if (endDate > latestArchiveDate) {
        return NextResponse.json(
          {
            error: `Archive data is published with a multi-day delay. Choose an end date on or before ${latestArchiveDate}.`,
          },
          { status: 400 },
        );
      }
      const series = await fetchHistoricalRainfall(latitude, longitude, endDate, days);
      return NextResponse.json(
        {
          series,
          mode,
          location: resolvedLabel,
          thresholdMm: TRIGGER_THRESHOLD_MM,
          latestArchiveDate,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const series = await fetchLiveRainfall(latitude, longitude, days);
    return NextResponse.json(
      {
        series,
        mode,
        location: resolvedLabel,
        thresholdMm: TRIGGER_THRESHOLD_MM,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Weather request failed" }, {
      status: errorStatus(error),
    });
  }
}
