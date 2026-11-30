# Africa's Talking payout-destination OTP setup

Nexora has selected Africa's Talking for Kenya-first payout-destination phone verification.

## Server environment variables

Set these only in the Super-App server environment (Vercel project environment variables), never in client-prefixed variables:

- `AFRICASTALKING_USERNAME`
- `AFRICASTALKING_API_KEY`
- `AFRICASTALKING_ENVIRONMENT=sandbox` for initial integration tests; use `production` only after explicit release approval.
- `AFRICASTALKING_SENDER_ID` (optional; only after the sender ID is approved for the account).

Sandbox username is exactly `sandbox`. Use the sandbox API key generated in the Africa's Talking Sandbox application. The sandbox simulator does not deliver SMS to a normal handset; test numbers must be registered in the simulator.

## Current implementation boundary

`src/lib/africas-talking.ts` is a server-side transport adapter only. It validates Kenyan mobile numbers, sends a form-encoded request to the selected sandbox/live endpoint, and accepts provider response status codes 100, 101 or 102 as accepted/queued by the provider. This is not a delivery receipt.

OTP generation, hashed storage, five-minute expiry, attempt limits, resend throttling, destination activation and audit logging must be implemented in the authenticated server workflow before the transport is exposed to the Wallet UI. No API key belongs in browser code. Do not switch to production SMS or enable withdrawals until the full OTP lifecycle is tested.
