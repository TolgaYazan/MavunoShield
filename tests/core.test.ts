import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  createHoldSecret,
  generatePolicyId,
  sha256Hex,
} from "../src/lib/crypto";
import {
  formatKes,
  formatRusd,
  formatRusdExact,
  shortHash,
} from "../src/lib/format";
import { decideVerdict } from "../src/lib/oracle/verdict";
import {
  BASE_RATE,
  COVER_MAX_KES,
  COVER_MIN_KES,
  DEFAULT_KES_PER_RUSD,
  POLICY_WINDOW_DAYS,
  RUSD_BASE_UNITS,
  TRIGGER_THRESHOLD_MM,
  calculatePremiumKes,
  calculateQuote,
  kesToRusdBase,
  rusdBaseToNumber,
} from "../src/lib/pricing";
import { createPolicySchema, evaluateSchema } from "../src/lib/validation";
import {
  COUNTIES,
  CROPS,
  findWard,
  getWardById,
  isSupportedCountyWard,
  listWards,
} from "../src/lib/wards";

test("pricing constants match the MavunoShield product brief", () => {
  assert.equal(DEFAULT_KES_PER_RUSD, 130);
  assert.equal(BASE_RATE, 0.08);
  assert.equal(TRIGGER_THRESHOLD_MM, 15);
  assert.equal(POLICY_WINDOW_DAYS, 30);
  assert.equal(COVER_MIN_KES, 500);
  assert.equal(COVER_MAX_KES, 2500);
  assert.equal(RUSD_BASE_UNITS, 100_000_000n);
});

test("kesToRusdBase converts with 8 decimals, integer math and half-up rounding", () => {
  assert.equal(kesToRusdBase(130, 130), 100_000_000n);
  assert.equal(kesToRusdBase(0, 130), 0n);
  assert.equal(kesToRusdBase(1, 130), 769_231n); // 0.00769231 RUSD rounded half-up
  // 1923.076923... -> 1923.07692308 (8 decimals, half-up)
  assert.equal(kesToRusdBase(2500, 130), 1_923_076_923n);
  // 190 / 130 = 1.4615384615... -> 1.46153846
  assert.equal(kesToRusdBase(190, 130), 146_153_846n);
  assert.equal(rusdBaseToNumber(kesToRusdBase(130, 130)), 1);
  assert.throws(() => kesToRusdBase(-1, 130));
  assert.throws(() => kesToRusdBase(10, 0));
});

test("premium formula: 8% of cover, ward multiplier, nearest KES 5, KES 40 floor", () => {
  assert.equal(calculatePremiumKes(2500, 0.94), 190); // 188 -> 190
  assert.equal(calculatePremiumKes(2500, 1.2), 240); // 240 -> 240
  assert.equal(calculatePremiumKes(2500, 0.5), 100);
  assert.equal(calculatePremiumKes(1500, 1.0), 120);
  assert.equal(calculatePremiumKes(1000, 1.0), 80);
  assert.equal(calculatePremiumKes(500, 0.5), 40); // 20 raw -> floor 40
  assert.equal(calculatePremiumKes(500, 1.0), 40); // 40 raw -> 40
  assert.equal(calculatePremiumKes(500, 1.2), 50); // 48 -> 50
});

test("calculateQuote produces a full dynamic quote for Nakuru Town East", () => {
  const ward = findWard("Nakuru", "Nakuru Town East");
  assert.ok(ward);
  const quote = calculateQuote({
    county: ward.county,
    ward: ward.ward,
    riskMultiplier: ward.riskMultiplier,
    crop: "Maize",
    coverKes: 2500,
  });

  assert.equal(quote.coverKes, 2500);
  assert.equal(quote.premiumKes, 190);
  assert.equal(quote.fxRate, 130);
  assert.equal(quote.coverRusdBase, "1923076923");
  assert.equal(quote.premiumRusdBase, "146153846");
  assert.equal(quote.thresholdMm, 15);
  assert.equal(quote.windowDays, 30);
  assert.equal(quote.coverBand, "max");
  assert.ok(quote.payoutMultiple > 13);
  assert.equal(quote.coverRusd, 19.23076923);
  assert.equal(quote.premiumRusd, 1.46153846);
});

