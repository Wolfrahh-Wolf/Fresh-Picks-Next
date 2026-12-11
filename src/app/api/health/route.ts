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
  const timestamp = new Date().toISOString();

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

  const body = {
    status: dbStatus === "ok" && redisStatus === "ok" ? "ok" : "error",
    timestamp,
    version: "1.0.0",
    database: dbStatus,
    redis: redisStatus,
  };

  if (dbStatus === "error" || redisStatus === "error") {
    return NextResponse.json(body, { status: 503 });
  }

  return NextResponse.json(body);
}
