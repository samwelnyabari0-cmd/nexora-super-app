# Supabase migration recovery archive

This directory preserves SQL payloads recovered from the active Supabase project's `supabase_migrations.schema_migrations` ledger.

## Safety boundary

- This is an **evidence archive only**, not an active migration directory.
- Supabase CLI migration files remain under `supabase/migrations/`; this archive is deliberately outside that directory.
- Do not execute these files, move them into `supabase/migrations/`, or use `supabase db push` based on this archive alone.
- No production SQL was executed, and no database schema, data, RLS policy, or migration ledger row was changed during recovery.

## Reconciliation

The live ledger contains 258 applied migrations, each with one retained SQL payload. The current repository contains 239 active migration files.

- 140 database payloads match existing repository files by Git blob SHA-1 (including documented newline/whitespace variants).
- 118 payloads have no exact local content match and are preserved under `applied/` using their authoritative database version and name.
- 99 local migration files do not exactly match any applied payload; they are listed in the manifest for manual review. This does **not** prove they are unapplied or safe to delete.
- 61 applied rows have a same-name local candidate with different SQL content; 57 have no same-name local file.

See `manifest.json` for the per-migration mapping, content hashes, recovery paths, and unmatched local files.
