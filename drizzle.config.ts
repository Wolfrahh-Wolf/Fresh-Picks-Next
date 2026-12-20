import { defineConfig } from "drizzle-kit";

// drizzle-kit does not reliably auto-load .env, and the app's .env only
// carries POSTGRES_* vars (no DATABASE_URL). Node's built-in loadEnvFile
// (Node >= 20.12; this project requires Node >= 24) loads .env without
// adding a dependency. It is a no-op failure when the file is absent
// (e.g. CI where env vars are provided by the platform).
try {
  process.loadEnvFile();
} catch {
  // .env not present — rely on pre-set environment variables.
}

// Mirror src/db/index.ts getDatabaseUrl(): prefer an explicit DATABASE_URL,
// otherwise derive the connection string from POSTGRES_* so the same .env
// works for db:generate / db:migrate and the app. Secret values are never
// logged or committed — this only feeds dbCredentials.
function getDatabaseUrl(): string {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }
  return `postgresql://${process.env.POSTGRES_USER ?? "freshpicks"}:${process.env.POSTGRES_PASSWORD ?? ""}@${process.env.POSTGRES_HOST ?? "localhost"}:${process.env.POSTGRES_PORT ?? 5432}/${process.env.POSTGRES_DB ?? "freshpicks"}`;
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./src/db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: getDatabaseUrl(),
  },
});