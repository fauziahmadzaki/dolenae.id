import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const version = process.env.NEXT_PUBLIC_APP_VERSION?.trim() || "0.1.0";
  const buildId = process.env.NEXT_PUBLIC_APP_BUILD_ID?.trim() || "dev";

  return NextResponse.json(
    { version, buildId },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    },
  );
}
