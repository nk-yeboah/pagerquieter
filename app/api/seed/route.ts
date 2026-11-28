import { NextResponse } from "next/server";
import { ensureSeeded, reseedDatabase } from "@/lib/seed";

export const dynamic = "force-dynamic";

/** Seed status. */
export async function GET() {
  const summary = await ensureSeeded();
  return NextResponse.json({ seeded: true, ...summary });
}

/**
 * Seed the demo database. `POST /api/seed?reset=1` (default) wipes and rebuilds
 * the 24-hour timeline; `?reset=0` only seeds when the database is empty.
 */
export async function POST(request: Request) {
  const reset = new URL(request.url).searchParams.get("reset") !== "0";
  const summary = reset ? await reseedDatabase() : await ensureSeeded();
  return NextResponse.json({
    seeded: true,
    reset,
    alerts: summary.alerts,
    incidents: summary.incidents,
    suppressed: summary.suppressed,
    anchor: new Date().toISOString(),
  });
}
