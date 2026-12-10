# Daraja STK Push API contract

**Status:** Approved. The STK initiation and public callback Route Handlers,
STK Query verification, confirmed settlement, and pending-attempt status checks
are implemented.

## Confirmed decisions

- Staff-confirmed M-Pesa payments remain on
  `POST /api/invoices/{invoiceId}/payments`. STK Push is a separate flow.
- Use Daraja sandbox only:
  - OAuth: `https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials`
  - STK Push: `https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest`
  - STK Query: `https://sandbox.safaricom.co.ke/mpesa/stkpushquery/v1/query`
- The configured shortcode is a PayBill; use `CustomerPayBillOnline`.
- Amounts must be whole KES. Reject fractional amounts; do not round.
- Accept only amounts from KES 1 through KES 150,000.
- Use Daraja STK Query to verify callback results before changing a payment to a
  terminal status.
- Retry a pending prompt only after Daraja confirms that the attempt failed.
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
`CALLBACK_URL` from the server environment. Keep real values in `.env.local`;
do not place them in `.env.example`, source code, logs, or responses.

The configured callback URL uses the canonical `/payments/callback` path without
a trailing slash. Next.js redirects trailing-slash POST requests to this route,
so `CALLBACK_URL` must use the canonical path directly. The public callback
handler must not require a staff session or browser CSRF headers.
`CALLBACK_URL` must be an HTTPS URL reachable by Safaricom. It is separate from
`APP_ORIGIN`, which remains the application's origin for staff API CSRF checks.

## `POST /api/invoices/{invoiceId}/stk-push`

Creates an STK Push request for one invoice. It does not mark the invoice paid;
payment completion is reported asynchronously by Daraja and verified by STK
Query.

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
3. Request an OAuth token using the sandbox OAuth endpoint and server-side
   consumer credentials. Build the STK password from the PayBill shortcode,
   passkey, and Africa/Nairobi timestamp. Never expose the token or password.
4. Send `CustomerPayBillOnline` to the sandbox STK Push endpoint. Use the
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

### Status check: `POST /api/invoices/{invoiceId}/stk-push/{paymentId}/check`

- Requires an active staff session with `payments.record`, a matching invoice
  and payment, and the same origin/CSRF protections as other staff mutations.
- Checks only an existing pending attempt with stored Daraja request IDs. It
  does not send another STK prompt.
- A matching provider-confirmed failure changes the payment to `FAILED` and
  writes an audit event. Only then may staff retry from the invoice register.
- A provider result of completed does not settle the payment: it remains
  pending until the verified callback supplies the receipt.
- An ambiguous provider result, provider outage, or missing Daraja reference
  leaves the payment pending. Do not retry in these cases.
- The response uses `{ success: true, data: { payment, providerStatus } }`.
  `providerStatus` is `FAILED`, `COMPLETED`, or `null` when no final result was
  confirmed. A confirmed `FAILED` response also includes a safe
  `failureMessage`, classified from the numeric Daraja result code; raw provider
  descriptions are not returned.

The invoice register refreshes its server-rendered status while a listed STK
attempt is pending. This refresh reads local payment state only; it does not
query Daraja or create another prompt. Confirmed result code `1032` is shown as
customer cancellation, code `1` as insufficient funds, and other confirmed
failures as a generic prompt failure. Retry is offered only after the backend
has confirmed failure.

### Callback: `POST /payments/callback`

- Accept only a bounded JSON callback with a valid STK callback shape and
  matching `CheckoutRequestID` and `MerchantRequestID` for a stored pending
  payment.
- Do not trust `ResultCode` alone. Query Daraja using the stored
  `CheckoutRequestID`; only a provider-confirmed final result may change the
  local status.
- On confirmed success, atomically set `COMPLETED`, set `paid_at`, save
  `MpesaReceiptNumber` as the unique external reference, allocate to the
  original invoice, create any meter-assignment credit, update invoice status,
  and write the audit event. Do not allocate twice on duplicate callbacks.
- If the original invoice is cancelled before confirmation, do not allocate to
  it or change its status; credit the full confirmed amount to its meter
  assignment.
- On confirmed failure, set `FAILED`. For a query timeout or other transient
  provider error, leave the payment `PENDING` and return a retryable response.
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
rules above. Sandbox OAuth and STK requests are server-side only. The response
contains the payment ID, pending status, amount, normalized phone, and current
invoice balance; it does not return a receipt.

`POST /payments/callback` accepts bounded JSON without staff authentication or
browser CSRF headers. It matches both stored request IDs, queries Daraja using
the stored checkout ID, and changes local status only for a matching confirmed
final result. Confirmed success is settled atomically, including allocation,
meter-assignment credit, invoice status, and audit history. Duplicate callbacks
do not allocate twice. A confirmed payment for an invoice cancelled while the
prompt was pending is completed as full meter-assignment credit; the invoice
remains cancelled.

`POST /api/invoices/{invoiceId}/stk-push/{paymentId}/check` checks the stored
pending attempt with Daraja. Only a confirmed failure makes it retryable; a
confirmed completion still waits for the callback receipt, and ambiguous
results remain pending. Confirmed failures are stored as status-check records
with a sanitized user-facing description. The invoice register shows a
status-check icon for queryable pending attempts and a retry icon only after a
confirmed failure. There is deliberately no revoke icon.

The integration tests use an injected fake provider, and browser status checks
were mocked; no request was sent to Daraja. The configured integration uses
Daraja sandbox endpoints, so a normal live customer phone is not expected to
receive a sandbox prompt. The `CALLBACK_URL` environment value must use the
canonical `/payments/callback` path without a trailing slash. Do not send a
sandbox prompt until the user explicitly approves the test.

## Out of scope

- Production Daraja URLs or credentials.
- Automatic retries of an ambiguous STK request.
- Reversals, payment transfers, or a customer-facing payment portal.
- Production Daraja requests. Sandbox requests must wait until the local
  implementation and callback are verified.