test("calculateQuote respects a custom FX rate and clamps out-of-range cover", () => {
  const ward = findWard("Kiambu", "Kiambu Town");
  assert.ok(ward);
  const low = calculateQuote({
    county: ward.county,
    ward: ward.ward,
    riskMultiplier: ward.riskMultiplier,
    crop: "Coffee",
    coverKes: 10,
    fxRate: 100,
  });
  assert.equal(low.coverKes, COVER_MIN_KES);
  assert.equal(low.fxRate, 100);
  assert.equal(low.coverRusdBase, "500000000");

  const high = calculateQuote({
    county: ward.county,
    ward: ward.ward,
    riskMultiplier: ward.riskMultiplier,
    crop: "Coffee",
    coverKes: 999999,
    fxRate: 100,
  });
  assert.equal(high.coverKes, COVER_MAX_KES);
  assert.equal(high.coverRusdBase, "2500000000");
});

test("hold secret preimage hashes to its sha256 payment hash", () => {
  const secret = createHoldSecret();
  assert.match(secret.preimage, /^0x[0-9a-f]{64}$/);
  assert.match(secret.paymentHash, /^0x[0-9a-f]{64}$/);
  assert.equal(sha256Hex(secret.preimage), secret.paymentHash);

  const expected = `0x${createHash("sha256")
    .update(Buffer.from(secret.preimage.slice(2), "hex"))
    .digest("hex")}`;
  assert.equal(secret.paymentHash, expected);

  const zeroPreimage = `0x${"00".repeat(32)}`;
  assert.equal(
    sha256Hex(zeroPreimage),
    "0x66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925",
  );
  assert.equal(sha256Hex(zeroPreimage.slice(2)), sha256Hex(zeroPreimage));
  assert.throws(() => sha256Hex("0x1234"));
  assert.throws(() => sha256Hex("not-hex"));
});

test("policy ids have the MS- prefix and an unambiguous 6-character suffix", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 40; i += 1) {
    const id = generatePolicyId();
    assert.match(id, /^MS-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
    assert.ok(!/[01ILO]/.test(id.slice(3)));
    seen.add(id);
  }
  assert.ok(seen.size > 35);
});

test("drought trigger is strictly under 15 mm over 30 days", () => {
  const drought = decideVerdict({ mode: "historical", rainfallMm: 14.94 });
  assert.equal(drought.kind, "DROUGHT");
  assert.equal(drought.drought, true);
  assert.equal(drought.rainfallMm, 14.9);
  assert.equal(drought.simulated, false);
  assert.equal(drought.headline, "Drought trigger met");

  const boundary = decideVerdict({ mode: "historical", rainfallMm: 15 });
  assert.equal(boundary.kind, "NO_DROUGHT");
  assert.equal(boundary.drought, false);
  assert.equal(boundary.headline, "Rainfall trigger not met");

  assert.equal(decideVerdict({ mode: "live", rainfallMm: 0 }).drought, true);
  assert.equal(decideVerdict({ mode: "live", rainfallMm: 15.04 }).drought, false);
  assert.equal(decideVerdict({ mode: "live", rainfallMm: 61.8 }).kind, "NO_DROUGHT");
  assert.equal(decideVerdict({ mode: "historical", rainfallMm: 0.4 }).kind, "DROUGHT");
});

test("verdict modes label simulated input honestly and carry the source", () => {
  const simulated = decideVerdict({ mode: "simulated", rainfallMm: 8 });
  assert.equal(simulated.simulated, true);
  assert.equal(simulated.kind, "DROUGHT");
  assert.match(simulated.sourceLabel, /Simulated/i);
  assert.match(simulated.detail, /8\.0 mm over 30 days/);

  const live = decideVerdict({ mode: "live", rainfallMm: 20.5 });
  assert.equal(live.simulated, false);
  assert.match(live.sourceLabel, /Open-Meteo observed rainfall/);

  const historical = decideVerdict({ mode: "historical", rainfallMm: 0.4 });
  assert.match(historical.sourceLabel, /ERA5/);
});

