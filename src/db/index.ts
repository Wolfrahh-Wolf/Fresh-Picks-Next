import postgres from "postgres";

function getDatabaseUrl(): string {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }
  return `postgresql://${process.env.POSTGRES_USER ?? "freshpicks"}:${process.env.POSTGRES_PASSWORD ?? ""}@${process.env.POSTGRES_HOST ?? "localhost"}:${process.env.POSTGRES_PORT ?? 5432}/${process.env.POSTGRES_DB ?? "freshpicks"}`;
}

export const pool = postgres(getDatabaseUrl(), {
  max: 10,
  connection: { timezone: "UTC" },
  types: {},
  transform: { undefined: null },
});

export default pool;
