"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Eye, EyeOff, LoaderCircle, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/format";

type Mode = "login" | "signup";

interface AuthErrorPayload {
  error?: string;
}

export function AuthForm({
  mode,
  demoEmail,
  demoPassword,
}: {
  mode: Mode;
  demoEmail: string;
  demoPassword: string;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isSignup = mode === "signup";

  async function authenticate(credentials: { email: string; password: string }) {
    if (submitting) return;
    setError(null);
    setSubmitting(true);

    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          isSignup
            ? {
                name,
                email: credentials.email,
                phone,
                password: credentials.password,
              }
            : credentials,
        ),
      });
      const payload = (await response.json()) as AuthErrorPayload;
      if (!response.ok) {
        setError(payload.error ?? "We could not sign you in. Please try again.");
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("We could not reach MavunoShield. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await authenticate({ email, password });
  }

  async function handleDemoLogin() {
    setEmail(demoEmail);
    setPassword(demoPassword);
    await authenticate({ email: demoEmail, password: demoPassword });
  }

  return (
    <div className="w-full">
      <p className="eyebrow">{isSignup ? "Create account" : "Welcome back"}</p>
      <h1 className="mt-3 font-display text-[38px] leading-[1.02] tracking-[-0.035em] text-forest-950 sm:text-[42px]">
        {isSignup ? "Start your cover." : "Log in."}
      </h1>
      <p className="mt-3 max-w-sm text-[12.5px] leading-[1.7] text-muted">
        {isSignup
          ? "A few details, then you can protect your next harvest."
          : "Check your cover, see your payouts, and keep your season on track."}
      </p>

      <form onSubmit={handleSubmit} className="mt-8 space-y-4" noValidate>
        {isSignup && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="name" className="field-label">
                Full name
              </label>
              <input
                id="name"
                className="field"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Mary Wambui"
                autoComplete="name"
                maxLength={80}
                required
              />
            </div>
            <div>
              <label htmlFor="phone" className="field-label">
                Phone <span className="font-medium text-muted/70">(optional)</span>
              </label>
              <input
                id="phone"
                className="field"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="+254 7…"
                autoComplete="tel"
                inputMode="tel"
                maxLength={32}
              />
            </div>
          </div>
        )}

        <div>
          <label htmlFor="email" className="field-label">
            Email
          </label>
          <input
            id="email"
            type="email"
            className="field"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            inputMode="email"
            required
          />
        </div>

        <div>
          <label htmlFor="password" className="field-label">
            Password
          </label>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              className="field pr-11"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={isSignup ? "At least 8 characters" : "Your password"}
              autoComplete={isSignup ? "new-password" : "current-password"}
              minLength={isSignup ? 8 : undefined}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted transition hover:text-forest-900"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 border-l-2 border-clay-400 pl-3 text-[12px] font-medium leading-relaxed text-clay-600"
          >
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <button type="submit" className="btn btn-primary h-11 w-full" disabled={submitting}>
          {submitting ? (
            <>
              <LoaderCircle className="h-4 w-4 animate-spin" />
              {isSignup ? "Creating account" : "Logging in"}
            </>
          ) : isSignup ? (
            "Create account"
          ) : (
            "Log in"
          )}
        </button>
      </form>

      <p className="mt-5 text-center text-[11.5px] text-muted">
        {isSignup ? "Already have an account?" : "New to MavunoShield?"}{" "}
        <Link
          href={isSignup ? "/login" : "/signup"}
          className="font-semibold text-forest-900 underline decoration-line underline-offset-4 transition hover:decoration-forest-700"
        >
          {isSignup ? "Log in" : "Create an account"}
        </Link>
      </p>

      {!isSignup && (
        <div className="mt-8 border-t border-line pt-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            Just exploring?
          </p>
          <button
            type="button"
            onClick={handleDemoLogin}
            disabled={submitting}
            className={cn("btn btn-secondary mt-3 h-11 w-full")}
          >
            Use demo account
          </button>
          <p className="mt-2.5 text-center text-[9.5px] text-muted/80">
            {demoEmail} · {demoPassword}
          </p>
        </div>
      )}

      {isSignup && (
        <p className="mt-7 text-center text-[9.5px] leading-relaxed text-muted/70">
          By creating an account, you agree to the demo terms of this MavunoShield
          workspace.
        </p>
      )}
    </div>
  );
}
