import Redis from "ioredis";

const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
  maxRetriesPerRequest: null,
  lazyConnect: true,
});

export async function redisPing(): Promise<"ok" | "error"> {
  try {
    await redis.connect();
    const result = await redis.ping();
    return result === "PONG" ? "ok" : "error";
  } catch {
    return "error";
  }
}

export default redis;
