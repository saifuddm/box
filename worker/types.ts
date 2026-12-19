export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  SERVER_PEPPER: string;
  LOCAL_STORAGE_SECRET?: string;
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
}

export const LIMITS = {
  /** 50 MiB cumulative files/images per box */
  MAX_BOX_BYTES: 50 * 1024 * 1024,
  /** 5 GiB hard global ceiling (well inside R2's 10 GB-month free tier) */
  GLOBAL_MAX_BYTES: 5 * 1024 * 1024 * 1024,
  /** Max items (notes + images + files) per box */
  MAX_ITEMS_PER_BOX: 25,
  /** 64 KiB max UTF-8 byte length per text note */
  MAX_NOTE_BYTES: 64 * 1024,
  /** 24 hour box lifetime */
  BOX_TTL_SECONDS: 24 * 60 * 60,
  /** 10 minute pairing code lifetime */
  PAIRING_CODE_TTL_SECONDS: 10 * 60,
  /** 5 minute presigned PUT lifetime */
  UPLOAD_URL_TTL_SECONDS: 5 * 60,
  /** 10 minute presigned GET lifetime */
  DOWNLOAD_URL_TTL_SECONDS: 10 * 60,
  /** Stale pending uploads reaped after 10 minutes */
  PENDING_UPLOAD_TTL_SECONDS: 10 * 60,
  /** Rate limits */
  CREATE_PER_MIN: 5,
  UPLOAD_PRESIGN_PER_MIN: 20,
  AUTH_FAILURES_PER_15_MIN: 5,
  PAIR_LOOKUPS_PER_15_MIN: 5,
  PAIR_CREATES_PER_MIN: 10,
  /** Note edits and reorders */
  EDITS_PER_MIN: 60,
  /** Outbound link preview fetches */
  LINK_PREVIEWS_PER_MIN: 10,
  /** Link preview fetch limits */
  LINK_PREVIEW_TIMEOUT_MS: 3000,
  LINK_PREVIEW_MAX_BYTES: 256 * 1024,
  LINK_PREVIEW_MAX_REDIRECTS: 3,
} as const;

export interface BoxRow {
  id: string;
  name: string;
  pass_salt: string | null;
  pass_verifier: string | null;
  bytes_used: number;
  bytes_reserved: number;
  created_at: number;
  expires_at: number;
}

export interface ItemRow {
  id: string;
  box_id: string;
  kind: "text" | "image" | "file";
  body: string | null;
  r2_key: string | null;
  filename: string | null;
  mime_type: string | null;
  size_bytes: number;
  status: "pending" | "ready";
  hide_content: number;
  created_at: number;
  /** JSON LinkMeta once a link preview was attempted, otherwise null */
  link_meta: string | null;
  /** Display order within the box, ascending; new items get MAX + 1 */
  position: number;
}
