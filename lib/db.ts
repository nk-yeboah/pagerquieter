import "server-only";

/**
 * Thin D1 access layer.
 *
 * The app runs against the Freebuff Sites D1 binding (`env.DB`) both locally
 * (via the Wrangler dev bindings proxy) and in production. Locally the data
 * lives in `.wrangler/state`; in production it is the managed D1 database.
 */

export type DbStatement = {
  bind: (...values: unknown[]) => DbStatement;
  first: <T = Record<string, unknown>>() => Promise<T | null>;
  all: <T = Record<string, unknown>>() => Promise<{ results: T[] }>;
  run: () => Promise<unknown>;
};

export type Db = {
  prepare: (sql: string) => DbStatement;
  batch: (statements: DbStatement[]) => Promise<unknown[]>;
};

let cached: Db | null = null;

export async function getDb(): Promise<Db> {
  if (cached) return cached;

  const mod = await import("@opennextjs/cloudflare");
  const context = await mod.getCloudflareContext({ async: true });
  const binding = (context.env as Record<string, unknown>).DB as Db | undefined;

  if (!binding) {
    throw new Error(
      "The D1 binding `DB` is not available. Run with `next dev` (Wrangler dev bindings proxy) or deploy to Freebuff Sites.",
    );
  }

  cached = binding;
  return binding;
}

/** Run `fn` in a single D1 batch (D1 batches are transactional). */
export async function runBatch(statements: DbStatement[]): Promise<void> {
  if (statements.length === 0) return;
  const db = await getDb();
  // D1 accepts up to 100 statements per batch; chunk to stay well inside it.
  for (let i = 0; i < statements.length; i += 90) {
    await db.batch(statements.slice(i, i + 90));
  }
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
