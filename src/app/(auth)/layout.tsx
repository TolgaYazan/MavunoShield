import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CloudRain, ShieldCheck, Wallet } from "lucide-react";
import { Logo } from "@/components/logo";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const POINTS = [
  { icon: ShieldCheck, label: "Cover", detail: "From KES 500" },
  { icon: CloudRain, label: "Trigger", detail: "Rain under 15 mm" },
  { icon: Wallet, label: "Payout", detail: "Straight to wallet" },
];

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  if (user) redirect("/");

  return (
    <div className="min-h-screen bg-[#f5f3ec]">
      <header className="mx-auto flex h-20 w-full max-w-[1180px] items-center px-5 sm:px-8">
        <Link href="/login" aria-label="MavunoShield" className="inline-flex">
          <Logo theme="light" showTagline={false} />
        </Link>
        <span className="ml-auto rounded-full border border-line px-3 py-1.5 text-[9.5px] font-semibold uppercase tracking-[0.13em] text-muted">
          Season 2026
        </span>
      </header>

      <main className="mx-auto grid w-full max-w-[1180px] gap-14 px-5 pb-14 pt-2 sm:px-8 lg:min-h-[calc(100vh-80px)] lg:grid-cols-[minmax(0,1fr)_430px] lg:items-center lg:gap-20 lg:pt-0">
        <section className="hidden lg:block">
          <div className="relative overflow-hidden rounded-[28px] bg-forest-950 p-10 text-white">
            <p className="eyebrow eyebrow-on-dark">Drought cover · Kenya</p>
            <h2 className="mt-5 max-w-[430px] font-display text-[54px] leading-[0.96] tracking-[-0.035em]">
              Rain fails.
              <br />
              You still harvest.
            </h2>
            <p className="mt-6 max-w-[360px] text-[13px] leading-[1.75] text-forest-100/65">
              Cover your season from KES 500. If the rain stays away, the payout lands in your wallet.
            </p>

            <div className="mt-12 grid grid-cols-3 gap-4 border-t border-white/10 pt-6">
              {POINTS.map((point) => {
                const Icon = point.icon;
                return (
                  <div key={point.label}>
                    <Icon className="h-4 w-4 text-sun-300" strokeWidth={1.8} />
                    <p className="mt-3 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-forest-200/55">
                      {point.label}
                    </p>
                    <p className="mt-1 text-[11px] font-medium text-white/85">{point.detail}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="w-full max-w-[430px] justify-self-center lg:justify-self-end">{children}</section>
      </main>
    </div>
  );
}
