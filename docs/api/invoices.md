# Invoice register export

## `GET /api/invoices/export`

Downloads the current invoice register results as one PDF attachment. This is a
read-only export and does not create, update, or delete invoices or payments.

### Authorization

- Requires an active staff session with the existing Admin/Superadmin
  management access.
- Unauthenticated requests receive `401 UNAUTHENTICATED`.
- Other users receive `403 FORBIDDEN`.

### Query parameters

- `q` (optional): one search string, up to 100 characters. Searches invoice
  number, customer name or number, service-account number, and meter serial
  number. The PDF contains the same matching rows as the invoice page, capped at
  100 results.
- `status` (optional): one of `UNPAID`, `PARTIALLY_PAID`, `PAID`, `OVERDUE`, or
  `CANCELLED`. The same status filter is applied to the PDF as the invoice page.
- `sort` (optional): one of `invoice`, `customer`, `total`, `outstanding`, `due`,
  or `status`.
- `direction` (optional): `asc` or `desc`; a direction requires a `sort` value.
- Multiple values for any query parameter, an unsupported status/sort/direction,
  a direction without a sort, or a search value longer than 100 characters
  receive `400 VALIDATION_ERROR`.

The search is limited to the 100 most recent matching invoices; when a status
filter is also selected, it applies within those results. Without `q`, the
export contains up to 100 most recent invoices.
When sorting is selected, it changes the order within those same 100 recent
results.

### Response

- `200`: `application/pdf`, returned with an attachment filename and
  `Cache-Control: private, no-store`.
- `400`, `401`, `403`, or `500`: the standard JSON error response.

Amounts, correction adjustments, allocations, outstanding balances, and
statuses use the same calculations as the on-screen register.
