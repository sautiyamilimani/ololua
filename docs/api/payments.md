# Manual payment recording API contract

**Status:** Contract, invoice-targeted meter-assignment payment writer, and
`POST /api/invoices/{invoiceId}/payments` Route Handler are implemented.
Migrations `0033`-`0035` were reviewed and applied to the loopback development
database with user approval; the development seed completed. The Route Handler
passed loopback HTTP smoke tests for request protections, validation,
unauthenticated access, successful payment recording, and idempotent replay.
Focused unit/database integration tests, TypeScript, and lint pass. No
production database was accessed.

## Confirmed decisions

- Admin, Superadmin, and Director may record manual payments. The confirmed
  Director role key is `director`.
- A payment submitted from an invoice targets that invoice only. The server
  allocates up to its outstanding balance; any excess becomes credit for the
  meter assignment that produced the invoice.
- That credit is not applied to another invoice by this request. It is
  automatically applied to the same meter's next invoice when that invoice is
  recorded.
- A durable `Idempotency-Key` is required for every request so retries do not
  create duplicate payments.
- `mpesa` means a manually recorded M-Pesa payment. STK Push is not part of
  this endpoint.

## `POST /api/invoices/{invoiceId}/payments`

Records one completed payment against one invoice. It does not accept a
service-account ID, meter-assignment ID, invoice allocation list, balance, or
client-calculated amount due. The server derives the service account and meter
assignment from the invoice and its reading.

### Authorization and request protections

- Require an active, verified staff session with the `admin`, `superadmin`, or
  `director` role.
- Require `Content-Type: application/json`, the standard
  `X-CSRF-Protection: 1` header, and an `Origin` matching `APP_ORIGIN`.
- Cap the request body at 16 KiB and reject unknown JSON properties.
- Return `Cache-Control: no-store`.
- Renew the authenticated session according to the existing session policy.

### Idempotency

Require an `Idempotency-Key` header containing a UUID generated once for the
logical payment submission. The client must reuse that key for network retries
of the same submission and generate a new key for a new payment.

- A repeated key with the same normalized request returns the existing
  payment result without creating another payment, allocation, credit, or
  audit event. The replay response preserves the payment's stored status and
  timestamp and reports the current invoice state.
- Reusing a key with a different invoice or request body returns
  `409 IDEMPOTENCY_KEY_REUSED`.
- Concurrent submissions with the same key create at most one payment.
- Historical payments may have no key; every new payment must persist one
  under a database uniqueness constraint. The schema/migration change is a
  Stage 1 prerequisite.

### Request

Path parameter:

- `invoiceId`: invoice UUID.

JSON body:

```json
{
  "amount": "625.50",
  "paymentMethod": "mpesa",
  "externalReference": "MPESA123",
  "payerPhone": "0712345678",
  "notes": "Counter payment"
}
```

Fields:

- `amount` (required): positive decimal string with at most two fractional
  digits and within `NUMERIC(12,2)` range.
- `paymentMethod` (required): `cash`, `mpesa`, `bank`, or `other`.
- `externalReference` (optional, nullable): trimmed string up to 100
  characters. It remains unique when supplied; it is not the idempotency key.
  The invoice's staff-recorded M-Pesa payment form exposes this field for the
  transaction reference; it remains optional to match the database model.
- `payerPhone` (optional, nullable): string up to 20 characters.
- `notes` (optional, nullable): string; the overall body-size limit applies.

The client must not submit or choose a different credit destination. The
invoice's meter assignment determines where any excess credit belongs.

### Transaction behavior

The complete operation must be atomic:

1. Revalidate the session and payment-recording role inside the transaction.
2. Lock the target invoice, its service account, and the relevant payment and
   credit records in deterministic order.
3. Require the account to be active and the invoice to have a positive
   outstanding balance. Recompute the balance from payment allocations and
   allocation reversals; do not trust a client or a cached status.
4. Create a `COMPLETED` payment and exactly one allocation to the selected
   invoice for `min(payment amount, invoice outstanding)`.
5. If the payment exceeds that invoice's outstanding balance, create a
   positive `PAYMENT_CREDIT` entry for the remainder, scoped to the invoice's
   meter assignment and linked to the payment and service account.
6. Recalculate the invoice status and outstanding amount, and write the audit
   record in the same transaction.
7. Commit the payment, allocation, optional credit, invoice status, and audit
   record together. On any failure, write none of them.

Payment reversal/correction, payment transfers, STK Push, and applying
existing credit to an already-recorded invoice are outside this endpoint.

### Responses

New payment: HTTP `201` with the common success envelope:

```json
{
  "success": true,
  "data": {
    "payment": {
      "id": "uuid",
      "receiptNumber": "OLO-RCP-000001",
      "amount": "625.50",
      "paymentMethod": "mpesa",
      "status": "COMPLETED",
      "paidAt": "2026-11-29T15:00:00.000Z"
    },
    "invoice": {
      "id": "uuid",
      "allocatedAmount": "500.00",
      "outstandingAmount": "0.00",
      "status": "PAID"
    },
    "meterCreditCreated": "125.50"
  }
}
```

An idempotent replay returns HTTP `200` with the existing payment ID and
receipt number and current invoice state. It must not create another payment,
allocation, credit, or audit event.

Errors use the common error envelope:

- `400 VALIDATION_ERROR`: malformed JSON, invalid UUID/header/body, or
  unsupported fields.
- `401 UNAUTHENTICATED`: missing, expired, or invalid session.
- `403 CSRF_FAILED` or `403 FORBIDDEN`: CSRF check failed or caller lacks the
  required role.
- `404 INVOICE_NOT_FOUND`: invoice does not exist.
- `409 INVOICE_NOT_PAYABLE`: account is inactive, invoice is cancelled or has
  no outstanding balance, or a concurrent update prevents recording.
- `409 PAYMENT_REFERENCE_CONFLICT`: the external reference is already used.
- `409 IDEMPOTENCY_KEY_REUSED`: key was used for a different request.
- `500 INTERNAL_ERROR`: unexpected failure; do not expose database details.

Do not include secrets, raw session tokens, password hashes, encrypted
outbox payloads, or idempotency keys in responses or logs.

## Stage 1 implementation prerequisites (complete)

These prerequisites are complete for the loopback development database:

- Add a durable, unique payment idempotency-key column while preserving
  historical payments with a null key. **Schema/ERD change generated as
  migration `0035`, reviewed, and applied to loopback development. The writer
  populates this field for every new payment.**
- Add the `director` role and grant `payments.record` only to `admin`,
  `superadmin`, and `director`. **Added to the authentication reference-data
  seed and synchronized to the loopback development database.**
- Update payment, reversal, correction, and credit-transfer writers for the
  meter-assignment credit schema. **Writer updates and focused unit and
  database integration tests are complete against the loopback development
  database.**

The existing development seed creates demo customers, accounts, and meters;
do not use it as a production seed.
