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
        {/* Bootstrap 5.3.2 CSS */}
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/css/bootstrap.min.css"
        />
        {/* Bootstrap Icons 1.11.3 */}
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css"
        />
        {/* Custom dark theme */}
        <link rel="stylesheet" href="/css/dark-theme.css" />
        {/* Favicon */}
        <link
          rel="icon"
          type="image/svg+xml"
          href="/favicon.svg"
        />
        <link rel="icon" href="/favicon.ico" />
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
              <a href="#" className="text-muted">
                CodeCrafters
              </a>
              . All rights reserved.
            </p>
          </div>
        </footer>
        {/* Bootstrap 5 JS Bundle */}
        <script
          src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/js/bootstrap.bundle.min.js"
          defer
        ></script>
      </body>
    </html>
  );
}
