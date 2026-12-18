import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";
import { DEMO_EMAIL, DEMO_PASSWORD } from "@/lib/users";

export const metadata: Metadata = {
  title: "Log in",
  description: "Log in to your MavunoShield account.",
};

export default function LoginPage() {
  return <AuthForm mode="login" demoEmail={DEMO_EMAIL} demoPassword={DEMO_PASSWORD} />;
}
