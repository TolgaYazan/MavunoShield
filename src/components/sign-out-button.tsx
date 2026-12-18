"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { LoaderCircle, LogOut } from "lucide-react";

export function SignOutButton() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) {
        setError("We could not sign you out. Please try again.");
        return;
      }
      router.replace("/login");
      router.refresh();
    } catch {
      setError("We could not reach MavunoShield. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={signOut} disabled={submitting} className="btn btn-secondary w-full sm:w-auto">
        {submitting ? (
          <>
            <LoaderCircle className="h-4 w-4 animate-spin" />
            Signing out
          </>
        ) : (
          <>
            <LogOut className="h-4 w-4" />
            Sign out
          </>
        )}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-[11.5px] leading-relaxed text-clay-600">
          {error}
        </p>
      )}
    </div>
  );
}
