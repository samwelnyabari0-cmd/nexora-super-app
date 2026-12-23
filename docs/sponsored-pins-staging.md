# Sponsored Pins staging environment

## Database

Use the isolated Supabase project `nexora-promotion-commission-test`:

- Project ref: `xzrxpegiptlqiwrnlvej`
- Region: `us-east-1`
- This project contains the Sponsored Pins financial schema and controlled test records.
- Do not copy production user data into this project.
- Do not reset or truncate the existing commission test records; they are retained as regression fixtures.

The empty project `appnptmbcqeoqvmzcaai` is paused and is not the active staging database.

## Vercel

The staging branch is `staging/sponsored-pins`. Configure branch-scoped Preview environment variables for both Nexora app and admin:

- Supabase URL: `https://xzrxpegiptlqiwrnlvej.supabase.co`
- Public client key: the project's Supabase publishable key (or legacy anon key).
- Server-side Supabase service credential: the service-role credential belonging to this same test project only.

Never point a staging deployment at production credentials. Do not expose service-role credentials to client-side variables or source control.

## Safety boundaries

- Paystack must use sandbox credentials for any payment-flow tests.
- Do not enable or invoke live creator payouts, M-Pesa B2C, bank transfers, or other external disbursements.
- Settlement tests may credit only the internal test wallet.
- Keep production environment variables and production Supabase project unchanged.
- Review and settlement operations must be tested with non-production accounts and records only.

## Validation checklist

1. Confirm the Supabase project is `ACTIVE_HEALTHY`.
2. Verify Sponsored Pins migrations, RPCs, RLS, and grants on the test project.
3. Verify the app and admin Preview deployments resolve to the test project.
4. Exercise campaign creation, sandbox payment confirmation, promoter joining, leaderboard, manual risk review, and idempotent internal-wallet settlement.
5. Confirm no external payout provider was called and no production data changed.
