# Daraja STK Push API contract

**Status:** Approved for production STK initiation and callback-only settlement.
Callback source IP allowlisting is required. Staff may manually query a pending
STK request; successful settlement still waits for the callback receipt.
Scheduled reconciliation is disabled.

## Confirmed decisions

- Staff-confirmed M-Pesa payments remain on
  `POST /api/invoices/{invoiceId}/payments`. STK Push is a separate flow.
- Use the Daraja production endpoints:
  - OAuth: `https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials`
  - STK Push: `https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest`
- The configured shortcode is a PayBill; use `CustomerPayBillOnline`.
- Amounts must be whole KES. Reject fractional amounts; do not round.
- Accept only amounts from KES 1 through KES 150,000.
- Use the matching, source-IP-allowlisted STK callback's `ResultCode` to update
  payment status. A successful callback must include an M-Pesa receipt.
- Staff may query a pending request with STK Query. A query-confirmed success
  remains pending until the callback supplies its receipt; a query-confirmed
  failure is terminal and may be retried by staff.
- Staff may retry only after a callback reports failure. Do not retry a pending
  or uncertain prompt.
- Do not offer a local revoke action for pending prompts; a request may still
  complete at Daraja after the application stops waiting for it.
- Reuse `customer_meter_payments`; a pending payment has `status = PENDING` and
  `paid_at = NULL`. Do not add a separate STK request table.
- The staff member may edit the customer's saved phone number and requested
  amount. The invoice balance is the initial amount.
- If an invoice is cancelled while its STK request is pending and Daraja later
  confirms payment, complete the payment, credit the full amount to the original
  meter assignment, and preserve the invoice's `CANCELLED` status.

## Configuration

Read `CONSUMER_KEY`, `CONSUMER_SECRET`, `PASSKEY`, `SHORT_CODE`, and
`CALLBACK_URL` from the server environment. Set
`DARAJA_CALLBACK_ALLOWED_IPS` to the comma-separated Safaricom callback source
IP addresses. Keep local values in `.env.local` and configure the same
production values in Vercel's Production environment. Do not place credentials
in `.env.example`, source code, logs, or responses.

The configured callback URL uses the canonical `/payments/callback` path without
a trailing slash. Next.js redirects trailing-slash POST requests to this route,
so `CALLBACK_URL` must use the canonical path directly. The public callback
handler must not require a staff session or browser CSRF headers.
`CALLBACK_URL` must be an HTTPS URL reachable by Safaricom. It is separate from
`APP_ORIGIN`, which remains the application's origin for staff API CSRF checks.
The callback handler checks the source IP from Vercel's overwritten
`x-forwarded-for` header against `DARAJA_CALLBACK_ALLOWED_IPS`; requests without
a valid configured allowlist or matching source IP are rejected.

## `POST /api/invoices/{invoiceId}/stk-push`

Creates an STK Push request for one invoice. It does not mark the invoice paid;
payment completion is reported asynchronously by Daraja's callback.

### Authorization and request protections

- Require an active, verified staff session with the existing
  `payments.record` permission.
- Require `Content-Type: application/json`, `X-CSRF-Protection: 1`, and an
  `Origin` matching `APP_ORIGIN`.
- Require a UUID `Idempotency-Key`. A retry with the same key and same
  normalized request must not send a second STK Push.
- Apply the existing 16 KiB JSON body limit, reject unknown fields, and return
  `Cache-Control: no-store`.
- Derive the service account and meter assignment from the invoice. Do not
  accept client-supplied account IDs, payment status, allocations, or credit
  destinations.

### Request

```json
{
  "amount": "1250",
  "phoneNumber": "254712345678"
}
```

- `amount` (required): positive whole-KES decimal string. Reject fractional
  values without rounding. Validate Daraja's supported amount range before
  sending.
- `phoneNumber` (required): Kenyan mobile number normalized to `254...` for
  Daraja. The UI starts with the customer's saved number and permits staff
  editing.
- `invoiceId` comes from the path; `Idempotency-Key` comes from the header.

### Request processing

1. Revalidate the session and `payments.record` permission inside the
   transaction. Lock the invoice and account, and confirm the account is active
   and the invoice has a positive outstanding balance.
2. Before calling Daraja, persist one `PENDING` M-Pesa payment with the amount,
   phone, invoice account, `requested_billing_id`, and idempotency key. Leave
   `paid_at` null. Do not create allocations or credit while payment is
   pending.
3. Request an OAuth token using the production OAuth endpoint and server-side
   consumer credentials. Build the STK password from the PayBill shortcode,
   passkey, and Africa/Nairobi timestamp. Never expose the token or password.
