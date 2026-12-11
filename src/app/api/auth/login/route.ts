import { NextResponse } from "next/server";

/**
 * Stub login endpoint.
 * Returns success message — full auth logic implemented in a later module.
 */
export async function POST() {
  return NextResponse.json(
    {
      status: "SUCCESS",
      message: "Login endpoint stub — full auth logic coming in a later module.",
    },
    { status: 200 },
  );
}
