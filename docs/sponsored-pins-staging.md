# Sponsored Pins staging environment

## Isolated database

Use the isolated Supabase commission-test project for Sponsored Pins staging:

- Project: `nexora-promotion-commission-test`
- Project ref: `xzrxpegiptlqiwrnlvej`
- Project URL: `https://xzrxpegiptlqiwrnlvej.supabase.co`
- Last confirmed project status: `ACTIVE_HEALTHY` on 2026-12-30.

Do not copy production user data into this project. Do not reset or truncate retained regression fixtures without an explicit test-data maintenance plan.

## Vercel Preview configuration

The staging branch is `staging/sponsored-pins`. Configure branch-scoped Preview variables for this branch only:

- Supabase URL and publishable/anon key from the isolated test project.
- `SUPABASE_SERVICE_ROLE_KEY` from the same isolated test project, stored only as a server-side secret.
- `UDC_PAYSTACK_2_API_KEY` must be a Paystack test-mode secret if gateway tests are enabled.

Never point Preview at production credentials. Never expose service-role credentials to client-side variables or source control. Do not copy production Paystack credentials into Preview.

## Financial safety

- Run payment and refund checks only with Paystack test-mode credentials.
- Do not enable or invoke live creator payouts, M-Pesa B2C, Daraja payouts, bank transfers, or other external disbursements.
- Internal settlement tests may credit only the isolated test wallet.
- Keep production environment variables, production Supabase, and production balances unchanged.

## Validation checklist

1. Confirm the isolated Supabase project is `ACTIVE_HEALTHY`.
2. Verify Sponsored Pins migrations, RPCs, RLS policies, and grants in the test project.
3. Verify Super-App and Admin Preview deployments resolve to the isolated project and use only isolated test credentials.
4. Provision a separate staging admin identity in the isolated project and grant only the required platform-admin role.
5. Exercise campaign creation, test-mode payment confirmation, promoter joining, leaderboard, manual risk review, and idempotent internal-wallet settlement.
6. Exercise Paystack test-mode refund initiation and signed webhook reconciliation, including duplicate events and ambiguous timeout recovery.
7. Confirm no external payout provider was called and no production data, wallet, or balance changed.
8. Run full CI and inspect both Preview deployments before considering release.

This document records the intended safe setup. It does not claim that branch-scoped server secrets, a staging admin identity, gateway tests, or end-to-end manual review/settlement have been completed.
