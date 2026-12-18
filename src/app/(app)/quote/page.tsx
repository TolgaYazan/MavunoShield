import type { Metadata } from "next";
import { QuoteWizard } from "@/components/quote-wizard";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getFiberStatus } from "@/lib/fiber/status";
import {
  COVER_MAX_KES,
  COVER_STEP_KES,
  getKesPerRusd,
  rusdBaseToNumber,
} from "@/lib/pricing";

export const metadata: Metadata = {
  title: "Get covered",
  description: "Build a drought cover for your ward and activate it in a few quick steps.",
};

export const dynamic = "force-dynamic";

export default async function QuotePage() {
  const user = await requireUser();
  const fxRate = getKesPerRusd();

  let maxCoverKes = 0;
  try {
    const fiber = await getFiberStatus();
    const payoutKes = Math.floor(rusdBaseToNumber(fiber.payoutLiquidityBase) * fxRate);
    maxCoverKes = Math.min(
      COVER_MAX_KES,
      Math.max(0, Math.floor(payoutKes / COVER_STEP_KES) * COVER_STEP_KES),
    );
  } catch {
    maxCoverKes = 0;
  }

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="New cover"
        title="Get covered."
        description="Three quick steps. No paperwork."
      />
      <QuoteWizard
        fxRate={fxRate}
        farmerName={user.name}
        maxCoverKes={maxCoverKes}
      />
    </div>
  );
}
