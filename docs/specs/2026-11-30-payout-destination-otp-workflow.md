# Payout destination OTP workflow

This branch implements an M-Pesa phone ownership OTP workflow via Africa's Talking.

- Requires server-only `NEXORA_OTP_HASH_SECRET` (at least 32 characters, generated independently) plus the Africa's Talking sandbox username/API key/environment.
- Start server action normalizes Kenyan mobile numbers, checks a 60-second resend cooldown, creates six digits, stores a keyed HMAC hash with five-minute expiry, then calls the SMS adapter.
- Verify server action checks expiry and a maximum five attempts, then creates an active verified M-Pesa destination via service-role RPC.
- Bank destinations are deliberately excluded from phone OTP enrollment; account ownership validation is a separate workflow.
- Sandbox acceptance is not delivery confirmation. Sandbox may require registering simulated recipients. The Wallet UI is not yet connected pending further rate-limit/concurrency/security review and tests.
- Never expose SMS or OTP secrets in browser-prefixed variables.
