/**
 * Download Bootstrap 5.3.2 and Bootstrap Icons 1.11.3 static assets
 * to public/css/ and public/js/ for local serving (DESIGN.md rule 5: no CDN).
 *
 * Run: node scripts/download-bootstrap.mjs
 * Called via "postinstall" in package.json.
 */

import { createWriteStream, existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

const BASE = "https://cdn.jsdelivr.net/npm";

const FILES = [
  {
    url: `${BASE}/bootstrap@5.3.2/dist/css/bootstrap.min.css`,
    dest: "public/css/bootstrap.min.css",
  },
  {
    url: `${BASE}/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css`,
    dest: "public/css/bootstrap-icons.min.css",
  },
  {
    url: `${BASE}/bootstrap-icons@1.11.3/font/fonts/bootstrap-icons.woff2`,
    dest: "public/css/bootstrap-icons.woff2",
  },
  {
    url: `${BASE}/bootstrap@5.3.2/dist/js/bootstrap.bundle.min.js`,
    dest: "public/js/bootstrap.bundle.min.js",
  },
];

async function download({ url, dest }) {
  // Skip if file already exists
  if (existsSync(dest)) {
    console.log(`  [skip] ${dest} already exists`);
    return;
  }

  console.log(`  [download] ${url} → ${dest}`);

  // Ensure destination directory exists
  const destDir = dest.split("/").slice(0, -1).join("/");
  if (destDir) {
    await mkdir(destDir, { recursive: true });
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Failed to download ${url}: ${response.status} ${response.statusText}`
    );
  }

  const contentType = response.headers.get("content-type") || "application/octet-stream";
  const body = response.body;

  if (!body) {
    throw new Error(`No response body from ${url}`);
  }

  const fileStream = createWriteStream(dest);
  await pipeline(body, fileStream);
  fileStream.close();
  console.log(`  [done]    ${dest}`);
}

async function main() {
  console.log("Downloading Bootstrap 5.3.2 + Bootstrap Icons 1.11.3 assets...\n");

  let failed = 0;
  for (const file of FILES) {
    try {
      await download(file);
    } catch (err) {
      console.error(`  [error]   ${file.dest}: ${err.message}`);
      failed++;
    }
  }

  if (failed > 0) {
    console.error(
      `\n${failed} file(s) failed to download. Assets may be incomplete.`
    );
    process.exitCode = 1;
  } else {
    console.log("\nAll Bootstrap assets downloaded successfully.");
  }
}

main();
