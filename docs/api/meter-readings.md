# Meter Readings API Contract

**Status:** Reading list (`GET`), monthly reading submission with automatic invoicing (`POST`), and administrator/superadministrator corrections (`PATCH`) are implemented.

## Authorization

- `GET /api/meter-readings`: requires an active, verified staff session with `readings.submit` or `meters.read`.
- `POST /api/meter-readings`: requires an active, verified staff session with `readings.submit`, plus valid same-origin / `X-CSRF-Protection: 1` headers. Admins, superadmins, billing officers, and meter readers receive this permission.
- `PATCH /api/meter-readings/{readingId}/correction`: requires an active, verified staff session with `readings.correct`, plus valid same-origin / `X-CSRF-Protection: 1` headers. Only admins and superadmins receive this permission. Accepted readings cannot be deleted.

## `GET /api/meter-readings`

Lists recent meter readings with their generated invoice details and signed account adjustments. Active assignments are included only when they have no reading in the current Africa/Nairobi calendar month.

### Query parameters

- `q` (optional, max 100 chars): case-insensitive substring filter matching meter serial number, customer name, account number, or invoice number.
- `assignmentId` (optional UUID): filter readings to a specific meter assignment.
- `unusualOnly` (optional `1` or `true`): filter to readings flagged for unusual (`0.000`) consumption.
- `limit` (optional integer, 1–100, default 50): maximum number of readings returned.

### `200 OK` Response

```json
{
  "success": true,
  "data": {
    "readings": [
      {
        "id": "uuid",
        "meterAssignmentId": "uuid",
        "meterId": "uuid",
        "meterSerialNumber": "DEV-METER-001",
        "accountId": "uuid",
        "accountNumber": "OLO-000054",
        "customerId": "uuid",
        "customerName": "Jane Customer",
        "serviceVariantName": "Domestic Metered Water",
        "locationDescription": "Main gate",
        "readingAt": "2026-11-28T09:30:00.000Z",
        "previousReading": "0.000",
        "currentReading": "12.500",
        "consumption": "12.500",
        "unusualConsumptionFlag": false,
        "notes": null,
        "submittedByName": "System Administrator",
        "createdAt": "2026-11-28T09:30:05.000Z",
        "invoice": {
          "id": "uuid",
          "invoiceNumber": "OLO-INV-000001",
          "tariffRate": "50.00",
          "totalAmount": "625.00",
          "dueDate": "2026-12-12",
          "status": "UNPAID"
        },
        "balanceAdjustment": "0.00"
      }
    ],
    "activeAssignments": [
      {
        "assignmentId": "uuid",
        "meterId": "uuid",
        "meterSerialNumber": "DEV-METER-001",
        "accountId": "uuid",
        "accountNumber": "OLO-000054",
        "customerId": "uuid",
        "customerName": "Jane Customer",
        "serviceVariantName": "Domestic Metered Water",
        "locationDescription": "Main gate",
        "baselineReading": "12.500",
        "latestReadingAt": "2026-10-28T09:30:00.000Z",
        "assignedAt": "2026-10-01T08:00:00.000Z"
      }
    ]
  }
}
```

## `POST /api/meter-readings`

Atomically validates and stores an accepted meter reading using the server timestamp, selects the active tariff effective at that time, generates the `OLO-INV-*` invoice using `invoice_due_days`, and writes an audit log entry. A meter assignment may have at most one accepted reading per Africa/Nairobi calendar month. The client cannot choose or backdate the reading timestamp.

### Request body

```json
{
  "meterAssignmentId": "uuid",
  "currentReading": "12.500",
  "idempotencyKey": "client-generated-unique-key",
  "notes": null
}
```

- `currentReading` must be a non-negative decimal string with up to 9 integer digits and up to 3 decimal places.
- `idempotencyKey` is required (1–100 chars) to prevent duplicate submissions on retries.
- The server records `readingAt`; timestamps and legacy backdate-approval fields are rejected if included in the request.
- A second submission for the same meter assignment in one Nairobi calendar month is rejected. An administrator or superadministrator may correct the existing reading instead.

### `201 Created` Response

```json
{
  "success": true,
  "data": {
    "reading": {
      "id": "uuid",
      "previousReading": "0.000",
      "currentReading": "12.500",
      "consumption": "12.500",
      "unusualConsumptionFlag": false,
      "invoice": {
        "id": "uuid",
        "invoiceNumber": "OLO-INV-000001",
        "tariffRate": "50.00",
        "totalAmount": "625.00",
        "dueDate": "2026-12-12"
      }
    }
  }
}
```

## `PATCH /api/meter-readings/{readingId}/correction`

Corrects an existing accepted reading. The corrected value must remain between the preceding and following readings for that meter assignment. The operation recalculates net amounts for the corrected reading's invoice and the following reading's invoice, if present. Original invoice snapshots and amounts are preserved; signed account-credit ledger entries carry the net difference.

### Request body

```json
{
  "currentReading": "12.250",
  "reason": "Verified against a clear meter photograph",
  "idempotencyKey": "client-generated-unique-key"
}
```

The customer receives a persistent portal notice. An email is queued only when the customer email is verified; queued email delivery remains controlled by the existing outbox configuration. A positive `balanceAdjustment` means more is owed; a negative value means credit.

## Errors

- `400 VALIDATION_ERROR`: invalid JSON, unsupported content type or fields, malformed UUID/reading, missing correction reason, or oversized body (> 16 KiB).
- `401 UNAUTHENTICATED`: missing, expired, or invalid staff session.
- `403 CSRF_FAILED`: invalid origin or missing `X-CSRF-Protection: 1`.
- `403 FORBIDDEN`: staff account lacks the required reading-submission or correction permission.
- `404 NOT_FOUND`: referenced meter assignment or accepted reading does not exist.
- `409 METER_READING_CONFLICT`: inactive assignment/meter/account, a reading already exists for the assignment in the current month, a duplicate correction request, or a corrected/current reading that violates the reading sequence.
- `409 TARIFF_NOT_FOUND`: no `ACTIVE` tariff covers this service variant at the server-recorded reading time.
- `409 BILLING_CONFIGURATION_ERROR`: `invoice_due_days` setting is missing or invalid.
- `500 INTERNAL_ERROR`: unexpected server failure.
