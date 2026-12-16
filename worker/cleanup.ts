import { LIMITS, type Env } from "./types";

export interface CleanupSummary {
  expiredBoxesDeleted: number;
  stalePendingReaped: number;
  r2ObjectsDeleted: number;
}

const MAX_BATCH = 50;

export async function runCleanup(
  env: Env,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<CleanupSummary> {
  let expiredBoxesDeleted = 0;
  let stalePendingReaped = 0;
  let r2ObjectsDeleted = 0;

  // 1. Delete expired boxes in a bounded batch (respecting Workers Free 10 ms CPU budget).
  const expiredBoxes = await env.DB.prepare(
    `SELECT id FROM boxes WHERE expires_at <= ?1 LIMIT ?2`,
  )
    .bind(nowSeconds, MAX_BATCH)
    .all<{ id: string }>();

  const expiredIds = (expiredBoxes.results ?? []).map((r) => r.id);

  if (expiredIds.length > 0) {
    const placeholders = expiredIds.map((_, i) => `?${i + 1}`).join(",");
    const keysResult = await env.DB.prepare(
      `SELECT r2_key FROM items WHERE box_id IN (${placeholders}) AND r2_key IS NOT NULL`,
    )
      .bind(...expiredIds)
      .all<{ r2_key: string }>();

    const keys = (keysResult.results ?? []).map((r) => r.r2_key);
    if (keys.length > 0) {
      // R2 supports deleting up to 1,000 keys per call, and delete operations are free.
      await env.BUCKET.delete(keys);
      r2ObjectsDeleted += keys.length;
    }

    // Delete box rows (ON DELETE CASCADE removes items, session_unlocks, pairing_codes).
    await env.DB.prepare(`DELETE FROM boxes WHERE id IN (${placeholders})`)
      .bind(...expiredIds)
      .run();
    expiredBoxesDeleted = expiredIds.length;
  }

  // 2. Reap abandoned pending uploads older than PENDING_UPLOAD_TTL_SECONDS.
  const staleBefore = nowSeconds - LIMITS.PENDING_UPLOAD_TTL_SECONDS;
  const staleItems = await env.DB.prepare(
    `SELECT id, box_id, r2_key, size_bytes
     FROM items
     WHERE status = 'pending' AND created_at <= ?1
     LIMIT ?2`,
  )
    .bind(staleBefore, MAX_BATCH)
    .all<{
      id: string;
      box_id: string;
      r2_key: string | null;
      size_bytes: number;
    }>();

  const staleRows = staleItems.results ?? [];
  if (staleRows.length > 0) {
    const staleKeys = staleRows
      .map((r) => r.r2_key)
      .filter((k): k is string => Boolean(k));
    if (staleKeys.length > 0) {
      await env.BUCKET.delete(staleKeys);
      r2ObjectsDeleted += staleKeys.length;
    }

    const statements: D1PreparedStatement[] = [];
    for (const row of staleRows) {
      statements.push(
        env.DB.prepare(
          `UPDATE boxes SET bytes_reserved = MAX(0, bytes_reserved - ?1) WHERE id = ?2`,
        ).bind(row.size_bytes, row.box_id),
      );
      statements.push(
        env.DB.prepare(`DELETE FROM items WHERE id = ?1 AND status = 'pending'`).bind(
          row.id,
        ),
      );
    }
    await env.DB.batch(statements);
    stalePendingReaped = staleRows.length;
  }

  // 3. Purge expired sessions, unlocks, pairing codes, and rate-limit windows.
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM sessions WHERE expires_at <= ?1`).bind(nowSeconds),
    env.DB.prepare(`DELETE FROM session_unlocks WHERE expires_at <= ?1`).bind(
      nowSeconds,
    ),
    env.DB.prepare(`DELETE FROM pairing_codes WHERE expires_at <= ?1`).bind(
      nowSeconds,
    ),
    env.DB.prepare(`DELETE FROM rate_limits WHERE expires_at <= ?1`).bind(
      nowSeconds,
    ),
  ]);

  // 4. Reconcile global quota table against live boxes so drift can never lock out uploads.
  await env.DB.prepare(
    `UPDATE quota
     SET active_bytes = COALESCE((SELECT SUM(bytes_used) FROM boxes WHERE expires_at > ?1), 0),
         reserved_bytes = COALESCE((SELECT SUM(bytes_reserved) FROM boxes WHERE expires_at > ?1), 0)
     WHERE id = 1`,
  )
    .bind(nowSeconds)
    .run();

  return {
    expiredBoxesDeleted,
    stalePendingReaped,
    r2ObjectsDeleted,
  };
}
