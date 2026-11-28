#!/usr/bin/env node
/**
 * Rebuild the synthetic demo timeline.
 *
 * The app seeds itself on first request, so this script is only needed when you
 * want to re-anchor the 24-hour window to "now" (for example right before a
 * demo). It requires the dev server to be running.
 *
 *   npm run dev
 *   npm run seed            # or: BASE_URL=http://localhost:3000 npm run seed
 */

const base = process.env.BASE_URL ?? "http://localhost:3000";

try {
  const response = await fetch(`${base}/api/seed`, { method: "POST" });
  const body = await response.json();
  if (!response.ok) {
    console.error(`Seed failed (${response.status}):`, body);
    process.exit(1);
  }
  console.log(
    `Seeded PagerQuieter at ${base}: ${body.alerts} alerts, ${body.incidents} incidents, ${body.suppressed} duplicate pages suppressed.`,
  );
} catch (error) {
  console.error(
    `Could not reach ${base}. Start the app with "npm run dev" first, or set BASE_URL to the running instance.`,
  );
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
