import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";
import { DEMO_EMAIL, DEMO_PASSWORD } from "@/lib/users";

export const metadata: Metadata = {
  title: "Create account",
  description: "Create your MavunoShield account and cover your next harvest.",
};

export default function SignupPage() {
  return <AuthForm mode="signup" demoEmail={DEMO_EMAIL} demoPassword={DEMO_PASSWORD} />;
}