4. Send `CustomerPayBillOnline` to the production STK Push endpoint. Use the
   configured `CALLBACK_URL`, and the normalized phone for both `PartyA` and
   `PhoneNumber`. For generated invoice numbers, remove the fixed `OLO-` prefix
   and hyphens to form the short alphanumeric `AccountReference`; reject an
   invoice if that reference exceeds the provider's 12-character limit. Never
   silently truncate the invoice number or include customer data. Persist the
   returned `MerchantRequestID` and `CheckoutRequestID`.
5. Return HTTP `202` only when Daraja accepts the prompt. The response reports
   the local payment ID, `PENDING` status, amount, phone, and invoice's current
   balance. It must not claim the payment succeeded or return a payment
   receipt.
6. A definitive Daraja rejection marks the attempt `FAILED`. If the request
   times out after it may have reached Daraja, retain `PENDING`; do not
   automatically send another prompt. Reuse of that idempotency key returns
   the current attempt rather than creating a new one.

If the payment amount exceeds the invoice balance, successful confirmation
allocates only up to the outstanding balance and records the excess as credit
for that invoice's meter assignment, matching the existing manual-payment
rules.

### Manual status check: `POST /api/invoices/{invoiceId}/stk-push/{paymentId}/check`

- Requires an active staff session with `payments.record`, a matching invoice
  and payment, and the same origin/CSRF protections as other staff mutations.
- Queries only a pending attempt with stored Daraja request IDs. It does not
  send another STK prompt or require a transaction-status initiator.
- A confirmed failure changes the payment to `FAILED` and makes staff retry
  available. A confirmed completion is displayed to staff but leaves the local
  payment `PENDING` until the callback with its receipt is processed.
- Ambiguous results and provider timeouts leave the payment `PENDING`.
- The UI shows a loading state during the request and a safe result or error
  after Daraja responds. The recheck action is attached to the pending M-Pesa
  payment in payment history; the invoice register does not offer a provider
  status recheck. There is no scheduled query or automatic retry.

### Callback: `POST /payments/callback`

- Accept only a bounded JSON callback from an allowlisted source IP, with a
  valid STK callback shape and matching `CheckoutRequestID` and
  `MerchantRequestID` for a stored pending payment.
- A `ResultCode` of `0` with an `MpesaReceiptNumber` atomically sets
  `COMPLETED`, sets `paid_at`, saves the receipt as the unique external
  reference, allocates to the original invoice, creates any meter-assignment
  credit, updates invoice status, and writes the audit event. Do not allocate
  twice on duplicate callbacks.
- If a success callback has no receipt number, keep the payment `PENDING` and
  return a retryable response; do not settle it without a receipt.
- If the original invoice is cancelled before confirmation, do not allocate to
  it or change its status; credit the full confirmed amount to its meter
  assignment.
- A nonzero callback `ResultCode` sets `FAILED` and records an audit event.
- Ignore or safely acknowledge duplicate callbacks after the payment is
  terminal. Never log the full callback body, credentials, or access token.

### Idempotency and responses

- Same key and same normalized invoice, amount, and phone: return the existing
  attempt's current status without contacting Daraja again.
- Same key with different values: return `409 IDEMPOTENCY_KEY_REUSED`.
- A different key while the invoice has an unresolved pending STK attempt:
  return `409 PAYMENT_REQUEST_PENDING`; do not send another prompt.
- New accepted request: HTTP `202` with `{ success: true, data: { payment,
  invoice } }`. The payment status is `PENDING`.
- An unsupported invoice reference returns `409 INVOICE_REFERENCE_UNSUPPORTED`.
- A definitive provider rejection returns `502 PAYMENT_PROVIDER_REJECTED` and
  marks the attempt `FAILED`. An ambiguous provider result returns
  `503 PAYMENT_PROVIDER_UNAVAILABLE` while retaining `PENDING`.
- Validation, unauthenticated, forbidden, not-found, inactive/non-payable,
  duplicate-pending, and provider errors use the existing common error
  envelope. Do not return provider credentials or raw provider payloads.

## Current implementation status

`POST /api/invoices/[invoiceId]/stk-push` validates the staff request, rechecks
`payments.record` permission in the transaction, persists an audited pending
payment before contacting Daraja, and applies the idempotency and pending-prompt
rules above. Production OAuth and STK requests are server-side only. The response
contains the payment ID, pending status, amount, normalized phone, and current
invoice balance; it does not return a receipt. OAuth and STK requests use the
production Daraja API and remain server-side.

`POST /payments/callback` accepts bounded JSON without staff authentication or
browser CSRF headers. It checks the source IP allowlist and both stored request
IDs, then uses the callback result directly. Success and failure processing is
transactional and idempotent. A confirmed payment for an invoice cancelled
while the prompt was pending is completed as full meter-assignment credit; the
invoice remains cancelled. Staff can manually query a pending attempt, but a
successful query does not settle it; settlement still requires the callback
receipt. Scheduled reconciliation is disabled.

## Out of scope

- Daraja Transaction Status API / receipt verification, pending separate
  credentials and approval.
- Reversals, payment transfers, or a customer-facing payment portal.