test("verdict supports custom thresholds/windows and rejects invalid rainfall", () => {
  const custom = decideVerdict({
    mode: "historical",
    rainfallMm: 19.9,
    thresholdMm: 20,
    windowDays: 21,
  });
  assert.equal(custom.drought, true);
  assert.equal(custom.thresholdMm, 20);
  assert.equal(custom.windowDays, 21);
  assert.match(custom.detail, /over 21 days/);
  assert.throws(() => decideVerdict({ mode: "live", rainfallMm: -0.1 }));
  assert.throws(() => decideVerdict({ mode: "live", rainfallMm: Number.NaN }));
});

test("wards cover the five Phase 1 counties with 20 valid Kenyan wards", () => {
  const countyNames = COUNTIES.map((county) => county.name);
  assert.deepEqual(countyNames, ["Nakuru", "Kiambu", "Uasin Gishu", "Machakos", "Meru"]);
  assert.equal(COUNTIES.length, 5);
  assert.equal(listWards().length, 20);
  assert.equal(COUNTIES.filter((county) => county.wards.length === 4).length, 5);

  const ids = new Set<string>();
  for (const ward of listWards()) {
    assert.ok(!ids.has(ward.id), `duplicate ward id ${ward.id}`);
    ids.add(ward.id);
    assert.ok(ward.riskMultiplier > 0 && ward.riskMultiplier < 3);
    assert.ok(ward.latitude >= -5 && ward.latitude <= 5, `${ward.ward} latitude`);
    assert.ok(ward.longitude >= 33 && ward.longitude <= 42, `${ward.ward} longitude`);
    assert.ok(ward.crops.length > 0);
    for (const crop of ward.crops) assert.ok(CROPS.includes(crop));
    assert.equal(findWard(ward.county, ward.ward)?.id, ward.id);
    assert.equal(getWardById(ward.id)?.ward, ward.ward);
    assert.equal(isSupportedCountyWard(ward.county, ward.ward), true);
  }

  const nakuruEast = findWard("Nakuru", "Nakuru Town East");
  assert.ok(nakuruEast);
  assert.equal(nakuruEast.latitude, -0.3031);
  assert.equal(nakuruEast.longitude, 36.08);
  assert.equal(isSupportedCountyWard("Nakuru", "Mombasa Town"), false);
  assert.equal(findWard("Marsabit", "Any"), undefined);
});

test("validation accepts a valid quote request and rejects unsupported inputs", () => {
  const valid = createPolicySchema.safeParse({
    farmerName: "Wanjiku Kamau",
    farmerPhone: "",
    county: "Nakuru",
    ward: "Nakuru Town East",
    crop: "Maize",
    coverKes: 2500,
  });
  assert.equal(valid.success, true);

  const badCounty = createPolicySchema.safeParse({
    farmerName: "Wanjiku Kamau",
    county: "Mombasa",
    ward: "Mvita",
    crop: "Maize",
    coverKes: 2500,
  });
  assert.equal(badCounty.success, false);

  const coverTooLow = createPolicySchema.safeParse({
    farmerName: "Wanjiku Kamau",
    county: "Nakuru",
    ward: "Nakuru Town East",
    crop: "Maize",
    coverKes: 100,
  });
  assert.equal(coverTooLow.success, false);

  assert.equal(evaluateSchema.safeParse({ mode: "live" }).success, true);
  assert.equal(
    evaluateSchema.safeParse({ mode: "simulated", simulatedRainfallMm: 8.4 }).success,
    true,
  );
  assert.equal(evaluateSchema.safeParse({ mode: "magic" }).success, false);
});

test("formatting helpers preserve RUSD precision without float drift", () => {
  assert.equal(formatRusd(0), "0.00 RUSD");
  assert.equal(formatRusd(100_000_000n), "1.00 RUSD");
  assert.equal(formatRusd(1_923_076_923n), "19.23 RUSD");
  assert.equal(formatRusd(-500_000_000n), "-5.00 RUSD");
  assert.equal(formatRusd(5_000_000n, { decimals: 2 }), "0.05 RUSD");
  assert.equal(formatRusdExact(300_200_000n), "3.002 RUSD");
  assert.equal(formatRusdExact(100_000_000n), "1 RUSD");
  assert.equal(formatKes(2500), "KES 2,500");
  assert.equal(shortHash("0x1234567890abcdef"), "0x123456…abcdef");
  assert.equal(shortHash("0x1234567890abcdef", 4), "0x1234…cdef");
  assert.equal(shortHash(null), "—");
});
