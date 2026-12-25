/**
 * /orders — "My Orders" page (DESIGN.md S11 L266-271 + U4 L153-157).
 *
 * Server wrapper: reads the session cookie with the edge decoder (Navbar
 * L23-38 pattern) to gate the page and pass the role to the client
 * component. src/proxy.ts already redirects logged-out visitors (its
 * protectedPaths cover /orders); this redirect is defence-in-depth and
 * supplies the `role` prop — "Email receipt" is user-role-only
 * (DESIGN S11 L269).
 *
 * Data loading + all interactivity live in OrdersPageClient.
 */

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { decodeSessionCookie } from "@/lib/session-edge";
import OrdersPageClient from "@/components/OrdersPageClient";

export const metadata = {
  title: "My Orders — FreshPicks",
  description: "Track all your past and current orders.",
};

export default async function OrdersPage() {
  const cookieStore = await cookies();
  const decoded = decodeSessionCookie(cookieStore.get("fp_session")?.value);

  if (!decoded) {
    redirect("/login/user");
  }

  return <OrdersPageClient role={decoded.role} />;
}
