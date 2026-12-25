import type { Metadata } from "next";
import "@/app/globals.css";
import Navbar from "@/components/Navbar";

export const metadata: Metadata = {
  title: "Fresh Picks",
  description:
    "Your neighbourhood grocery store, now online. Fresh produce, fast delivery.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        {/* Bootstrap 5.3.2 CSS (served locally per DESIGN.md rule 5: no CDN) */}
        {/* eslint-disable-next-line @next/next/no-css-tags */}
        <link
          rel="stylesheet"
          href="/css/bootstrap.min.css"
        />
        {/* Bootstrap Icons 1.11.3 (served locally per DESIGN.md rule 5: no CDN) */}
        {/* eslint-disable-next-line @next/next/no-css-tags */}
        <link
          rel="stylesheet"
          href="/css/bootstrap-icons.min.css"
        />
        {/* Custom dark theme */}
        {/* eslint-disable-next-line @next/next/no-css-tags */}
        <link rel="stylesheet" href="/css/dark-theme.css" />
        {/* Favicon — ?v= cache-bust replicates legacy config.FAVICON_VERSION
            (legacy-fresh-picks/app/config.py:51, default "2"; consumed at
            base.html:21-22). D-17. */}
        <link
          rel="icon"
          type="image/svg+xml"
          href="/favicon.svg?v=2"
        />
        <link rel="icon" href="/favicon.ico?v=2" />
      </head>
      <body>
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>
        <Navbar />
        <main id="main-content">{children}</main>
        <footer>
          <div className="container">
            <p className="mb-1">
              <i
                className="bi bi-basket3-fill me-1"
                style={{ color: "var(--accent)" }}
              ></i>{" "}
              <strong className="text-bright">FreshPicks</strong>{" "}
              &mdash;&nbsp; A Fresh Take on Grocery Shopping
            </p>
            <p className="mb-0">
              &copy; 2026{" "}
              <span className="text-muted">
                CodeCrafters
              </span>
              . All rights reserved.
            </p>
          </div>
        </footer>
        {/* Bootstrap 5 JS Bundle (served locally per DESIGN.md rule 5: no CDN) */}
        <script
          src="/js/bootstrap.bundle.min.js"
          defer
        ></script>
      </body>
    </html>
  );
}
