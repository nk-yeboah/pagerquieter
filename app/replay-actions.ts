"use server";

import { advanceReplay, skipReplay, startReplay as beginReplay, type ReplaySnapshot } from "@/lib/replay";

/** Reset to the seeded baseline and start the deterministic replay. */
export async function startReplay(): Promise<ReplaySnapshot> {
  return beginReplay();
}

/** Commit every alert that should have arrived by now and return the state. */
export async function replayTick(): Promise<ReplaySnapshot> {
  return advanceReplay();
}

/** Finish the replay immediately. */
export async function skipReplayNow(): Promise<ReplaySnapshot> {
  return skipReplay();
}
