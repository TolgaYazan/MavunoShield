import Link from "next/link";
import { ArrowRight, MapPin } from "lucide-react";

export default function NotFound() {
  return (
    <div className="animate-fade-up flex min-h-[60vh] items-center justify-center">
      <div className="card w-full max-w-lg px-6 py-10 text-center sm:px-10">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-cream-100 text-forest-700">
          <MapPin className="h-7 w-7" />
        </div>
        <p className="eyebrow mt-6">404 · Off the shamba</p>
        <h1 className="mt-2 font-display text-[34px] leading-[1.05] tracking-[-0.015em] text-forest-950">
          We couldn&apos;t find that page.
        </h1>
        <p className="mt-3 text-[13.5px] leading-relaxed text-muted">
          The policy or page you&apos;re looking for doesn&apos;t exist in this demo workspace. Head back to the
          overview or browse issued policies.
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row">
          <Link href="/" className="btn btn-primary">
            Back to overview
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link href="/policies" className="btn btn-secondary">
            Browse policies
          </Link>
        </div>
      </div>
    </div>
  );
}
