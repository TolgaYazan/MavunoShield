import { redirect } from "next/navigation";

export default async function OracleRedirect({
  searchParams,
}: {
  searchParams: Promise<{ policy?: string }>;
}) {
  const params = await searchParams;
  redirect(params.policy ? `/rain?policy=${encodeURIComponent(params.policy)}` : "/rain");
}
