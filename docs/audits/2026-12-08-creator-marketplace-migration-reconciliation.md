# Creator Marketplace production migration reconciliation

**Date:** 2026-12-08  
**Status:** Read-only reconciliation; no production database changes made.

## Summary

The production Supabase migration ledger contains four Creator Marketplace entries. The current repository migration directory contains only three related SQL files, and their numeric prefixes do not match the applied ledger versions. The applied brand-approval migration file is absent from the current repository tree.

Do not replay, rename, or mark any of these migrations as applied. Do not run `supabase db push` until the migration directory and ledger have been reconciled in a reviewed forward-only change.

## Production migration ledger

| Applied version | Ledger name |
|---|---|
| `20261208102326` | `creator_marketplace_setup_foundation` |
| `20261208105833` | `creator_marketplace_brand_approvals` |
| `20261208110503` | `creator_marketplace_campaign_workflows` |
| `20261208111958` | `creator_marketplace_creator_discovery` |

## Current repository files

| Repository file | Observed status |
|---|---|
| `20261208110000_creator_marketplace_setup_foundation.sql` | Name matches ledger entry; version differs |
| `20261208150000_creator_marketplace_campaign_workflows.sql` | Name matches ledger entry; version differs |
| `20261208160000_creator_marketplace_creator_discovery.sql` | Name matches ledger entry; version differs |
| Brand approvals migration | No matching SQL file exists in current `main` tree |

## Live production schema observations

Read-only inspection of production confirmed:

- Tables exist: `creator_marketplace_profiles`, `creator_marketplace_brand_approvals`, `creator_marketplace_brands`, `creator_marketplace_campaigns`, `creator_marketplace_invitations`, `creator_marketplace_applications`, and `nexora_feature_flags`.
- The live columns, defaults, constraints, indexes, and policies for the profiles/brands/campaigns/invitations/applications/feature-flag objects were consistent with the three current repository SQL files inspected.
- The live creator-discovery function `get_eligible_marketplace_creators(integer)` matches the function body in the repository discovery migration.
- `creator_marketplace_brand_approvals` has one row per `business_id`; columns are `business_id`, `status`, `review_note`, `reviewed_by`, `reviewed_at`, `approved_by`, `approved_at`, `revoked_at`, `created_at`, and `updated_at`.
- The approval table has a status check for `pending/approved/rejected/revoked`, a 2,000-character review-note limit, foreign keys to profiles and auth users, a primary key on `business_id`, and an index on `(status, updated_at DESC)`.
- RLS is enabled on the approval table; no client-facing policies were found. Table privileges observed were limited to `service_role` and the database owner.
- The production `creator_marketplace_enabled` flag is `false`.
- The approval table currently contains zero rows.

These observations confirm the current live contract, but they do not recover the exact historical SQL text of the missing applied migration.

## Safe next actions

1. Recover the original SQL for applied version `20261208105833` from a trusted backup, migration artifact, or deployment record. If it cannot be recovered, prepare a clearly labeled reconstruction from the live schema and obtain review; do not represent reconstructed SQL as the original.
2. Establish whether the three timestamp-mismatched repository files are the exact historical SQL that produced the live schema. The schema comparison is encouraging but is not a cryptographic/source-level proof of historical content.
3. Preserve the existing production ledger entries. Do not edit the remote migration ledger manually.
4. Choose one documented forward-only migration naming convention for all future Stage 3 DDL, using new versions greater than the latest applied migration.
5. Before applying any new DDL, review the migration diff, run it against a disposable database, verify RLS/grants/indexes, and confirm the Marketplace flag remains OFF.

## Verification boundary

- All queries in this reconciliation were read-only metadata or count/flag queries.
- No user identity data or KYC evidence was accessed.
- No production table, policy, function, grant, migration ledger, storage object, or feature flag was modified.


## Follow-up evidence recovery — 2027-01-01

A read-only query of `supabase_migrations.schema_migrations` recovered the exact original SQL for all four applied Creator Marketplace migrations.

- `20261208102326 / creator_marketplace_setup_foundation`: exact normalized match to the repository SQL.
- `20261208105833 / creator_marketplace_brand_approvals`: original SQL recovered from the remote ledger; the missing local migration file has been restored as `supabase/migrations/20261208105833_creator_marketplace_brand_approvals.sql`.
- `20261208110503 / creator_marketplace_campaign_workflows`: exact normalized match to the repository SQL.
- `20261208111958 / creator_marketplace_creator_discovery`: exact normalized match to the repository SQL.

The restored file is a source-control recovery of a migration already recorded as applied remotely. **It was not executed against production.** No migration repair, schema change, grant change, policy change, feature-flag change, or financial operation was performed.

This resolves the previously missing Marketplace brand-approval SQL artifact, but it does not resolve the full 258-row migration-history drift or authorise Marketplace activation. Continue the deterministic SQL-body comparison across all remote migrations and retain the separate escrow, payout, KYC, and sandbox verification gates.
