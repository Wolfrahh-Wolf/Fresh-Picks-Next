import { NextResponse } from "next/server";
import pool from "@/db";
import { redisPing } from "@/lib/redis";

function timeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

export async function GET() {
  let dbStatus: "ok" | "error" = "error";
  let redisStatus: "ok" | "error" = "error";

  // Liveness: process is running (always true since we're here)
  // Readiness: check Postgres
  try {
    await timeout(pool`SELECT 1`, 5000);
    dbStatus = "ok";
  } catch {
    dbStatus = "error";
  }

  // Readiness: check Redis
  try {
    redisStatus = await timeout(redisPing(), 5000);
  } catch {
    redisStatus = "error";
  }

  if (dbStatus === "error" || redisStatus === "error") {
    return NextResponse.json(
      { status: "DOWN", db: dbStatus, redis: redisStatus },
      { status: 503 },
    );
  }

  return NextResponse.json({ status: "UP", db: "ok", redis: "ok" });
}
