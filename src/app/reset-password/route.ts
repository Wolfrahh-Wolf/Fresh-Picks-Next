/**
 * GET /reset-password — handles the reset password submission.
 *
 * This page redirects the user to the reset-password form with the token.
 * The actual form is at /reset-password with ?token=... query param.
 */

import { redirect } from "next/navigation";

export default async function ResetPasswordHandle({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  if (token) {
    redirect(`/reset-password?token=${encodeURIComponent(token)}`);
  }
  redirect("/login");
}
