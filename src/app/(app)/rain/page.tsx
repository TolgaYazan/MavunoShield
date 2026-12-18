import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { RainCheck } from "@/components/rain-check";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { listPolicies } from "@/lib/policies";

export const metadata: Metadata = {
  title: "Rain check",
  description: "See whether your cover qualifies for a payout.",
};

export const dynamic = "force-dynamic";

export default async function RainPage({
  searchParams,
}: {
  searchParams: Promise<{ policy?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const policies = listPolicies({ userId: user.id });
  const selected = params.policy ? policies.find((policy) => policy.id === params.policy) : null;
  const backHref = selected ? `/policies/${selected.id}` : "/policies";

  return (
    <div className="animate-fade-up">
      <div className="mx-auto w-full max-w-[600px]">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted transition hover:text-forest-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {selected ? "Back to cover" : "Policies"}
        </Link>

        <PageHeader
          eyebrow="Rain check"
          title="Did the rain fail?"
          description="Check the rainfall for your active cover. If it stayed below the trigger, your payout is sent automatically."
          className="mt-5 mb-6"
        />

        <RainCheck policies={policies} initialPolicyId={params.policy} />
      </div>
    </div>
  );
}
