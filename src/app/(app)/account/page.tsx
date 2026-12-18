import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { SignOutButton } from "@/components/sign-out-button";
import { requireUser } from "@/lib/auth";
import { formatDate, initialsFromName } from "@/lib/format";
import { listPolicies } from "@/lib/policies";

export const metadata: Metadata = {
  title: "Account",
  description: "Your MavunoShield profile and sign-in.",
};

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await requireUser();
  const policies = listPolicies({ userId: user.id });
  const active = policies.filter((policy) => policy.status === "LOCKED").length;

  return (
    <div className="animate-fade-up">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted transition hover:text-forest-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Home
      </Link>

      <header className="mt-5">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Profile</p>
        <h1 className="mt-2.5 font-display text-[32px] leading-[1.02] tracking-[-0.025em] text-forest-950 sm:text-[38px]">
          Account.
        </h1>
        <p className="mt-2 text-[12.5px] text-muted">Your details and sign-in.</p>
      </header>

      <section className="mt-7 rounded-[18px] border border-line bg-[#fbfaf7] p-5">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-forest-950 text-[17px] font-semibold text-white">
            {initialsFromName(user.name)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[16px] font-semibold tracking-[-0.015em] text-forest-950">
              {user.name}
            </p>
            <p className="mt-0.5 truncate text-[11.5px] text-muted">{user.email}</p>
          </div>
        </div>

        <dl className="mt-6 divide-y divide-line border-t border-line">
          <div className="flex items-center justify-between gap-4 py-3.5">
            <dt className="text-[11.5px] text-muted">Phone</dt>
            <dd className="text-right text-[12.5px] font-semibold text-forest-950">
              {user.phone || "Not added"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3.5">
            <dt className="text-[11.5px] text-muted">Member since</dt>
            <dd className="text-[12.5px] font-semibold text-forest-950">{formatDate(user.createdAt)}</dd>
          </div>
        </dl>
      </section>

      <section className="mt-5 grid grid-cols-2 gap-3">
        <div className="rounded-[16px] border border-line bg-[#fbfaf7] p-4">
          <p className="text-[9.5px] font-semibold uppercase tracking-[0.13em] text-muted">Active cover</p>
          <p className="tabular mt-2 font-display text-[30px] leading-none text-forest-950">{active}</p>
        </div>
        <div className="rounded-[16px] border border-line bg-[#fbfaf7] p-4">
          <p className="text-[9.5px] font-semibold uppercase tracking-[0.13em] text-muted">Policies</p>
          <p className="tabular mt-2 font-display text-[30px] leading-none text-forest-950">{policies.length}</p>
        </div>
      </section>

      <section className="mt-7 rounded-[18px] border border-line bg-[#fbfaf7] p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-forest-100 text-forest-700">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[12.5px] font-semibold text-forest-950">Signed in on this device</p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
              Sign out if you are using a shared phone. Your cover and payouts stay safe.
            </p>
          </div>
        </div>
        <div className="mt-5 border-t border-line pt-4">
          <SignOutButton />
        </div>
      </section>
    </div>
  );
}
