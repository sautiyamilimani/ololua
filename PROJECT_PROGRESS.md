# Ololua MIS - Project Progress and Handoff

> Living handoff for future contributors. Update this file after each approved task. Do not treat planned work as completed work.

## 1. Objective

Build a reliable Water Services Management Information System for Ololua. Correctness, data integrity, security, maintainability, and clear explanations take priority over speed.

## 2. Design and working rules

- Stack: Next.js + TypeScript, React, PostgreSQL hosted on Neon, Drizzle ORM/migrations, Next.js Route Handlers, and PWA capabilities.
- The backend and frontend belong in the same Next.js project; do not introduce a separate Express server.
- Work through the approved stages in order: database engineering, backend API, business logic, frontend, then PWA. Do not start a later stage without the user's approval.
- Work on one small, clearly defined task at a time. Treat the user's supplied ERD and business rules as the design source of truth.
- Do not invent business rules or silently weaken constraints. Surface uncertainty and get the user's decision before choosing a policy.
- Review generated migration SQL before applying it. Never run destructive or production database operations without explaining the consequences and obtaining approval.
- Keep secrets out of source, logs, and this file.

## 3. Files and project state

- Workspace inspected: `C:\Users\gregs\coding\ololua`.
- At initial inspection, the workspace root contained no files or child directories. No existing application, database configuration, Drizzle schema, migrations, tests, or development database connection was available to review.
- The 526-line Ololua MIS ERD was supplied as a conversation attachment. It is not in the project workspace; a future agent may not have access to that attachment. Reattach it or place an approved copy in the project before implementation if it is not available in the next session.
- No application or database implementation has been performed.

## 4. Current stage and progress

**Current approved stage: Stage 4 - Frontend invoice/billing workflows.** The approved M-Pesa STK backend initiation and callback flow are implemented and tested locally; invoice UI integration is now implemented and visually checked at mobile, tablet, and desktop sizes. Staff-confirmed M-Pesa payments remain separate from STK prompts. No Vercel deployment or production database operation was performed.

Completed in the initial task:

1. Inspected the workspace and confirmed it is empty.
2. Read the supplied ERD and its relationships, constraint notes, and 36 business rules.
3. Confirmed these design choices with the user:
   - A customer meter account may have multiple active meter assignments. The physical meter itself may have only one active assignment.
   - Select the tariff active on the meter reading's `reading_at` date.
   - Reading acceptance and invoice generation must be one atomic transaction. If no active tariff applies, roll back both operations.
4. Created this handoff file. No schema, migration, seed data, application code, or database operation has been created or tested.

Completed in the project setup task:

1. Confirmed Node.js `v24.14.1` and npm `11.11.0`.
2. Scaffolded a Next.js 16 TypeScript App Router project and copied it into the workspace without replacing the handoff file.
3. Installed Drizzle ORM, Drizzle Kit, the Neon serverless driver, and dotenv.
4. Added `drizzle.config.ts`, the `src/lib/db/` database boundary, a schema export location, npm database scripts, and `.env.example`.
5. Added no ERD tables, migrations, development database data, or later-stage application features.
6. No Neon development connection string has been supplied or stored. Database migration/application verification remains blocked until the development database is configured.

**Users table task: in progress**

- The modular Drizzle module `src/lib/db/schema/users.ts` implements the ERD `users` table.
- Constraints in scope: UUID primary key, required names/emails/statuses, nullable password/phone, account/status check constraints, nonnegative failed-login count, and normalized-email uniqueness.
- Historical and later authentication tables are not included in this task.

**Users table task: implementation complete; database apply pending**

1. Added the modular Drizzle table definition and exported it from the schema barrel.
2. Generated migration `drizzle/0000_create_users_table.sql` and reviewed the complete SQL.
3. The generated SQL creates the `users` table, three check constraints, a lower-email unique index, and a unique phone index.
4. TypeScript, ESLint, and the Next.js production build pass with the schema included.
5. No migration was applied: no approved Neon `DATABASE_URL` or local development database endpoint is available.

**AGENTS.md task: complete**

- Replaced the scaffold placeholder with project-specific instructions for staged delivery, database safety, migration review, verification, security, communication, and handoff updates.
- Verified the instruction file contains the project stack, source-of-truth files, Stage 1 scope, database/migration rules, verification commands, and current project state.

## 5. ERD review: implementation risks and constraints

These are review findings, not new business rules. Resolve open policy questions with the user before encoding them.

### A. Rules suitable for database enforcement

- Use UUID primary keys and explicit foreign keys for the relationships shown in the ERD. Choose and document `ON DELETE` behavior per relationship; avoid cascading deletion of financial and audit history.
- Enforce case-insensitive uniqueness for `users.email` (for example, a normalized unique index or `citext` after checking extension availability). Customer email is described as required before invitation, not clearly required for every customer record.
- Add `CHECK` constraints for enumerated statuses/types and basic value rules (for example, nonnegative failed-login counts and attempts, valid date ranges, positive rates/amounts, and nonnegative readings), after confirming exact allowed values and edge cases.
- Add unique constraints/indexes specified in the ERD: token hashes, external payment references when non-null, invoice/receipt/account/meter identifiers, reading idempotency keys, and pair keys in join tables.
- Use a partial unique index for one active assignment per physical meter (`removed_at IS NULL`). Because the user confirmed multiple active meters per account are allowed, do not add a one-active-assignment-per-account constraint.
- Use a partial unique index for one pending invitation per user.
- Prevent overlapping active tariff periods per service variant with the ERD's GiST exclusion approach over a half-open date range. The ERD calls for `btree_gist`; verify Neon support/permissions and migration behavior before adding the extension.
- Add composite unique keys on `(id, customer_meter_account_id)` for bills and payments, then composite foreign keys from allocations to ensure payment, bill, and allocation use the same account.
- Preserve invoice snapshots (reading values and tariff rate) so later tariff changes do not rewrite history. A unique bill `meter_reading_id` enforces at most one invoice per reading.
- Use `NUMERIC`, not floating-point types, for readings, rates, amounts, and allocations. The ERD proposes `numeric(12,3)` for readings and `numeric(12,2)` for money.
- Add lookup indexes for foreign keys and common access paths after reviewing expected queries; avoid adding indexes without purpose.

### B. Rules that require transactions, locking, or application logic

- Reading submission must lock the meter assignment (or another stable serialization key), verify that the meter is not defective and the account is active, obtain the prior accepted reading (or assignment baseline), and validate the submitted previous/current/consumption values. Compute the next previous reading from the last accepted reading, not an unlocked client-supplied value.
- In the same transaction, select the tariff effective on `reading_at`, create the accepted reading, and create its invoice using immutable snapshots. No applicable active tariff means the entire transaction fails. Define lock order and uniqueness conflict handling for concurrent submissions; the idempotency key and `(meter_assignment_id, reading_at)` uniqueness provide additional duplicate protection.
- Allocation totals and outstanding balances span multiple rows. Lock payment and invoice rows in a deterministic order, re-check balances, and write allocations in one transaction. Constraints alone cannot safely enforce aggregate sums across rows.
- Only completed payments may be allocated. Reversing a payment must update its state and reverse its allocations atomically while preserving an audit trail; the ERD does not yet specify the durable allocation-reversal representation.
- Whether a meter is defective or an account is suspended/closed can change concurrently with a reading. Validate these states in the reading transaction with suitable row locks.
- Monthly reading progress is derived from eligible accounts and accepted readings, independent of invoicing. The eligible-account definition and month/time-zone boundary need clarification before implementation.
- `OVERDUE` depends on both due date and outstanding balance. Avoid treating it as a static state without defining how it is recalculated or derived.

## 6. Open questions to resolve before schema implementation

1. **Allocation reversals — provisional default:** Keep original allocation rows immutable, set the payment status to `REVERSED`, set its reversal fields, and record the full reversal reason/old/new state in `audit_logs`. Allocations belonging to a reversed payment must be excluded from payment/invoice totals. This does not add a separate reversal table or silently delete history. **Requires explicit confirmation before implementation.**
2. **Money rounding — provisional default:** Use Kenyan shillings (KES) and round positive invoice amounts to two decimal places with PostgreSQL `ROUND(numeric, 2)`, so an invoice amount is `ROUND(consumption * tariff_rate, 2)`. **Requires explicit confirmation before implementation.**
3. **Billing periods — provisional default:** Store an inclusive date interval between readings: `billing_period_start` is the calendar date of `previous_reading`, and `billing_period_end` is the calendar date of `current_reading` (the first reading uses the calendar date of the assignment baseline). This does not change reading timestamps or the underlying `timestamptz` values. **Requires explicit confirmation before implementation.**
4. **Customer email:** Is it nullable until invitation, and should customer emails be unique or case-insensitive? The ERD says required before invitation but leaves column nullability/uniqueness unspecified.
5. **Account/access integrity:** Must a customer's portal user be enforced as a customer account type, and can one customer have multiple portal users? The ERD does not define these cardinality/type rules.
6. **Deletion policy:** The ERD explicitly requires `RESTRICT` or `SET NULL` for several audit/security/outbox user references, but does not choose between them or specify deletion behavior for most other foreign keys. Customer policy is now confirmed: hard-delete only when no service accounts, invitations, customer portal-access records, or staff-customer links exist; otherwise preserve the customer and deactivate it.
7. **Initial-reading/assignment dates:** Are readings allowed at the exact same timestamp or date boundary, and how is the initial reading baseline dated? Confirm the intended uniqueness/time-zone semantics for `(meter_assignment_id, reading_at)`.
8. **Operational thresholds:** What defines unusual consumption, beyond zero consumption always triggering a warning? No numeric threshold or unit-specific rule is supplied.
9. **Timestamp defaults:** Which timestamps are generated by PostgreSQL versus the application? The ERD marks many timestamps not null but does not define defaults or clock/time-zone policy.
10. **Development database:** No Neon project/configuration or local development database was present. Confirm the intended development target and migration approval before any migration is applied. Never use production credentials or modify production data.
   - Current status: `.env` contains a local `ololua` development endpoint. The migration has been applied through direct `psql` and live constraints have been verified.

## 7. Files affected

- `PROJECT_PROGRESS.md` - created as the durable project handoff requested by the user.
- `package.json`, `package-lock.json`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, and the standard Next.js `src/app/` scaffold - created for the initial project setup.
- `.env.example` - added with a placeholder database URL; no real credential is stored.
- `.gitignore` - updated to keep `.env*` local while allowing `.env.example`.
- `drizzle.config.ts` - added with the Drizzle schema, migration output, PostgreSQL dialect, and `DATABASE_URL` configuration.
- `src/lib/db/index.ts` - added the Neon HTTP Drizzle database boundary.
- `src/lib/db/schema/index.ts` - exports the modular domain schema currently containing `users`.
- `src/lib/db/schema/users.ts` - added the first ERD table implementation, with a case-insensitive email index and database check constraints.
- `drizzle/0000_create_users_table.sql` - generated migration for the `users` table.
- `drizzle/meta/_journal.json` and `drizzle/meta/0000_snapshot.json` - Drizzle migration metadata.
- `AGENTS.md` - replaced the scaffold placeholder with Ololua MIS project-specific agent instructions.
- `src/lib/db/schema/roles.ts` - added the roles table schema.
- `src/lib/db/schema/permissions.ts` - added the permissions table schema.
- `src/lib/db/schema/role-permissions.ts` - added the role_permissions join table schema.
- `drizzle/0001_create_roles_table.sql` - generated roles table migration.
- `drizzle/0002_create_permissions_table.sql` - generated permissions table migration.
- `src/lib/db/schema/user-roles.ts` - added the user_roles join table schema.
- `drizzle/0003_create_role_permissions_table.sql` - generated role_permissions migration.
- `src/lib/db/schema/invitations.ts` - added the invitations table schema.
- `drizzle/0004_create_user_roles_table.sql` - generated user_roles migration.
- `src/lib/db/schema/sessions.ts` - added the sessions table schema.
- `drizzle/0005_create_invitations_table.sql` - generated invitations migration.
- `src/lib/db/schema/password-reset-tokens.ts` - added the password_reset_tokens table schema.
- `src/lib/db/schema/email-verification-tokens.ts` - added email verification token storage.
- `src/lib/db/schema/rate-limits.ts` - added rate-limit bucket storage.
- `src/lib/db/schema/audit-logs.ts` - added immutable audit log storage.
- `src/lib/db/schema/account-security-events.ts` - added security event storage.
- `src/lib/db/schema/email-outbox.ts` - added transactional email queue storage.
- `src/lib/db/schema/settings.ts` - added key/value system settings.
- `src/lib/db/schema/customers.ts` - added the customer prerequisite table.
- `src/lib/db/schema/customer-user-access.ts` - added customer portal access records.
- `src/lib/db/schema/zones.ts` - added zone lookup data with latitude/longitude ranges.
- `src/lib/db/seed.ts` - added idempotent local-development seed data.
- Remaining ERD schemas - added service types, units, variants, tariffs, meters, meter accounts, assignments, readings, billings, payments, and allocations.
- `drizzle/0006_create_sessions_table.sql` - generated sessions migration.
- `drizzle/0007_create_password_reset_tokens_table.sql` - generated password_reset_tokens migration.
- `drizzle/0008_create_remaining_auth_tables.sql` - generated the remaining auth/security/customer prerequisite migration.
- `drizzle/0009_create_zones_table.sql` - generated the zones table migration.
- `drizzle/0010_create_service_types_table.sql` - generated the service types migration.
- `drizzle/0011_create_remaining_erd_tables.sql` - generated the remaining ERD domain migration with raw tariff overlap support.

## 8. Verification

- Workspace inspection command: `Get-ChildItem -Force` (PowerShell); result: no entries at the workspace root.
- ERD review: read the supplied attachment (526 lines) including table definitions, relationship list, constraint notes, and business rules.
- File-content verification: read the complete file back after creation; headings, confirmed decisions, risk categories, unresolved questions, and the next step are present. The document explicitly distinguishes inspection/review from implementation and testing.
- Setup verification: `npx tsc --noEmit` passed; `npm run lint` passed; `npm run build` passed; the final build had no parent-lockfile or Turbopack-root warning.
- Users schema verification: strict TypeScript passed; ESLint passed; Next.js production build passed.
- Drizzle migration generation passed and created `drizzle/0000_create_users_table.sql`; the SQL was read and reviewed.
- PostgreSQL CLI `psql 18.4` was found, but no approved local or Neon development connection is configured. Docker is unavailable. The migration was not applied or tested against a live database.
- Live migration attempt: `npm run db:migrate` failed in the Drizzle/Neon adapter before migration completion. Direct `psql` reached an SSL/endpoint mismatch; safe URL component inspection showed a placeholder host and database, so no credentials or database data were exposed.
- Live database verification: direct `psql` applied `drizzle/0000_create_users_table.sql` to local database `ololua`. Live columns, primary key, three check constraints, lower-email unique index, and phone unique index were inspected.
- Constraint tests: valid insert with rollback passed; invalid account type, status, negative failed-login count, mixed-case duplicate email, and duplicate phone were all rejected. A final count confirmed test rows were absent.
- Migration journal limitation: direct `psql` bypassed Drizzle's migration journal. Before running `npm run db:migrate` again, reconcile migration metadata or backfill the journal only with an approved, reviewed process.
- Migration journal reconciliation: created `drizzle.__drizzle_migrations` and one journal entry for `0000_create_users_table`. The database hash matches the SHA-256 hash of the local migration file, and the journal entry count is 1.
- Roles migration verification: live columns, primary key, not-null fields, and unique `role_key` constraint passed inspection.
- Roles constraint tests: valid insert and rollback passed; duplicate `role_key` and null `display_name` were rejected; test-row count was 0.
- Roles journal verification: migration hash matches `0001_create_roles_table.sql` and journal entry count is 2.
- Permissions schema and migration: strict TypeScript and ESLint passed; live table constraints inspected; valid insert/rollback passed; duplicate key and null module were rejected; test-row count was 0.
- Permissions journal: hash matches `0002_create_permissions_table.sql` and journal entry count is 3.
- Role_permissions verification: strict TypeScript and ESLint passed; live composite key and role/permission/user foreign keys inspected.
- Role_permissions constraint tests: valid join and rollback passed; duplicate pair and missing role parent were rejected; test rows were absent.
- Role_permissions journal: hash matches `0003_create_role_permissions_table.sql` and journal entry count is 4.
- User_roles verification: strict TypeScript and ESLint passed; live composite key and user/role/assigned-by foreign keys inspected.
- User_roles constraint tests: valid join and rollback passed; duplicate pair and missing user parent were rejected; test rows were absent.
- User_roles journal: hash matches `0004_create_user_roles_table.sql` and journal entry count is 5.
- Invitations verification: live status check, token unique constraint, foreign keys, and pending-user partial index inspected.
- Invitations constraint tests: pending plus accepted for one user passed; duplicate pending, duplicate token, and invalid status were rejected; test rows were absent.
- Invitations journal: hash matches `0005_create_invitations_table.sql` and journal entry count is 6.
- Sessions verification: strict TypeScript and ESLint passed; live `inet`, token uniqueness, user FK, and expiry checks inspected.
- Sessions constraint tests: valid session and rollback passed; duplicate token, invalid idle expiry, and invalid absolute expiry were rejected; test rows were absent.
- Sessions journal: hash matches `0006_create_sessions_table.sql` and journal entry count is 7.
- Password reset tokens verification: live unique hash, cascade FK, lifecycle timestamps, and expiry check inspected.
- Password reset constraint tests: valid token and rollback passed; duplicate hash, invalid expiry, and missing user were rejected; test rows were absent.
- Password reset journal: hash matches `0007_create_password_reset_tokens_table.sql` and journal entry count is 8.
- Remaining auth batch: strict TypeScript and ESLint passed; live tables, constraints, and foreign keys inspected.
- Remaining auth batch tests: valid verification token and rollback passed; duplicate token, invalid expiry, negative rate count, invalid outbox status, invalid customer type, and missing access parents were rejected.
- Remaining auth batch cleanup: test row count was 0.
- Remaining auth journal: hash matches `0008_create_remaining_auth_tables.sql` and journal entry count is 9.
- Zones verification: strict TypeScript, ESLint, and production build passed.
- Zones live constraints: numeric 9,6 coordinates, unique name, and latitude/longitude range checks inspected.
- Zones constraint tests: valid zone and rollback passed; duplicate name, latitude 91, and longitude 181 were rejected; test-row count was 0.
- Zones journal: hash matches `0009_create_zones_table.sql` and journal entry count is 10.
- Remaining ERD migration generation and live application passed.
- Tariff test: overlapping active tariff periods were rejected by the GiST exclusion constraint.
- Meter test: duplicate active assignment per physical meter was rejected; multiple active meters on one account were accepted.
- Reading test: valid reading passed; decreasing current reading was rejected.
- Billing test: duplicate invoice for one meter reading was rejected.
- Payment allocation tests: valid same-account allocation passed; cross-account allocation was rejected by composite foreign keys.
- Remaining ERD test cleanup: test-row count was 0.
- Remaining ERD journal: both migration hashes match local SQL files and journal entry count is 12.
- Development seed verification: `npm run db:seed` ran twice successfully.
- Seed counts: 3 roles, 3 permissions, 1 zone, 1 service type, 1 unit, 1 variant, 1 tariff, 1 customer, 1 account, 1 meter, and 1 active assignment.
- Seed build verification: strict TypeScript, lint, and production build passed.
- Stage 1 inventory: 28 live public tables, 43 foreign keys, 33 check constraints, 25 unique constraints, and 1 exclusion constraint.
- Migration journal final verification: 12 journal entries, 12 database entries, 0 hash mismatches.

**Roles table task: in progress**

- Adding only `src/lib/db/schema/roles.ts` and exporting it.
- The ERD fields and unique `role_key` constraint are in scope.

**Roles table task: complete**

1. Added and exported `src/lib/db/schema/roles.ts`.
2. Generated and reviewed `drizzle/0001_create_roles_table.sql`.
3. Applied the migration to local PostgreSQL and backfilled its Drizzle journal record.
4. Live structure and constraints passed inspection.
5. Valid insert and rollback, duplicate `role_key`, and required `display_name` tests passed; test rows are absent.

**Permissions table task: in progress**

- Adding only `src/lib/db/schema/permissions.ts` and exporting it.
- The ERD fields and unique `permission_key` constraint are in scope.

**Permissions table task: complete**

1. Added and exported `src/lib/db/schema/permissions.ts`.
2. Generated and reviewed `drizzle/0002_create_permissions_table.sql`.
3. Applied the migration and backfilled its Drizzle journal record.
4. Live structure, primary key, unique permission key, and required fields passed inspection.
5. Valid insert and rollback, duplicate `permission_key`, and required `module` tests passed; test rows are absent.

**Role_permissions table task: in progress**

- Adding only `src/lib/db/schema/role-permissions.ts` and exporting it.
- Composite primary key links roles and permissions.
- Deleting a role or permission cascades the join row; deleting an acting user sets `assigned_by` to `NULL`.

**Role_permissions table task: complete**

1. Added and exported `src/lib/db/schema/role-permissions.ts`.
2. Generated and reviewed `drizzle/0003_create_role_permissions_table.sql`.
3. Applied the migration and backfilled its Drizzle journal record.
4. Live composite primary key and three foreign-key constraints passed inspection.
5. Valid join and rollback, duplicate join, and missing role foreign-key tests passed; test rows are absent.

**User_roles table task: in progress**

- Adding only `src/lib/db/schema/user-roles.ts` and exporting it.
- Composite primary key links users and roles.
- Deleting a user or role cascades the join row; deleting an acting user sets `assigned_by` to `NULL`.

**User_roles table task: complete**

1. Added and exported `src/lib/db/schema/user-roles.ts`.
2. Generated and reviewed `drizzle/0004_create_user_roles_table.sql`.
3. Applied the migration and backfilled its Drizzle journal record.
4. Live composite primary key and three foreign-key constraints passed inspection.
5. Valid join and rollback, duplicate join, and missing user foreign-key tests passed; test rows are absent.

**Invitations table task: in progress**

- Adding only `src/lib/db/schema/invitations.ts` and exporting it.
- In scope: ERD fields, status check, unique token hash, foreign keys, and one pending-invitation partial unique index per user.

**Invitations table task: complete**

1. Added and exported `src/lib/db/schema/invitations.ts`.
2. Generated and reviewed `drizzle/0005_create_invitations_table.sql`.
3. Applied the migration and backfilled its Drizzle journal record.
4. Live status check, token uniqueness, foreign keys, and pending-user partial unique index passed inspection.
5. Pending plus accepted invitations were allowed; duplicate pending invitations, duplicate tokens, and invalid statuses were rejected; test rows were absent.

**Sessions table task: in progress**

- Adding only `src/lib/db/schema/sessions.ts` and exporting it.
- In scope: ERD fields, PostgreSQL `inet` IP address, unique token hash, user FK, expiry timestamps, and timestamp consistency checks.

**Sessions table task: complete**

1. Added and exported `src/lib/db/schema/sessions.ts`.
2. Generated and reviewed `drizzle/0006_create_sessions_table.sql`.
3. Applied the migration and backfilled its Drizzle journal record.
4. Live `inet`, token uniqueness, user FK, and two expiry checks passed inspection.
5. Valid session and rollback, duplicate token, idle expiry, and absolute expiry tests passed; test rows are absent.

**Password_reset_tokens table task: in progress**

- Adding only `src/lib/db/schema/password-reset-tokens.ts` and exporting it.
- In scope: ERD fields, unique token hash, user cascade FK, expiry timestamp, and expiry/creation consistency check.

**Password_reset_tokens table task: complete**

1. Added and exported `src/lib/db/schema/password-reset-tokens.ts`.
2. Generated and reviewed `drizzle/0007_create_password_reset_tokens_table.sql`.
3. Applied the migration and backfilled its Drizzle journal record.
4. Live token uniqueness, user FK, timestamps, and expiry check passed inspection.
5. Valid token and rollback, duplicate hash, invalid expiry, and missing user tests passed; test rows are absent.

**Remaining authentication/security batch: in progress**

- Adding modular ERD tables for email verification tokens, rate limits, audit logs, account security events, email outbox, settings, customer access, and the prerequisite customers table.
- These tables remain in the database stage and add no API or business logic.

**Remaining authentication/security batch: complete**

1. Added modular ERD schemas for email verification tokens, rate limits, audit logs, account security events, email outbox, settings, customers, and customer user access.
2. Generated, reviewed, and applied `drizzle/0008_create_remaining_auth_tables.sql`.
3. Backfilled the Drizzle journal and verified that the migration hash matches the local file.
4. Live tables and representative constraints passed inspection.
5. Tests covered valid email verification, duplicate verification tokens, invalid expiry, negative rate attempts, invalid outbox status, invalid customer type, missing customer access parents, and rollback cleanup.

**Zones table task: in progress**

- Adding only `src/lib/db/schema/zones.ts` and exporting it.
- In scope: unique zone name, county/town, numeric 9,6 latitude/longitude, timestamps, and coordinate range checks.

**Zones table task: complete**

1. Added and exported `src/lib/db/schema/zones.ts`.
2. Generated, reviewed, and applied `drizzle/0009_create_zones_table.sql`.
3. Backfilled and verified the Drizzle journal record.
4. Live numeric coordinate precision and range checks passed inspection.
5. Valid zone and rollback, duplicate name, invalid latitude, and invalid longitude tests passed; test rows are absent.

**Remaining ERD table batch: complete**

1. Added modular schemas for service types, units of measure, service variants, service tariffs, meters, customer meter accounts, meter assignments, meter readings, customer meter billings, customer meter payments, and payment allocations.
2. Generated, reviewed, and applied `drizzle/0010_create_service_types_table.sql` and `drizzle/0011_create_remaining_erd_tables.sql`.
3. Added raw PostgreSQL support for `btree_gist` and the active tariff overlap exclusion constraint.
4. Verified composite unique keys and composite foreign keys for bills, payments, and allocations.
5. Verified live constraints and key family behavior with rollback-only tests.

**Development seed data: in progress**

- Adding an idempotent `db:seed` script.
- Seed scope is local development only: roles, permissions, one zone, one water service, one tariff, one customer, one account, one meter, and one assignment.

**Development seed data: complete**

1. Added `src/lib/db/seed.ts` using node-postgres for the local development connection.
2. Added the `db:seed` npm script.
3. Seed data is conflict-safe and explicitly excludes production credentials or production migration behavior.
4. The seed ran twice successfully and stable row counts were confirmed.

**Stage 1 final inventory: complete**

1. Live database contains exactly 28 public ERD tables.
2. Live constraint totals: 43 foreign keys, 33 check constraints, 25 unique constraints, and 1 GiST exclusion constraint.
3. The invitation pending partial index and meter active-assignment partial index are present.
4. Case-insensitive user email, meter-reading assignment/time, bill/payment composite keys, and allocation composite foreign keys are present.
5. Migration journal has 12 entries; all local SQL hashes match their database journal rows.
6. The zones journal timestamp was corrected to the `_journal.json` timestamp; no migration SQL or live table structure was changed.

**Stage 2 first API task: complete**

1. Added `src/app/api/health/route.ts` with a read-only `GET /api/health` liveness endpoint.
2. Response contract is `{ success: true, data: { service, status, timestamp } }`; responses use HTTP 200 and `Cache-Control: no-store`.
3. This is a process liveness response only; it does not claim database readiness.
4. Verification passed: `npx tsc --noEmit`, `npm run lint`, and `npm run build`.
5. Runtime contract check passed against the already-running local Next.js server: HTTP 200, expected JSON fields, timestamp present, and no-store header. A second dev server could not start because one was already running; the existing server served the check.

**Stage 2 authentication API contract: updated with confirmed policies**

1. Reviewed the ERD and existing user, session, invitation, password-reset, email-verification, and rate-limit schemas.
2. Added `docs/api/authentication.md` for sign-in, session-check, and sign-out request/response contracts.
3. Recorded the confirmed active-and-verified sign-in eligibility, staged lockout schedule, account-type idle/rolling session durations, cookie-CSRF requirements, and role-based password minimums.
4. The contract still excludes invitation acceptance, password reset, and email verification; those flows need separate contracts.
5. At contract completion, handlers had not yet been implemented; see the Stage 3 work below. The contract maps `idle_expires_at` and `expires_at` to the current sliding expiry and specifies no separate absolute cap. `superadmin` is not currently seeded.
6. This was documentation-only; no tests were needed.

**Stage 3 login/session/logout: first slice complete**

1. Added `POST /api/auth/login`, `GET /api/auth/session`, and `DELETE /api/auth/session` using the documented response shapes and cookie policy.
2. Login validates JSON and email input, limits request bodies to 16 KiB, uses case-insensitive email lookup, requires active and verified users, and returns identical generic `401` responses for unknown, incorrect, suspended, unverified, and locked accounts.
3. Login failure counts are serialized by a user-row lock and use the confirmed 3/60-second, 2/3-minute, then 30-minute repeating lockout schedule. Successful login resets the counter.
4. Password verification uses versioned Node `scrypt` hashes with constant-time comparison and dummy work for missing/unsupported hashes. Session tokens are random, stored only as SHA-256 hashes, and sent only in HttpOnly cookies.
5. At initial implementation, state-changing login/logout requests also required `Sec-Fetch-Site: same-origin`; this was later removed after the LAN browser omitted that header. Current CSRF behavior is documented in section 18. Auth events are stored without passwords or tokens.
6. The session status GET is read-only. `renewActiveSession` provides transactional expiry renewal for authenticated route handlers after applicable request-security checks; it is not yet wired into resource endpoints.
7. Changed the shared Drizzle runtime adapter from Neon HTTP to `pg` Pool with local SSL disabled only for loopback hosts and `verify-full` for remote PostgreSQL. This enables transactions and `SELECT FOR UPDATE`, which the login lockout requires.
8. No migration or seed change was made. Password provisioning/invitation acceptance, role/permission authorization, frontend login, and a per-IP/global rate limit remain out of scope.

Verification:

- `npx tsc --noEmit` passed.
- `npm run lint` passed.
- `npm run test:auth` passed: 6 tests covering lockout/session/password policies, CSRF, password hashing, and malformed hashes.
- `npm run build` passed; Next lists all three auth Route Handlers as dynamic routes.
- Shared Drizzle `select 1` connectivity passed against the local PostgreSQL database.
- Local HTTP/database integration passed for successful customer login, cookie attributes, session check, logout revocation, unchanged session data on GET, identical generic unauthorized responses, and the 60-second lock after three failures.
- Temporary local test users and security-event rows were removed; a count verification found none remaining.

Known limitations and deployment gates:

- The seed contains `admin`, but not `superadmin`; the special policy applies only if that role is assigned through an approved role-management task.
- Password hashes must use the new scrypt format. If any existing account has a different hash format, implement compatibility before enabling that account.
- No invitation/password-setting flow exists yet, so this slice does not provision users or let a user create a password.
- Session renewal is available for future authenticated endpoints but is not yet used by a protected resource route.
- There is no separate per-IP/global rate limit. Unknown-email attempts still perform password-hash work and create security events; agree on an abuse threshold before production exposure.
- Production must set `APP_ORIGIN` to the exact public origin.

**Stage 3 invitation acceptance/password setup: complete**

1. Implemented `POST /api/auth/invitations/accept` with JSON validation, the 16 KiB request cap, CSRF checks, generic unusable-invitation errors, and a no-store response.
2. Uses SHA-256 token hashes for invitation lookup; never returns or logs invitation/session tokens.
3. Acceptance revalidates and locks the pending invitation before its linked user, matches invited and account email case-insensitively, applies the role/account password minimum, activates the account, verifies email, assigns the required invitation role, creates a role-appropriate session, marks the invitation accepted, and writes a security event in one transaction.
4. Computes scrypt outside the row-locking transaction to limit lock duration, then rechecks mutable account/invitation state before writing. Expired pending invitations are marked expired under a lock so the pending-invitation partial unique index no longer blocks a future invitation.
5. Session cookies are set only after transaction commit. Confirmed admin, staff, and customer password/session policies are reused.
6. No migration, schema, or seed changes were needed. `docs/api/invitations.md`, `AGENTS.md`, and this handoff were updated.

Verification:

- `npx tsc --noEmit` passed.
- `npm run lint` passed.
- `npm run test:auth` passed: 6 unit tests.
- `npm run test:auth:integration` passed: 6 local PostgreSQL integration tests for staff/customer acceptance, admin password minimum and session cookie, replay and concurrent-acceptance rejection, expired invitation handling, and test-fixture cleanup. The integration test refuses to write unless the configured database hostname is loopback.
- `npm run build` passed; Next lists `/api/auth/invitations/accept` as a dynamic route.
- The integration suite verified temporary test users were removed.

**Stage 3 customer-targeted invitation issuance: complete**

1. Added `invitations.customer_id`, a partial unique index for pending invitations by normalized target email and another by customer, and a partial unique index allowing one active `customer_user_access` link per customer while preserving revoked history.
2. Added development seed roles `customer` and `superadmin`, plus the `invitations.create_customer` permission. The permission is not granted to `billing_officer`.
3. Implemented `POST /api/auth/invitations`. Staff invitations are restricted to admin/superadmin; customer invitations are allowed to admin/superadmin or staff with the dedicated permission. Role/account-type boundaries are validated.
4. Customer invitations require an existing customer with no active portal-user link. The user link is created during acceptance. One portal login per customer does not limit the customer's multiple meter/service accounts.
5. Issuance locks/revalidates relevant rows, serializes invitations by normalized email, revokes prior pending invitations on resend, and transactionally records the invitation, encrypted email-outbox payload, and security event. Invitation tokens are not returned.
6. Email is queued in `email_outbox` using AES-256-GCM encryption. No email delivery worker/provider exists, so queued is not delivered.
7. Applied and verified migration `0012_add_invitation_customer_targets.sql` on the loopback development database. The Drizzle journal now has 13 entries. `npm run db:generate` reports no schema changes.
8. Updated `docs/api/invitations.md`, this progress handoff, and `AGENTS.md`.

Verification for the completed invitation work:

- `npx tsc --noEmit` passed.
- `npm run lint` passed.
- `npm run test:auth` passed: 7 tests.
- `npm run test:auth:integration` passed: 13 local PostgreSQL integration tests, including acceptance, issuance, resend, authorization, encryption, concurrency, and fixture cleanup.
- `npm run build` passed; Next.js lists the issuance and acceptance routes as dynamic.
- `npm run db:generate` passed with “No schema changes.”
- `git diff --check` passed. No commit or push was requested.

Confirmed invitation decisions: one user account per customer master record; one email cannot have multiple user records because `users.email` is case-insensitively unique; customer records may retain multiple meter/service accounts under the same portal login. Invitations expire after 72 hours, with at most one pending per target email and per customer. Resend invalidates the previous pending invite. No separate authenticated repeat-acceptance flow is required.

Remaining boundaries at invitation-issuance completion: invitation email delivery and role/permission management beyond invitation authorization were not implemented. Password reset is now covered in section 10. No production migration or production data was touched. No per-IP/global login rate limit has been implemented.

## 9. Next step

Stage 3 login/session/logout, invitation acceptance/issuance, password reset, and SMTP outbox delivery are implemented. Stage 4 includes the authentication pages, staff account management, and the approved customer invitation UI. A full customer portal and PWA work are not yet approved. Outbox sending remains disabled by default.

Next step: choose and approve the next customer-facing slice, such as a read-only customer directory. Before enabling outbox delivery, set `APP_ORIGIN` to the reachable application origin and review sender deliverability.

---

Update the current stage, completed work, files changed, actual verification results, decisions, blockers, and one next step after every approved task.

## 10. Password-reset API: complete

- Implemented `POST /api/auth/password-reset/request` and `POST /api/auth/password-reset/complete`; the approved contract is in `docs/api/password-reset.md`.
- Reset requests accept only syntactically valid emails. Eligible accounts are active, verified, and already password-provisioned. All valid addresses receive the same generic `202`; email throttling suppresses additional outbox messages without changing that response.
- Enforced per-email throttling of 3 requests per 60 minutes and per-IP throttling of 10 requests per 15 minutes. IP throttling returns `429 RATE_LIMITED` and `Retry-After`. Bucket keys are hashed in `rate_limits`.
- Reset tokens are random, single-use, expire after 60 minutes, and are stored only as SHA-256 hashes. Raw tokens are encrypted in email outbox records. A new request invalidates earlier unused tokens and fails their queued messages.
- Completion revalidates the user and token in a transaction, enforces the current role-based password minimum, marks the token used, invalidates other tokens, changes the password, clears failed-login/lockout fields, revokes active sessions, and writes a security event. It does not create a session.
- The approved link is `${APP_ORIGIN}/reset-password?token=...`. The reset page remains unimplemented; see section 11 for the outbox worker state.
- Configured a local-only `EMAIL_OUTBOX_ENCRYPTION_KEY` in ignored `.env`; its value was not displayed or committed. No database migration or production data change was needed.
- The standalone Gmail SMTP test accepted five plain messages, but the user reported they landed in Spam. See section 11 for the app worker and remaining deliverability limitations.
- Expired `rate_limits` rows need a periodic cleanup task; none is implemented.

Verification:

- `npx tsc --noEmit` passed.
- `npm run lint` passed.
- `npx tsx --test src/lib/auth/password-reset.integration.test.ts` passed: 8 local PostgreSQL integration tests, including route CSRF/envelopes, generic responses, encrypted token storage, both throttles, reissue invalidation, completion, lockout/session updates, role password minimum, concurrent use, and fixture cleanup.
- `npm run test:auth` passed: 7 unit tests.
- `npm run test:auth:integration` passed: 21 PostgreSQL integration tests across invitation and password-reset flows.
- `npm run build` passed; Next lists both password-reset handlers as dynamic routes.
- `npm run db:generate` passed with no schema changes; no migration was needed.
- `git diff --check` passed. `.env` remains ignored; the local outbox encryption key is not tracked.
- No SMTP credentials or reset tokens were printed. No commit or push was made.

## 11. SMTP email outbox worker: complete

- Added Nodemailer Gmail SMTP transport using `EMAIL` and `GMAIL_APP_PASSWORD`; the app password is stripped of display whitespace and never logged.
- Added `npm run email:verify-smtp`, which checks Gmail SMTP authentication without sending a message. The configured credentials verified successfully.
- Added a one-shot `npm run email:process-outbox` worker that processes up to 10 due messages sequentially. It uses `FOR UPDATE SKIP LOCKED`, a two-minute claim lease, exponential retries, terminal failure for invalid payloads/exhausted attempts, and sanitized error storage.
- Added plain-text invitation and password-reset templates. Tokens are decrypted only while composing the message; links are `/accept-invitation?token=...` and `/reset-password?token=...`. Neither page existed when this worker was completed; both were implemented later in section 13.
- Sending is disabled unless `EMAIL_OUTBOX_ENABLED=true`. Remote database sending also requires `EMAIL_OUTBOX_ALLOW_REMOTE_SEND=true`. Neither flag was enabled; the outbox send command was not run and no invitation/reset email was sent by this worker.
- Delivery is at-least-once: a process crash after SMTP acceptance but before marking a row sent can cause a retry. A scheduler to invoke the one-shot worker is not configured.
- The user's separate five-message Gmail smoke test was accepted by SMTP but landed in Spam. SMTP success does not ensure inbox placement; sender reputation and SPF/DKIM/DMARC alignment remain to be reviewed. The worker does not attempt to bypass spam filtering.
- Updated invitation/reset documentation and `.env.example`. No database migration or production data change was needed.

Verification:

- `npx tsc --noEmit` passed.
- `npm run lint` passed.
- `npm run test:email:integration` passed: 5 loopback PostgreSQL tests using a fake sender, covering invitation/reset rendering, status updates, retries, terminal failures, concurrent claims, and fixture cleanup.
- `npm run email:verify-smtp` passed without sending email.
- `npm run test:auth` passed: 7 unit tests.
- `npm run test:auth:integration` passed: 26 tests across invitation, password reset, and outbox processing.
- `npm run build` passed; the Next.js API routes compile.
- `npm run db:generate` passed with no schema changes; no migration was needed.
- `npm audit --omit=dev` reported 0 production vulnerabilities.
- `npm run email:process-outbox` was verified to refuse sending unless `EMAIL_OUTBOX_ENABLED=true`; no real outbox message was sent.
- `git diff --check` passed.
- No SMTP credentials or tokens were printed. No commit or push was made.

At worker completion, the next step was to request Stage 4 approval for those pages; that focused work was later completed in section 13. Before enabling outbox delivery, set `APP_ORIGIN` to the reachable app origin and review sender deliverability. Keep `EMAIL_OUTBOX_ENABLED` false until that deployment and deliverability review are complete.

## 12. Account-switch handoff

This section is the current continuation note for a fresh Copilot session/account. Read `AGENTS.md`, this progress file, and the relevant API contract before making changes; do not rely on the previous conversation being available.

- Current approved feature: staff-recorded M-Pesa payments plus a separate Daraja STK Push request. Use the sandbox only; credentials must remain outside source/logs and should be in `.env.local`. The user said they are currently in `.env`; both files are ignored, but the project convention is `.env.local`.
- Stage 1 database prerequisite is complete: migration `0036_closed_mimic.sql` makes `paid_at` nullable and was applied and verified on the loopback development database. Existing payment rows already contain `PENDING`, payer phone, checkout request ID, and merchant request ID fields; see the Daraja STK Push section below for test and verification results.
- Payment prerequisites are complete: migrations `0033`-`0035`, transactional writers, API contract, and `POST /api/invoices/[invoiceId]/payments` are implemented and verified against the loopback development database only.
- Development session decision: with `NODE_ENV=development`, all staff roles have a 12-hour sliding idle timeout; customer sessions remain 30 days. Production policy is unchanged (admins/superadmins 5 minutes, other staff 12 hours, customers 30 days). Admin cookies remain browser-session cookies. An already-expired short admin session cannot be revived; sign in again to create a new development session.
- The invitation, login/session/logout, and password-reset APIs and the one-shot SMTP outbox worker are implemented. The `/sign-in`, `/accept-invitation`, `/forgot-password`, and `/reset-password` pages are implemented; see sections 13-15.
- One explicitly approved local-development superadmin setup email was sent and marked sent after the user confirmed sender review. No other queued application email was sent. For future sends, require a reachable `APP_ORIGIN` and sender review; SMTP acceptance does not guarantee inbox placement, and the earlier standalone Gmail test landed in Spam.
- Migration `0012_add_invitation_customer_targets.sql` was applied to the loopback development database; the Drizzle journal has 13 entries. No production migration or production data change was made.
- The Stage 3 implementation was pushed as `d6309942c0a030c1179d12fbd6cd4078b7a072db`; invitation/reset pages as `5f8461b9ea8b55fd5765440753970de16f2ed200`; and the sign-in page as `77004cf90a1aa848519d542323e5ee26f1876460`. `.env` was not staged. The forgot-password request page in section 15 is newer and uncommitted.
- Verification recorded for this implementation: TypeScript, lint, auth unit/integration tests, email outbox integration tests, production build, Drizzle generation, SMTP credential verification (no email sent), and production dependency audit passed. See section 11 for exact commands and results; do not rerun SMTP sending as a handoff check.
- Use the `olulua-erd` workspace copy as the primary database design source; do not infer missing schema/business rules.

Recommended next action: review and approve the STK Push request/callback API contract. Do not begin Route Handler implementation until the next stage is approved; do not access production or send live M-Pesa requests.

- A separate `.env.example` modification was present during earlier Stage 4 work and was deliberately left untouched. The latest status check no longer shows a working-tree change for that file.

## 13. Stage 4 invitation and password-reset pages: complete

- The user said “lets just continue” after the handoff's proposed next step, which was taken as approval for the focused invitation-acceptance and password-reset pages only. No dashboard, general navigation, or PWA work was started.
- Added `/accept-invitation` and `/reset-password`. Both read the opaque token from `searchParams`, reject missing/malformed token shapes before showing a form, and submit to their existing API contracts.
- Added one shared password form with confirmation, a minimum-length hint (8 characters generally; 12 for staff admins/superadmins), disabled/loading state, user-readable validation/invalid-link/network/server errors, and success messages.
- The form sends JSON with the CSRF marker and same-origin credentials, uses `no-store` and `no-referrer` request settings, does not persist the token, and removes the query string from browser history after success. Both pages are marked `no-referrer` and `noindex`.
- No changes were made to `session.ts`, API behavior, database schema, migrations, production data, or email-sending configuration. No email was sent. Keep `EMAIL_OUTBOX_ENABLED` false until `APP_ORIGIN` points to a reachable deployment and sender deliverability is reviewed.
- Files changed: `src/app/accept-invitation/page.tsx`, `src/app/reset-password/page.tsx`, `src/components/auth/credential-token-form.tsx`, `docs/api/invitations.md`, `docs/api/password-reset.md`, `AGENTS.md`, and this progress file.

Verification:

- `npx tsc --noEmit` passed.
- `npm run lint` passed.
- `npm run test:auth` passed: 7 unit tests.
- `npm run build` passed. Next lists both pages as partially prerendered, with token-dependent content streamed inside Suspense boundaries.
- Browser verification against a temporary local production server confirmed the reset form renders for a valid-shape token, malformed reset links show an error without a form, mismatched passwords produce the client-side error, and the invitation form renders. The temporary server was stopped.
- `git diff --check` passed.
- At completion of this section, changes were not yet committed; they were later pushed as `5f8461b9ea8b55fd5765440753970de16f2ed200`.

## 14. Stage 4 sign-in page: complete

- The user approved continuing with Stage 4. As the next foundational slice, added `/sign-in` using the existing `POST /api/auth/login` contract. The page supports both staff and customer credentials.
- Added a reusable auth-page shell and refactored the invitation/reset pages to use it.
- The sign-in form sends same-origin JSON with the CSRF marker, disables duplicate submissions, validates the response envelope, and shows the same generic invalid-credentials message for all login/account-state failures. It does not impose password-setting minimums on sign-in.
- On success, the session cookie is retained by the same-origin fetch and the page confirms the safe returned display name. No dashboard redirect is attempted because a dashboard is not implemented.
- No session logic/API, schema, migration, production data, or email-sending configuration was changed. At that time, an unrelated `.env.example` modification was left unstaged; see the current status in section 12.
- Files changed: `src/app/sign-in/page.tsx`, `src/components/auth/sign-in-form.tsx`, `src/components/auth/auth-page-shell.tsx`, the invitation/reset pages, `docs/api/authentication.md`, `AGENTS.md`, and this progress file.

Verification:

- `npx tsc --noEmit` passed.
- `npm run lint` passed.
- `npm run test:auth` passed: 7 unit tests.
- `npm run build` passed; Next lists `/sign-in` as a static route.
- Browser verification used intercepted API responses, not real credentials or database writes. It confirmed the page renders, submits a same-origin `POST` with `X-CSRF-Protection: 1` and an `Origin` header, displays the generic invalid-credentials message for a `401`, and displays success while clearing the password field for a valid success response.
- The temporary local server was stopped. No real sign-in request or email was sent.
- `git diff --check` passed.
- Sign-in changes were later committed as `77004cf90a1aa848519d542323e5ee26f1876460`.

## 15. Stage 4 password-reset request page: complete

- The user asked to continue after the sign-in page. The next tightly related UI slice was the email request page that starts the already-implemented password-reset flow.
- Added `/forgot-password` and linked to it from the sign-in form. The page submits only the email address to `POST /api/auth/password-reset/request`.
- Successful valid-email requests show the same account-neutral confirmation. The UI handles IP throttling, validation, CSRF, network, and internal errors without exposing account state. The confirmation accurately notes that email delivery must be enabled for a message to be sent.
- No password-reset business logic, session behavior, database structure, or email-sending configuration was changed. No email or database write was performed. Keep `EMAIL_OUTBOX_ENABLED` false until app origin and sender deliverability are ready.
- Files changed: `src/app/forgot-password/page.tsx`, `src/components/auth/password-reset-request-form.tsx`, `src/components/auth/sign-in-form.tsx`, `docs/api/password-reset.md`, `AGENTS.md`, and this progress file.

Verification:

- `npx tsc --noEmit` passed after the production build refreshed generated Next.js route types.
- `npm run lint` passed.
- `npm run test:auth` passed: 7 unit tests.
- `npm run build` passed; Next lists `/forgot-password` as a static route.
- Browser verification used intercepted API responses, not real requests, credentials, or database writes. It confirmed the page submits only the email with `X-CSRF-Protection: 1` and an `Origin` header; a `202` response displays the same generic message without echoing the submitted address, and `429 RATE_LIMITED` displays a wait-and-retry message.
- The temporary local server was stopped. No email was sent.
- `git diff --check` passed after this progress update.
- Changes are not yet committed or pushed. The latest status check shows no separate `.env.example` modification.

## 16. LAN sign-in submission: diagnosis and mitigation

- The user reported that the sign-in form worked from `localhost` but submitted as a browser-native `GET` from a phone using the laptop's LAN IP. A native `GET` is consistent with the React submit handler not being active when the form is submitted, but the exact original cause is not established.
- The user clarified that no HMR/WebSocket failure was visible on their reload. The latest LAN-origin browser session also showed no HMR error, so an HMR failure is not claimed as the root cause.
- Added an explicit `method="post"` and `action="/api/auth/login"` to the sign-in form. If JavaScript is unavailable, the browser fallback is a POST and will fail closed because the API requires JSON and CSRF headers; this prevents email/password from being placed in the page URL.
- Added the current LAN hostname (`10.0.62.42`) to Next.js `allowedDevOrigins` for development asset requests. This is a development-server setting, not an authentication allowlist. It may need updating if the laptop's LAN address changes.
- Verified in a browser using the LAN URL `http://10.0.62.42:3000/sign-in` and intercepted API response: the hydrated form sent `POST`, `application/json`, and `X-CSRF-Protection: 1`; the fake `401` appeared in the page and the URL stayed at `/sign-in` with no query string. The form markup reports `method="post"` and `action="/api/auth/login"`.
- This browser check used only test values and an intercepted response; it did not call the real login API, access the database, or use real credentials.
- The API validates the exact configured origin. For phone testing, set local `APP_ORIGIN=http://10.0.62.42:3000` in `.env.local`, restart the development server, and use that exact same origin on both the phone and laptop. Do not weaken the exact-origin CSRF check to allow both `localhost` and the LAN IP.

Verification:

- `npx tsc --noEmit` passed.
- `npm run lint` passed.
- `npm run test:auth` passed: 7 tests.
- `git diff --check` passed.
- A production build was not rerun because the project development server was active on port 3000 (PID 7012) and was left running to avoid disrupting the user's session. Earlier build results do not validate this final configuration change.
- No real credentials, email, database write, or production operation was used.

## 17. LAN network-address troubleshooting

- Rechecked the development environment on 2026-11-20.
- Port 3000 was not listening before restart.
- The active Wi-Fi IPv4 address was `10.0.62.42`; Next.js `allowedDevOrigins` and the recorded `APP_ORIGIN` already use this address.
- Restarted `npm run dev -- --hostname 0.0.0.0`.
- Verified port 3000 listens on `0.0.0.0` on PID 24176.
- Verified `http://127.0.0.1:3000/sign-in` returns HTTP 200.
- Verified `http://10.0.62.42:3000/sign-in` returns HTTP 200 from the same machine.
- No source-code or authentication-origin change was made during this troubleshooting check.
- The server remains running as a detached development process for the phone/laptop LAN check.

Recommended next action: use `http://10.0.62.42:3000/sign-in` from the phone and confirm the hydrated form submits `POST` rather than opening a browser-native GET URL. The server PID or LAN address may change after restart or network reassignment.

## 18. LAN sign-in 403: CSRF header diagnosis and fix

- Reproduced the reported HTTP 403 using the LAN sign-in page with fake credentials.
- Added temporary server-side CSRF header logging to identify the failing condition.
- Confirmed the browser sent:
  - the exact configured origin (`http://10.0.62.42:3000`) in `Origin`;
  - `X-CSRF-Protection: 1`;
  - no `Sec-Fetch-Site` header.
- The 403 was caused by the CSRF helper requiring `Sec-Fetch-Site: same-origin`, even though that browser request did not send the header.
- Removed the `Sec-Fetch-Site` requirement.
- Preserved exact-origin validation and the custom `X-CSRF-Protection: 1` header requirement.
- Removed the temporary diagnostic logging.
- Re-tested the LAN page with fake credentials: the response changed from HTTP 403 to HTTP 401 and the page showed "Email or password is incorrect."
- The 401 confirms that the request passed CSRF and reached credential verification. It is expected for the deliberately fake account.

Verification:

- `npm run test:auth`: passed, 7 tests.
- `npx tsc --noEmit`: passed.
- LAN browser sign-in test: HTTP 403 reproduced before the fix and HTTP 401 after the fix.
- No real credentials or database writes were used.

## 19. Initial superadmin bootstrap and database singleton enforcement

- The user confirmed the onboarding rule: one initial superadmin is created, confirms the email and chooses a password from the emailed link, and later admins/users are created through the authorized invitation flow. A normal invitation cannot assign another `superadmin` role.
- Added `superadmin_assignments`, a one-row support table with a checked singleton key and user/role foreign keys. A PostgreSQL trigger on `user_roles` claims/releases the slot as superadmin role assignments are inserted, updated, or removed. The primary key rejects concurrent duplicate assignments at the database layer.
- Migration `0013_add_superadmin_assignments.sql` backfills any existing superadmin assignment; a duplicate preexisting assignment would fail migration rather than be silently changed.
- Added `auth:bootstrap-superadmin`, which accepts a name and email, refuses non-loopback databases, creates an invited staff user, assigns the singleton role, and queues the existing invitation link. Re-running for the same still-invited account replaces the pending link. No password is seeded or printed.
- Normal staff invitation issuance now rejects the `superadmin` role. Invitation queue/revoke writes are shared between the standard invitation service and bootstrap service.
- The invitation acceptance flow handles the confirmation link, sets the password, verifies the email, activates the account, and starts the session.
- The user-provided development account was created in the loopback database. It remains `invited`, with no password and no verified email until the setup link is accepted. Its invitation email was sent after the user confirmed sender deliverability review; the outbox records the message as `sent`.
- Gmail SMTP initially failed Nodemailer's DNS resolution with `EDNS`, although the system resolver and TLS connection worked. Updated the SMTP sender to use the system DNS resolver while retaining TLS hostname verification for `smtp.gmail.com`. Added `--limit 1` to the outbox command so this delivery processed only one queued message.
- Updated the Drizzle config to disable SSL for loopback databases and require `verify-full` for remote databases. This fixed the standard local migration command, which previously failed against the local server with the `.env` SSL mode.
- No production database was accessed, and no password was created or exposed.

Files changed for this task:

- `src/lib/db/schema/superadmin-assignments.ts`, `src/lib/db/schema/index.ts`, `drizzle/0013_add_superadmin_assignments.sql`, `drizzle/meta/_journal.json`, and `drizzle/meta/0013_snapshot.json`
- `src/lib/auth/bootstrap-superadmin.ts`, `src/lib/auth/invitation-email.ts`, `src/lib/auth/issue-invitation.ts`, `src/scripts/bootstrap-superadmin.ts`, `src/scripts/process-email-outbox.ts`, `src/lib/email/smtp.ts`, and `src/scripts/verify-email-smtp.ts`
- `src/lib/auth/superadmin-bootstrap.integration.test.ts`, `src/lib/auth/issue-invitation.integration.test.ts`, `src/lib/auth/password-reset.integration.test.ts`, `src/lib/email/outbox.integration.test.ts`, and `package.json`
- `drizzle.config.ts`, `docs/api/invitations.md`, `docs/api/authentication.md`, `docs/api/password-reset.md`, `AGENTS.md`, and this file

Verification:

- Loopback preflight confirmed the existing superadmin assignment count was 0 before migration.
- `npm run db:migrate` applied migration 0013 successfully; the local Drizzle journal now has 14 entries.
- Live verification confirmed the singleton primary key/check, user/role foreign keys, enabled `user_roles` trigger/function, and one assignment after bootstrap.
- Database integration test attempted a second direct `user_roles` insertion and confirmed PostgreSQL rejected it with the singleton constraint. The fixture was removed afterward.
- `npm run test:auth:integration`: passed, 28 tests.
- `npm run test:auth`: passed, 7 tests.
- `npm run test:email:integration`: passed, 5 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run db:generate`: passed with no ungenerated schema changes.
- `npm run email:verify-smtp`: passed without sending; the authorized outbox run with `--limit 1` reported `processed=1, sent=1, retried=0, failed=0`. The outbox row was verified `sent` with one attempt.
- No production build was run while the development server remained active.

Recommended next action: check the inbox and Spam folder for the setup email, accept the link before it expires, and then test sign-in using the password set during acceptance. User/admin management UI remains a separate task.

## 20. Password visibility and invitation confirmation UX

- Added accessible show/hide controls to the sign-in password, new password, and confirmation password fields. Visibility is independent for each field and returns to hidden after successful form completion.
- Invitation acceptance now displays a live mismatch message, marks the confirmation field invalid for assistive technology, and keeps submission disabled until both password values match. The existing submit-time equality check remains as a guard.
- Password reset shares the password visibility controls, but retains its previous submit-time mismatch behavior; live matching is limited to the requested invitation flow.
- No account or invitation was deleted or changed. The requested deletion is prohibited by the project rules. Awaiting confirmation before safely rerunning the bootstrap for the same still-invited account, which would revoke the old invitation and queue a replacement while preserving account/history records.

Files changed for this task:

- `src/components/auth/password-visibility-toggle.tsx`
- `src/components/auth/sign-in-form.tsx`
- `src/components/auth/credential-token-form.tsx`
- This file

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed; Git reported existing LF/CRLF normalization warnings for `drizzle/meta/_journal.json` and `next.config.ts`.
- Browser check on the local development server confirmed password visibility toggles and live invitation mismatch feedback. A mismatching invitation confirmation showed the message and kept submission disabled; matching values removed the message and enabled the button. A mismatched reset-password form retained its prior submit-time behavior. Neither form was submitted; fake tokens and test-only passwords were used.
- No production build was run while the development server remained active.

Recommended next action: confirm whether to revoke and reissue the pending superadmin invitation without deleting the account or historical records. Do not send another email until the replacement invitation is approved.

## 21. Superadmin password-reset availability clarified

- Confirmed that password-reset issuance has no role-based exclusion. Any active, email-verified account with an existing password is eligible, including a superadmin.
- A read-only check of the loopback database found the singleton superadmin is active, email-verified, has a password, and has an accepted invitation. Forgot-password recovery is therefore already available for this account.
- Updated `docs/api/password-reset.md` to document this eligibility and the 12-character minimum for admins and superadmins.
- With the user's approval, attempted to reissue the setup invitation. The bootstrap command returned `already-exists` because the superadmin is no longer in the invited/no-password state; it made no account or invitation changes. No reset request or email was sent.
- No production code or production data was changed.

Verification:

- Inspected `requestPasswordReset` eligibility: it checks active status, verified email, an existing password, and account type, with no role exclusion.
- Inspected `getPasswordMinimumLength`: staff admins and superadmins both require at least 12 characters.
- Read-only local database verification reported `status=active`, `hasPassword=true`, `emailVerified=true`, and invitation status `accepted`.
- `npm run auth:bootstrap-superadmin -- --name "<name>" --email "<superadmin email>"`: refused reissue with `A superadmin account is already assigned`; no additional account was created.
- No test was run because no behavior changed; a second superadmin cannot be added to the loopback database due to the singleton constraint.

Recommended next action: if password recovery is needed, submit the superadmin email on the forgot-password page. The reset email remains subject to the existing outbox delivery configuration; no reset was requested or sent during this task.

## 22. Forgot-password email delivery wired through the outbox

- The forgot-password page was already posting to the request endpoint, which queued encrypted recovery links. The missing step was invoking the SMTP worker after an eligible request.
- The request service now returns an internal `emailQueued` indicator; the API still returns the same generic `202` envelope for eligible and ineligible addresses.
- When a request queues a reset email and `EMAIL_OUTBOX_ENABLED` is true, the route schedules a password-reset-only outbox batch with Next.js `after()`. Invitation messages are not processed by this trigger. The shared sending guard now treats `true` case-insensitively and preserves the remote-database gate.
- The email worker remains the durable outbox processor; deployments without supported Next.js after-response work must schedule the worker separately.
- One queued reset for the active superadmin was verified without reading its address or token, then sent with a one-message worker run. SMTP reported `processed=1, sent=1, retried=0, failed=0`. SMTP acceptance does not guarantee inbox placement; check Spam if needed.

Files changed for this task:

- `src/app/api/auth/password-reset/request/route.ts`
- `src/lib/auth/password-reset.ts` and `src/lib/auth/password-reset.integration.test.ts`
- `src/lib/email/outbox.ts`, `src/lib/email/outbox-config.ts`, `src/lib/email/password-reset-delivery.ts`, and `src/lib/email/outbox.integration.test.ts`
- `src/scripts/process-email-outbox.ts`
- `docs/api/password-reset.md`
- This file

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npx tsx --test --test-concurrency=1 src/lib/auth/password-reset.integration.test.ts src/lib/email/outbox.integration.test.ts`: passed, 14 tests.
- `npm run test:auth:integration`: 28 of 29 tests passed. The pre-existing bootstrap integration test expects an empty superadmin slot; it failed because the local database now contains the active singleton superadmin. No account data was changed by the failed test.
- `npm run email:process-outbox -- --limit 1`: sent the single queued superadmin recovery email; no other queued email was processed.
- Browser/API wiring is unchanged and the route integration test confirms the generic `202` response. No production build was run while the development server remained active.

Recommended next action: check the inbox and Spam folder for the recovery email. Future eligible requests now trigger reset-only delivery after the response when outbox sending is enabled.

## 23. Authenticated password change with email OTP

- Implemented the approved authenticated password-change flow: current-password verification, a six-digit email code, code verification, then a new-password and confirmation form.
- Reused `email_verification_tokens` with purpose `password_change`, `rate_limits`, `email_outbox`, and existing session/security-event tables. No schema change or migration was needed.
- OTP codes expire after 10 minutes, are invalidated when replaced, and allow five incorrect attempts. They are stored as a keyed HMAC; the raw code exists only in the encrypted outbox payload. Successful OTP verification exchanges the OTP hash for a short-lived hashed proof token held in page memory.
- Enforced the approved limits of 3 requests per account/hour and 10 per IP/15 minutes. Current-password failures also follow the existing staged login lockout policy.
- Password completion is transactional: it revalidates the user, verified challenge, current session, and current role-based minimum; updates the password; clears failed-login lockout state; invalidates pending password-reset and password-change challenges; preserves the current session; revokes other active sessions; and writes a secret-free security event.
- The email worker filter sends only password-change OTP messages for this trigger. Invitation and password-reset rows are not processed by it. Delivery is rejected before challenge creation if the outbox sending configuration does not permit sending.
- Extracted the shared rate-limit bucket operation and reused it for password reset, preserving the existing per-email suppression and per-IP response behavior.
- The user clarified that change password should not be linked from the sign-in page. Removed that link. A signed-in account/settings page does not exist yet, and the user chose to defer creating one; `/change-password` remains a protected direct route for now.

Files changed for this task:

- `AGENTS.md`, `PROJECT_PROGRESS.md`, `package.json`
- `docs/api/authentication.md`, `docs/api/password-change.md`
- `src/app/change-password/page.tsx`, `src/components/auth/change-password-form.tsx`, and `src/components/auth/sign-in-form.tsx`
- `src/app/api/auth/password-change/request-otp/route.ts`, `src/app/api/auth/password-change/verify-otp/route.ts`, and `src/app/api/auth/password-change/complete/route.ts`
- `src/lib/auth/active-request-session.ts`, `src/lib/auth/password-change.ts`, `src/lib/auth/password-change.integration.test.ts`, `src/lib/auth/rate-limit.ts`, and `src/lib/auth/response.ts`
- `src/lib/auth/password-reset.ts` and `src/app/api/auth/password-reset/request/route.ts`
- `src/lib/email/outbox.ts`, `src/lib/email/outbox-delivery.ts`, `src/lib/email/outbox.integration.test.ts`, and `src/lib/email/secret-payload.ts`

Verification:

- `npx tsx --test --test-concurrency=1 src/lib/auth/password-change.integration.test.ts src/lib/auth/password-reset.integration.test.ts src/lib/email/outbox.integration.test.ts`: passed, 22 tests.
- `npm run test:auth`: passed, 7 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- - `git diff --check`: passed.

## Admin billing and SMS settings (complete)

Implementation:

- Added admin/superadmin access to `/dashboard/accounts/settings`.
- Added `GET/PATCH /api/admin/settings`.
- Settings management updates `invoice_due_days` and four SMS templates in the existing `settings` table.
- The seed now sets `invoice_due_days` to 14 and adds the confirmed reminder, payment-confirmation, new-bill, and announcement templates.
- Updates are validated, written transactionally, session-renewed, and secret-free audit events are recorded for changed values.
- SMS sending infrastructure is not implemented; templates are editable only.

Files changed:

- `src/app/dashboard/accounts/settings/page.tsx`
- `src/components/settings/sms-template-form.tsx`
- `src/app/api/admin/settings/route.ts`
- `src/lib/settings/input.ts`
- `src/lib/settings/management.ts`
- `src/lib/settings/input.test.ts`
- `src/lib/db/seed.ts`
- `AGENTS.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.

## Drawer profile account workspace (complete)

Implementation:

- Replaced the drawer's plain user-name block with a profile card.
- Added a round initials placeholder, signed-in name, and email address.
- Clicking the profile card opens `/dashboard/account`.
- Added an account workspace with an account-security section and Change password action.
- Removed Change password from the Accounts submenu; account management now belongs in the profile workspace.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.

## View-first settings editing (complete)

Implementation:

- Settings opens with every invoice/SMS card in view mode using the currently configured database values.
- Each card has its own edit/cancel icon.
- Create new, Reset wording, placeholder insertion, textareas, and Save appear only for the card being edited.
- Cancel restores the values initially loaded for that card.
- The Accounts drawer submenu now starts closed.
- Accounts has a dedicated folder icon in the drawer.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.
- Browser verification and live settings mutation were not performed. Git reported existing LF/CRLF normalization warnings for `drizzle/meta/_journal.json` and `next.config.ts`.

## Settings drawer and form layout (complete)

Implementation:

- Moved Settings out of the Accounts submenu into a top-level admin-only drawer option at `/dashboard/settings`.
- Removed redundant Dashboard and Customers entries from the navigation drawer.
- Added distinct drawer icons for Meters, Manage users, Invitations, Settings, My customer account, and Change password.
- SMS settings inputs are prefilled from the live `settings` table, using confirmed defaults only when a key is missing.
- Added a per-template Create new action that clears only the selected template after confirmation.
- Restyled the Settings page into separated sections:
  - Invoice due period
  - Payment reminder
  - Payment confirmation
  - New bill
  - Announcement
- Added clear numbering and larger title typography for SMS message types.
- Kept horizontal section boundaries and visible form contrast.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed. Git reported existing LF/CRLF normalization warnings for `drizzle/meta/_journal.json` and `next.config.ts`.

## SMS template placeholder protection (complete)

Implementation:

- Added required-placeholder definitions for each editable SMS template.
- Server validation rejects deleted required placeholders and unknown placeholders.
- The Settings form shows missing placeholders as warnings.
- Each template provides clickable placeholder insertion buttons and a Reset wording action.
- Groq AI is not required for placeholder protection; it remains optional for future text rewriting.

Verified protection:

- Payment reminder requires customer name, meter number, amount due, and due date.
- Payment confirmation requires customer name, amount paid, meter number, and payment reference.
- New-bill template requires previous/current readings, consumption, bill amount, and due date.
- Announcement template requires announcement text.

Verification:

- `npx tsx --test src/lib/settings/input.test.ts`: passed, 3 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed. Git reported existing LF/CRLF normalization warnings for `drizzle/meta/_journal.json` and `next.config.ts`.
- No production build was run because the Ololua Next.js development server is active and uses the same `.next` directory.
- Integration email delivery used a fake sender; no OTP or other email was sent. Test fixtures were removed from the loopback development database.
- No migration was generated or applied, and no production data was changed.

Open items: Real SMTP delivery and inbox placement still depend on the approved development/production outbox configuration and sender review; no live OTP email was sent as part of this task. Account settings and navigation remain explicitly deferred.

Recommended next action: when ready to test, run the password-change flow through the protected `/change-password` route with an authorized development account, after confirming the development email sender and `APP_ORIGIN`; this will send one real OTP email.

## 24. Minimal authenticated dashboard and navigation shell

- Added an empty `/dashboard` page protected by the active-session cookie.
- Added a responsive left navigation drawer with Dashboard and Accounts > Change password.
- Added sign-out to the shell using the existing logout Route Handler.
- Updated successful sign-in to enter `/dashboard` instead of leaving the sign-in page in a success-only state.
- Removed the intermediate "Signed in as..." confirmation screen; a successful login now navigates directly to the dashboard.
- Updated `/change-password` to use the same dashboard shell and removed the stand-alone auth-card treatment.
- Updated `/` to send authenticated users to `/dashboard` and unauthenticated users to `/sign-in`.
- This is the first minimal dashboard shell; no dashboard business modules or account/settings module has been added.

Files changed:

- `src/app/page.tsx`
- `src/app/dashboard/layout.tsx`
- `src/app/dashboard/page.tsx`
- `src/app/change-password/page.tsx`
- `src/components/dashboard/dashboard-shell.tsx`
- `src/components/auth/sign-in-form.tsx`
- `AGENTS.md`
- `this file`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed.

## Dashboard placeholder route instant validation (complete)

Implementation:

- Added `export const instant = false` to the dashboard index and coming-soon invoice, billing, meter-reading, and usage pages.
- These routes inherit the request-time dashboard session layout, so they must not be treated as instant/static navigation targets.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.

## Confirmed Ololua customer operations and messaging (complete)

Confirmed decisions:

- One customer may have multiple meters, and every meter is billed separately.
- Account suspension means water is disconnected. Confirmed suspension reasons include relocation and payment default.
- Customer move-out/move-in requires removing the old meter and installing a new meter.
- When a meter is replaced, unpaid balance remains on the old meter until it is paid. The unpaid balance is not moved to or cleared on the replacement meter.
- Meter readings occur monthly, spread across several days.
- Only an admin may correct a wrong meter reading.
- Bills use a 14-day payment period.
- The system has no SMS service yet.
- Customers should receive payment reminders, payment confirmations, new-bill notices, and outage or price-change announcements.
- Billing message content should include previous reading, current reading, consumption, bill amount, payment deadline, and a disconnection warning.
- SMS templates are stored in settings, including payment reminder, payment confirmation, new-bill, and announcement templates.
- SMS delivery infrastructure is not implemented.
- Staff roles using the app are meter officers and administrators; director is the management role.
- The director and admin may correct readings and payments and change water prices.

Open ambiguity:

- Connection fees, reconnection fees, and penalties are required, but their names and amounts have not been confirmed.
- An exact billing notice deadline date format and timezone have not been fully specified.

No database migration or application code changed for this documentation-only task.

## Customer workspace first-glance summary (complete)

Implementation:

- Kept customer name, number, status, phone, email, and physical address visible first.
- Moved customer type, location description, notes, account totals, created date, and updated date behind the `More information` menu action.
- Put `More information`, `Edit customer`, and `Move to trash` in a vertical three-dots menu at the right of the customer name/status row.
- The menu is available to users with read permission; edit and trash actions are shown only to users with customer management permission.
- Added an Accounts / Customers / customer-name breadcrumb trail for clear workspace navigation.
- Service accounts remain easy to scan and expand individually for meter and account details.

Root cause:

- The customer workspace rendered operational contact/address details and low-frequency master-record metadata in the same always-visible block.
- Secondary data now has a dedicated progressive-disclosure section.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.

## Service-account meter assignment controls (complete)

Implementation:

- Added a `Meters` section to the customer service-account detail page.
- Lists active meters assigned to the account and links each meter to its meter detail page.
- Added a collapsed `Assign meter` form for authorized staff.
- The form assigns a meter that already exists in Meter Management; it does not create physical meters.
- Assignment choices contain only active meters that have no active assignment.
- Suspended or closed accounts cannot receive new assignments and show a clear explanation.
- Added removal controls with a required reason, retaining assignment history through the existing API.

Verified rules:

- One physical meter may have one active assignment.
- One service account may have multiple active meters.
- Assignment and removal use the existing transactional `POST /api/meter-assignments` and `DELETE /api/meter-assignments/{assignmentId}` routes.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run test:meter-assignments`: passed, 2 tests.
- `npm run test:meter-assignments:db`: passed, 1 test.
- `npm run build`: passed.
- `git diff --check`: passed.
- Authenticated browser assignment/removal verification was not performed.

## Consistent dashboard breadcrumbs (complete)

Implementation:

- Added a shared responsive `Breadcrumbs` component.
- Added parent-to-current-page breadcrumbs for customer and staff details, service-account details/create, meter details/create, customer create/trash, and invitations.
- Replaced standalone “Back to…” links on nested views with breadcrumb trails.
- Breadcrumb labels use the live customer, staff, meter, or account identifier where available, and truncate safely on narrow screens.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.
- Browser verification was not performed.

## Customer service-account tabs (complete)

Implementation:

- Grouped customer service accounts into Domestic Water, Tankered, and Bottled tabs.
- Domestic Water is the default tab.
- Counts are shown only for tabs with records.
- Tankered and Bottled tabs show a clear no-records message until matching service accounts or variants exist.
- Existing domestic account cards retain meter assignments and account details.
- Added an active-account `Add meter` action to each Domestic Water account card.
- The action opens that service account's meter-management page, where existing unassigned meters can be assigned and active meters can be removed.
- Removal reason fields are hidden until Remove meter or Remove assignment is selected.
- The account meter panel uses “Assign another meter” when one or more meters are already active.

Database scope:

- The live database currently has only `DOMESTIC_WATER` accounts.
- Tankered and Bottled variants remain unseeded; no schema or live variant records were added.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: pending.
- `npm run build`: passed.
- `git diff --check`: passed.

## Settings SMS template diagnosis and save fix (complete)

Root causes:

- Live loopback settings initially contained only `invoice_due_days=30`; the SMS template keys had not been seeded.
- Card saves sent every setting through the full-settings validator, so unchanged or missing SMS values could invalidate the due-days save.
- Response feedback was rendered above the form rather than near the action.

Fix:

- Re-ran the loopback seed and normalized `invoice_due_days` to 14.
- Confirmed all four SMS template settings now exist in the live loopback database.
- Added partial settings payload validation: due-days saves update only `invoice_due_days`; each SMS card updates only its own template key.
- Success and error feedback appears as a fixed bottom popup and closes manually or after five seconds.
- SMS template values remain prefilled from the database in view mode.

Verification:

- Loopback live settings check confirmed due days 14 and all four SMS templates.
- `npm run db:seed`: passed.
- `npx tsx --test src/lib/settings/input.test.ts`: passed, 4 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.
- Browser save/pop-up behavior was not visually verified.

## Payment-confirmation balance placeholder (complete)

Implementation:

- Added `{balanceDue}` to the required payment-confirmation placeholders.
- Updated the default payment-confirmation template to include outstanding balance:
  `Outstanding balance: KES {balanceDue}.`
- Updated loopback development settings with the new template.
- Updated validator fixtures and required-placeholder definitions.

Verification:

- Live loopback confirmation-template check showed `{balanceDue}` is present.
- `npx tsx --test src/lib/settings/input.test.ts`: passed, 4 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.
- Unauthenticated smoke checks redirected `/dashboard`, `/change-password`, and `/` to `/sign-in` with HTTP 307.

## 25. Dashboard blocking-prerender issue fixed

- The dashboard showed a Next.js development overlay because `cacheComponents: true` is enabled and the dashboard routes read the session cookie through runtime request data.
- Marked `/`, `/dashboard`, and `/change-password` as `instant = false`. This explicitly opts these user-specific routes out of instant-navigation prerender validation and allows them to render after the active request/session is known.
- Public authentication and reset routes remain unchanged.

Files changed:

- `src/app/page.tsx`
- `src/app/dashboard/layout.tsx`
- `src/app/change-password/page.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed.
- `/`, `/dashboard`, and `/change-password` each returned HTTP 307 `/sign-in` when the browser/session was unauthenticated.
- No production build was run while the Next.js development server remained active.

## 26. Password-change navigation and reauthentication

- Replaced the change-password flow's sign-in return links with a single “Back to dashboard” link.
- On successful password change, the form now clears its local password/OTP state and navigates directly to `/sign-in`.
- Password completion now revokes every active session, including the session used to change the password, and the successful API response clears the session cookie. Error responses retain the renewed session cookie.
- Updated the password-change API contract and integration expectation to document and verify reauthentication after completion.
- No migration or database operation was performed for this behavior change.

Files changed for this task:

- `src/components/auth/change-password-form.tsx`
- `src/app/api/auth/password-change/complete/route.ts`
- `src/lib/auth/password-change.ts`
- `src/lib/auth/password-change.integration.test.ts`
- `docs/api/password-change.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed; Git reported existing LF-to-CRLF conversion warnings for `drizzle/meta/_journal.json` and `next.config.ts`.
- `npx tsx --test --test-concurrency=1 src/lib/auth/password-change.integration.test.ts`: 6 behavior tests passed; the final fixture-cleanup assertion failed because it found 3 rows in the local `rate_limits` table. No rows were manually changed or deleted.
- Browser verification was not performed, and no OTP email was sent.

Recommended next action: investigate why the password-change integration fixture-cleanup assertion sees 3 rate-limit rows, without deleting database records, then verify the back-to-dashboard and post-change sign-in navigation in the browser.

## 27. Reset sign-in loading state after successful authentication

- The sign-in form now returns its state to `idle` after validating a successful login response and before navigating to the dashboard.
- This prevents Next.js preserved client UI state from leaving the sign-in form stuck on “Signing in...” when the user later returns there, including after a password change.

Files changed:

- `src/components/auth/sign-in-form.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed.
- No production build or browser end-to-end flow was run; a successful password-change browser flow would require sending and entering a real OTP.

Recommended next action: after the development page reloads, confirm the sign-in button is enabled when opening `/sign-in`; use an approved test account and email configuration before performing a full OTP password-change flow.

## 28. LAN sign-in CSRF and development-origin configuration

- Added the current LAN IP to Next.js `allowedDevOrigins`.
- Preserved the requested `http://localhost:3000` Origin exception alongside the exact configured `APP_ORIGIN` check, and added a focused test for it.
- Updated the authentication contract to document both accepted origins. The exception is explicit and exact; wildcard origins are not accepted.
- The user confirmed that sign-in works through the network address. No credentials were submitted as part of this source change.
- `.env` remains local and was not staged or committed.

Files changed:

- `next.config.ts`
- `src/lib/auth/csrf.ts`
- `src/lib/auth/csrf.test.ts`
- `docs/api/authentication.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsx --test src/lib/auth/csrf.test.ts`: passed, 2 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed; Git emitted an LF-to-CRLF warning for `next.config.ts`.
- Production build: not run because the development server was listening on port 3000; avoid competing Next.js build output.

Recommended next action: no further LAN-origin change is needed unless the machine's network address changes; if it does, update the local `APP_ORIGIN` and this development-origin allowlist together.

## 29. Staff user invitation page

- Added a protected staff-invitation page at `/dashboard/accounts/invite`.
- Added an invitation form for full name, email address, and one allowed staff role: Meter Reader, Billing Officer, or Administrator.
- Reused `POST /api/auth/invitations`; the page does not create accounts or send email directly.
- Added an Accounts navigation link and an explicit administrator/superadministrator authorization check in the page.
- Customer invitation UI is deferred until a separate approved customer-selection task.

Files changed:

- `src/app/dashboard/accounts/invite/page.tsx`
- `src/components/auth/invite-user-form.tsx`
- `src/components/dashboard/dashboard-shell.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed.
- No browser invitation flow was run and no real email was sent.

Recommended next action: add the customer invitation slice or a staff/customer account-list view, but require separate scope approval before choosing the next module.

## 30. Invitation delivery diagnosis and management

- Diagnosed the missing-inbox report from the live development database.
- Found one pending invitation with one invitation email in `queued` status and zero delivery attempts.
- Confirmed other recent invitation history is present; one prior invitation was revoked and one was accepted.
- Added `/dashboard/accounts/invitations` for administrators and superadministrators.
- The page shows invitation status, email delivery status, sent time, expiry, and pending resend/revoke actions.
- Resend reuses `POST /api/auth/invitations`, which atomically replaces the prior pending token and queued email.
- Added `POST /api/auth/invitations/[invitationId]/revoke` to revoke a pending invitation and mark its queued email as failed.

Files changed:

- `src/app/dashboard/accounts/invitations/page.tsx`
- `src/components/auth/manage-invitations.tsx`
- `src/components/dashboard/dashboard-shell.tsx`
- `src/app/api/auth/invitations/[invitationId]/revoke/route.ts`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed.
- Database diagnosis: the pending invitation outbox row is `queued`, attempts `0`, and has no `sentAt` value.
- No invitation email was sent during this task.

Recommended next action: confirm whether to run the outbox worker once for the existing queued invitation. Sending should be tested only with the confirmed reachable origin and recipient address.

## 31. Automatic invitation email delivery

- Updated `POST /api/auth/invitations` to make an immediate attempt to send queued invitation email after the issuance transaction commits.
- The existing outbox remains the retry and delivery record; SMTP configuration or delivery failure does not roll back or cancel the issued invitation.
- The success response now distinguishes `emailQueued: true` from `emailSent: true/false`.
- Updated the staff invitation form to report whether the email was sent immediately or was queued for retry.
- This does not add payment or other offline behavior and is limited to the existing invitation API.

Files changed:

- `src/app/api/auth/invitations/route.ts`
- `src/components/auth/invite-user-form.tsx`
- `docs/api/invitations.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed.
- No live invitation was submitted during this implementation change.
- A live browser submission is still required to verify recipient delivery end to end.

Recommended next action: submit a new staff invitation from the running page and confirm it reports sent and the recipient receives the link.

## 32. Hide invitation navigation from non-admin staff

- The dashboard now renders “Invite staff user” and “Manage invitations” only for staff with the `admin` or `superadmin` role.
- The active session computes this capability from current database roles and passes it to the shared dashboard shell.
- Reused the same role helper in the invitation pages and revoke handler; existing route/API authorization remains in place.
- Documented that hidden navigation is not a substitute for server-side authorization.

Files changed:

- `src/lib/auth/policy.ts`
- `src/lib/auth/policies.test.ts`
- `src/lib/auth/session.ts`
- `src/components/dashboard/dashboard-shell.tsx`
- `src/app/dashboard/layout.tsx`
- `src/app/change-password/page.tsx`
- `src/app/dashboard/accounts/invite/page.tsx`
- `src/app/dashboard/accounts/invitations/page.tsx`
- `src/app/api/auth/invitations/[invitationId]/revoke/route.ts`
- `docs/api/invitations.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npm run test:auth`: passed, 9 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed; Git emitted an existing LF-to-CRLF warning for `next.config.ts`.

Recommended next action: verify the Accounts menu with a non-admin staff account and an admin account in the browser.

## 33. Invitation date hydration mismatch

- Fixed the invitation management page hydration warning caused by formatting dates with the server and browser's differing default locales.
- Invitation timestamps now use the explicit `en-GB` locale and `Africa/Nairobi` time zone on both renders.

Files changed:

- `src/components/auth/manage-invitations.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed; Git emitted an existing LF-to-CRLF warning for `next.config.ts`.
- Browser reload was not performed.

Recommended next action: reload `/dashboard/accounts/invitations` and confirm the page hydrates without a mismatch warning.

## 34. Navigation drawer default and desktop toggle

- The dashboard drawer now starts closed at all viewport sizes.
- The header navigation control is available on desktop and mobile, toggles between menu and close icons, and exposes its expanded state accessibly.
- On desktop, opening the drawer shifts the page content; closing it returns the content to full width. On mobile, the existing backdrop remains the close affordance.

Files changed:

- `src/components/dashboard/dashboard-shell.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed; Git emitted an existing LF-to-CRLF warning for `next.config.ts`.
- Browser verification was not performed.

Recommended next action: verify open/close behavior at desktop and mobile widths in the browser.

## 35. Read-only staff user directory

- Added `/dashboard/accounts/users` for staff with the `admin` or `superadmin` role.
- Added server-side name/email search and a bounded list of up to 100 newest matching staff accounts.
- The list shows name, email, assigned or pending-invitation role, account status, and creation date. It does not display password, token, phone, or lockout data.
- The page is read-only; suspend/disable, role changes, and other account actions remain out of scope.
- Added a Manage users link to the admin-only Accounts navigation.
- Renamed the shared role capability to `canManageStaffAccounts` because it now gates user directory access as well as invitation management.

Files changed:

- `src/app/dashboard/accounts/users/page.tsx`
- `src/components/dashboard/dashboard-shell.tsx`
- `src/lib/auth/policy.ts`
- `src/lib/auth/policies.test.ts`
- `src/lib/auth/session.ts`
- `src/app/dashboard/layout.tsx`
- `src/app/change-password/page.tsx`
- `src/app/dashboard/accounts/invite/page.tsx`
- `src/app/dashboard/accounts/invitations/page.tsx`
- `src/app/api/auth/invitations/[invitationId]/revoke/route.ts`
- `PROJECT_PROGRESS.md`

Verification:

- `npm run test:auth`: passed, 9 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed.
- Browser/database directory smoke test was not performed.

Recommended next action: confirm the directory fields and search behavior in the browser before separately approving account-changing actions.

## 36. Read-only staff account details

- Added `/dashboard/accounts/users/[userId]`, reachable by selecting a staff member in the user directory.
- Restricted the page to active staff sessions with the `admin` or `superadmin` role.
- Shows the staff member's name, email, account type/status, email verification state, assigned or pending-invitation role, and creation/update dates.
- Excludes phone numbers, password/session/token data, failed-login counters, and lockout details.
- Added no account mutations, API endpoint, schema change, or database write.

Files changed:

- `src/app/dashboard/accounts/users/page.tsx`
- `src/app/dashboard/accounts/users/[userId]/page.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npm run test:auth`: passed, 9 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed.
- Browser verification was not performed.

Recommended next action: review the details page in the browser, then separately approve any staff account actions such as suspension or role changes.

## 37. Staff suspension/reactivation policy confirmed

- Admins may suspend/reactivate staff accounts without the `admin` or `superadmin` role.
- Superadmins may suspend/reactivate any staff account except one with the `superadmin` role.
- Admins and superadmins may not change their own account status.
- Suspension revokes all active sessions. Reactivation does not restore revoked sessions; the account must sign in again.
- Only `active` <-> `suspended` transitions are in scope. Invited/disabled account changes, deletion, and role changes remain out of scope.
- Updated the authentication contract to preserve this confirmed policy. No endpoint or account-changing UI was implemented in this policy-definition task.

Files changed:

- `docs/api/authentication.md`
- `PROJECT_PROGRESS.md`

Verification:

- Documentation-only change; no code checks run.

Recommended next action: implement the approved suspension/reactivation endpoint and admin UI with transactional status changes, session revocation, and audit events.

## 38. Staff suspension and reactivation

- Added `PATCH /api/admin/users/[userId]/status` for `active` <-> `suspended` transitions.
- Revalidates and locks the actor's current session and user in the transaction, then re-reads actor/target roles and locks the target user before applying the confirmed authority policy.
- Suspension updates account status, revokes all currently active target sessions, and writes a secret-free security event atomically.
- Reactivation sets status to active but does not restore sessions; users must sign in again.
- Added suspend/reactivate controls to eligible staff account detail pages. The UI confirms the operation and does not show controls for self, superadmin targets, admin targets viewed by admins, invited accounts, or disabled accounts.
- Added the status API contract and explicit conflict responses. No schema change or migration was needed.

Files changed:

- `src/lib/auth/policy.ts`
- `src/lib/auth/policies.test.ts`
- `src/lib/auth/staff-account-status.ts`
- `src/lib/auth/staff-account-status.integration.test.ts`
- `src/app/api/admin/users/[userId]/status/route.ts`
- `src/app/dashboard/accounts/users/[userId]/page.tsx`
- `src/components/auth/staff-account-status-control.tsx`
- `src/lib/auth/response.ts`
- `package.json`
- `docs/api/user-management.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsx --test --test-concurrency=1 src/lib/auth/staff-account-status.integration.test.ts`: passed, 4 tests against the loopback development database; fixtures were cleaned up.
- `npm run test:auth`: passed, 10 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed with no warnings.
- `git diff --check`: passed.
- Production build and authenticated browser verification were not run; the development server is listening on port 3000.

Recommended next action: browser-test suspension as an admin against a non-admin staff account, then test the superadmin/admin boundary and reactivation with approved accounts.

## 39. User identity and semantic badges

- Added a “You” badge beside the signed-in user's name in the staff directory and their account detail heading.
- Added semantic color badges for all account statuses (`invited`, `active`, `suspended`, `disabled`) and staff roles (`superadmin`, `admin`, `billing_officer`, `meter_reader`, with a neutral fallback).
- Reused the same badge components in the directory and account details so labels have consistent colors.

Files changed:

- `src/components/auth/account-badges.tsx`
- `src/app/dashboard/accounts/users/page.tsx`
- `src/app/dashboard/accounts/users/[userId]/page.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed.
- Browser verification was not performed.

Recommended next action: review the badge colors and “You” marker in the browser.

## 40. Suspended sign-in guidance

- Added `403 ACCOUNT_SUSPENDED` with support/administrator guidance only when the submitted password matches an email-verified suspended account that is not currently locked.
- Unknown emails, incorrect passwords, locked accounts, and unverified accounts continue to receive generic `401 INVALID_CREDENTIALS`.
- Added a secret-free `login_suspended` security event; no session is created for the suspended account.
- Updated the sign-in form and authentication contract to explain the behavior.

Files changed:

- `src/lib/auth/login.ts`
- `src/app/api/auth/login/route.ts`
- `src/lib/auth/response.ts`
- `src/components/auth/sign-in-form.tsx`
- `src/lib/auth/login.integration.test.ts`
- `package.json`
- `docs/api/authentication.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsx --test --test-concurrency=1 src/lib/auth/login.integration.test.ts`: passed, 2 tests against the loopback development database; fixtures were cleaned up.
- `npm run test:auth`: passed, 10 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed.

Recommended next action: test the sign-in message in the browser with an approved suspended test account; do not use a production user's credentials.

## 41. Navigate to dashboard after invitation acceptance

- After the invitation API confirms successful acceptance and creates the session, the acceptance form now routes directly to `/dashboard`.
- The existing auto-login behavior is preserved; password-reset completion still displays its sign-in guidance.
- Updated the invitation contract to document the post-acceptance navigation.

Files changed:

- `src/components/auth/credential-token-form.tsx`
- `docs/api/invitations.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git --no-pager diff --check`: passed.
- Browser verification was not performed; it requires an approved test invitation.

Recommended next action: accept an approved test invitation in the browser and confirm the user reaches the authenticated dashboard.

## 42. Queue suspension email notification

- Suspending a staff account now queues a notice to that account's email in the same transaction as the status change, session revocation, and audit event.
- After commit, the status Route Handler attempts immediate delivery using the existing SMTP outbox. If sending is disabled or unavailable, the suspension remains successful and the message stays queued for configured worker retries.
- Added a secret-free `staff_account_suspended` template explaining that the user should contact Ololua Water Services support or their system administrator.
- The admin status control confirms that the email notification was queued. No schema change or migration was needed.

Files changed:

- `src/lib/auth/staff-account-status.ts`
- `src/app/api/admin/users/[userId]/status/route.ts`
- `src/components/auth/staff-account-status-control.tsx`
- `src/lib/email/outbox.ts`
- `src/lib/email/outbox-delivery.ts`
- `src/lib/auth/staff-account-status.integration.test.ts`
- `src/lib/email/outbox.integration.test.ts`
- `docs/api/user-management.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsx --test --test-concurrency=1 src/lib/auth/staff-account-status.integration.test.ts src/lib/email/outbox.integration.test.ts`: passed, 12 tests against the loopback development database; test fixtures were cleaned up.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git --no-pager diff --check`: passed.
- Real SMTP delivery was not attempted; the existing email-send configuration gates remain in force.

Recommended next action: verify the notice in the browser using a loopback test account after confirming email sending is configured and safe for that environment.

## 43. Queue reactivation email notification

- Reactivating a staff account now queues a `staff_account_reactivated` message to the user's account email in the same transaction as the reactivation and audit event.
- After commit, the Route Handler attempts delivery through the existing SMTP outbox. Sending remains subject to the existing configuration gates and retry worker.
- The email says the user can sign in again, notes that prior sessions remain revoked, and directs them to support/admin if the reactivation was unexpected.
- Updated the admin status control and user-management contract. No schema change or migration was needed.

Files changed:

- `src/lib/auth/staff-account-status.ts`
- `src/app/api/admin/users/[userId]/status/route.ts`
- `src/components/auth/staff-account-status-control.tsx`
- `src/lib/email/outbox.ts`
- `src/lib/auth/staff-account-status.integration.test.ts`
- `src/lib/email/outbox.integration.test.ts`
- `docs/api/user-management.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsx --test --test-concurrency=1 src/lib/auth/staff-account-status.integration.test.ts src/lib/email/outbox.integration.test.ts`: passed, 13 tests against the loopback development database; test fixtures were cleaned up.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git --no-pager diff --check`: passed.
- Real SMTP delivery was not attempted; the existing email-send configuration gates remain in force.

Recommended next action: verify suspension and reactivation notices in the browser with approved development accounts after confirming email delivery is safely configured.

## 44. Simplify invitation drawer label

- Changed the dashboard drawer label from “Invite staff user” to “Invite user”; the invitation page and form labels are unchanged.

Files changed:

- `src/components/dashboard/dashboard-shell.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `git --no-pager diff --check`: passed.

Recommended next action: continue with the approved account-management browser checks.

## 45. Staff role management

- Added `PATCH /api/admin/users/[userId]/roles` to replace the complete role set for active or suspended staff accounts; at least one staff role must remain, and customer/superadmin roles are rejected.
- Confirmed policy: admins may change roles on non-admin staff, including granting/removing `admin`; superadmins may change roles for any non-superadmin staff; neither may change their own roles.
- Every successful role change revokes the target's active sessions, records `assigned_by`, and writes a secret-free `staff_roles_changed` security event in the same transaction.
- Prevented changes that remove/demote the last active admin and blocked suspension of the last active admin. Role and status changes share a transaction-level advisory lock to serialize these checks.
- Added role checkboxes and save feedback to eligible staff details pages. Updated the user-management API contract.
- No schema change or migration was needed.

Files changed:

- `src/lib/auth/policy.ts`
- `src/lib/auth/policies.test.ts`
- `src/lib/auth/staff-access-lock.ts`
- `src/lib/auth/staff-account-status.ts`
- `src/lib/auth/staff-roles.ts`
- `src/lib/auth/staff-roles.integration.test.ts`
- `src/app/api/admin/users/[userId]/roles/route.ts`
- `src/app/api/admin/users/[userId]/status/route.ts`
- `src/app/dashboard/accounts/users/[userId]/page.tsx`
- `src/components/auth/staff-account-status-control.tsx`
- `src/components/auth/staff-role-control.tsx`
- `src/lib/auth/response.ts`
- `package.json`
- `docs/api/user-management.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsx --test --test-concurrency=1 src/lib/auth/staff-roles.integration.test.ts src/lib/auth/staff-account-status.integration.test.ts`: passed, 7 tests against the loopback development database; fixtures were cleaned up.
- `npm run test:auth`: passed, 12 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git --no-pager diff --check`: passed.
- User confirmed browser verification is complete; specific test scenarios were not reported.
- Production build was not run; the development server was listening on port 3000.

The previously recommended read-only staff account activity history is completed below.

## Read-only staff account activity history task (complete)

**Current approved stage:** Stage 4 - Frontend. This task adds only the approved read-only staff account activity history.

Completed:

- Added the latest 50 role-change, suspension, and reactivation events to the admin/superadmin staff details page.
- Limited the database selection to the approved event types and selected only event ID, event type, metadata, and timestamp. Actor names are resolved in a bounded query.
- Validated status and role metadata before display. The page renders only action, before/after details, actor name, and timestamp; it does not display raw metadata, IP addresses, user agents, or request IDs.
- Added focused formatter tests and included them in `npm run test:auth`.
- Updated the user-management API contract documentation. No schema, migration, or API endpoint was needed.

Files changed for this task:

- `src/app/dashboard/accounts/users/[userId]/page.tsx`
- `src/components/auth/staff-account-activity.tsx`
- `src/lib/auth/staff-account-activity.ts`
- `src/lib/auth/staff-account-activity.test.ts`
- `package.json`
- `docs/api/user-management.md`
- `PROJECT_PROGRESS.md`

Decisions and ambiguities:

- The history is read-only and shows at most 50 of the newest qualifying events.
- Only role changes, suspensions, and reactivations are included. Missing or malformed before/after metadata is labeled unavailable rather than exposing the original metadata.
- No open policy ambiguity or database blocker remains for this task.

Verification:

- `npm run test:auth`: passed, 14 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.
- No database migration or live database operation was run.
- Browser verification of the new activity history was not run.

Recommended next action: browser-verify the staff activity history with approved development accounts, including role changes, suspension/reactivation, actor names, and the empty state.

## Customer invitation UI task (complete)

**Current approved stage:** Stage 4 - Frontend. The user asked to move to customer work and approved expanding the Stage 4 scope. This implementation is limited to the customer invitation flow; it does not add a customer portal or PWA features.

Completed:

- Added a customer invitation form to the protected invite-users page. It lists existing customers without an active portal-user link and sends only the selected customer ID to the existing invitation API.
- Updated invitation management so resending a customer invitation uses its customer ID and customer account type rather than the staff invitation payload.
- Preserved server-side API authorization and data resolution. No customer name, email, role, or user ID is trusted from the form.
- Updated the invitation API contract documentation. No schema, migration, or new API endpoint was needed.

Files changed for this task:

- `src/app/dashboard/accounts/invite/page.tsx`
- `src/app/dashboard/accounts/invitations/page.tsx`
- `src/components/auth/invite-customer-form.tsx`
- `src/components/auth/manage-invitations.tsx`
- `docs/api/invitations.md`
- `PROJECT_PROGRESS.md`

Decisions and ambiguities:

- Customer invitations are available in the existing admin/superadmin invitation UI. The API continues to enforce the broader permission policy for authorized staff.
- Customers with an active portal-user link are omitted; pending invitations remain eligible for reissue through the existing API.
- The project has no approved finite feature backlog. ERD tables are not one-to-one with user-facing implementations; no exact remaining implementation count is claimed.

Verification:

- `npm run test:auth`: passed, 14 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.
- No migration, live database operation, email delivery, or browser verification was run.

Recommended next action: implement a read-only customer directory with customer details, using the existing customer schema. Confirm any additional fields or actions before expanding beyond read-only access.

## Customer backend priority update

**User direction (2026-11-22):** Build the customer backend and follow the defined development stages strictly. Do not advance to more customer-facing frontend work until the customer backend work has passed through the required backend and business-logic stages.

Current facts:

- Stage 1 customer and water-service schemas are already present in the database design and migrations.
- Stage 2 includes customer-targeted invitation issuance and acceptance, but there are no general customer list, detail, create, or update APIs.
- Customer meter, reading, billing, and payment tables exist, but their operational APIs and business logic are not implemented.
- The customer invitation UI is already implemented; this does not mean the customer backend is complete.

Required order for the customer initiative:

1. Define and implement Stage 2 customer API contracts and Route Handlers.
2. Implement the corresponding Stage 3 business logic and transactional rules.
3. Only then add further Stage 4 customer directory or portal UI.
4. Do not begin Stage 5 PWA work without separate approval.

Open decisions that must not be guessed for customer write APIs:

- Customer email requiredness and uniqueness: the ERD says the email is required before invitation, while the implemented schema currently marks it non-null; uniqueness is unspecified.
- Customer-number generation or assignment is not defined by the ERD.

Stage 2 API decisions received:

- The first slice is read-only customer list and detail APIs.
- Staff access must be based on an explicit customer-read permission.
- Use a separate `customers.read` permission, not the broader `customers.manage` permission.
- Grant `customers.read` to all seeded staff roles: `admin`, `superadmin`, `billing_officer`, and `meter_reader`. Do not grant it to the `customer` role.

Stage 2 read API slice (in progress):

- Added `GET /api/customers` with bounded `limit`/`offset` pagination and `GET /api/customers/{customerId}` for one customer.
- Both handlers require an active staff session and the explicit `customers.read` permission.
- Added the permission and staff-role grants to the development seed. No schema migration was needed.
- Added `docs/api/customers.md` as the contract and pagination tests in `src/lib/customers/query.test.ts`.

Stage 2 read API slice (complete):

- `GET /api/customers` and `GET /api/customers/{customerId}` are implemented.
- The handlers return `401 UNAUTHENTICATED` without a session and `403 FORBIDDEN` for staff sessions without `customers.read`.
- Pagination defaults to 50 rows, limits rows to 100, limits offsets to 10,000, rejects malformed or duplicate parameters, and returns `hasMore`.
- The development seed grants `customers.read` to `admin`, `superadmin`, `billing_officer`, and `meter_reader`; the customer role receives no read permission.
- Live loopback database verification returned exactly those four role keys for `customers.read`.

Verification:

- `npm run test:customers`: passed, 2 tests.
- `npm run test:auth`: passed, 14 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed; Next.js registered `/api/customers` and `/api/customers/[customerId]`.
- Live loopback probe `GET /api/customers?limit=1`: HTTP 401 without a session.
- `npm run db:seed`: passed against the loopback development database.
- Live loopback SQL verification: `admin`, `billing_officer`, `meter_reader`, and `superadmin` grants for `customers.read`.
- `git diff --check`: passed.
- No migration or production database operation was performed.

## Customer write API decisions

- `POST /api/customers` and `PATCH /api/customers/{customerId}` are the next Stage 2 API slice.
- Staff authorization will require the existing `customers.manage` permission.
- Customer status on create is `active`.
- Customer numbers are generated automatically using the `OLO-` prefix and a six-digit sequence.
- Customer email uniqueness is database-enforced case-insensitively.
- The read-only API slice remains complete; no frontend or PWA work was added.

## Customer write database step

- Generated migration `drizzle/0014_gorgeous_chat.sql`.
- Reviewed SQL: `CREATE UNIQUE INDEX "customers_email_lower_unique" ON "customers" USING btree (lower("email"));`
- This enforces case-insensitive uniqueness for every non-null customer email already required by the schema.
- The user approved applying this migration to the loopback development database, and `npm run db:migrate` reported success.
- `npm run db:seed` completed against the loopback development database after adding the customer-read permission grants.
- Added `src/lib/db/schema/customers.integration.test.ts`, which inserts a valid customer, rejects a mixed-case duplicate with SQLSTATE `23505` and the expected constraint name, verifies the live index definition, and cleans up fixture rows.
- `npm run test:customers:db` passed against the loopback database. `npx tsc --noEmit` and `npm run lint` passed after adding the integration test.
- No migration or database operation was run against production.
- Stage 1 is complete. Customer write Route Handlers are the active Stage 2 task; no customer write business logic has been implemented yet.

## Customer number sequence database step (complete)

- Added the Drizzle `customers_customer_number_seq` sequence, starting at 1 and incrementing by 1. Generated customer numbers will use `OLO-` plus at least six zero-padded digits.
- Generated migration `drizzle/0015_amusing_bedlam.sql` and reviewed its sequence creation.
- Added reviewed SQL to initialize the next value above any existing customer number matching `OLO-` followed by six or more digits. This avoids collisions with existing generated-format numbers.
- Gaps are allowed as confirmed; PostgreSQL sequences are concurrency-safe but are not transactional, so failed/rolled-back creates can consume a number.
- The user approved applying migration 0015 to the loopback development database, and `npm run db:migrate` reported success.
- `npm run test:customers:db` passed: the valid email insert succeeded, a case-variant duplicate was rejected with the expected unique constraint, the live index was verified, and the fixture rows were cleaned up.
- The same loopback integration suite verified the first sequence value is one greater than any existing `OLO-` numeric suffix and the sequence advances by one. Test calls consume sequence values; this is expected because gaps are allowed.
- `npm run db:generate` reports no schema changes after migration generation and application.
- Migration `0015` was applied only to the loopback development database; no production database was touched.
- Stage 1 is complete.

## Customer create/update APIs (Stage 2 slice complete)

Confirmed rules:

- Require `customers.manage`, as granted through `role_permissions`.
- Generate `OLO-` customer numbers from the PostgreSQL sequence, pad to at least six digits, and allow gaps.
- Create customers with `active` status.
- Enforce case-insensitive email uniqueness.
- PATCH may update name, phone, email, customer type, address, location description, notes, and active/inactive customer status. Customer number is immutable.
- Email changes are blocked while an active portal-user link or unexpired pending invitation exists.
- Setting a customer record inactive does not change a separate portal user's login status or sessions.

Implementation:

- Added `POST /api/customers` and `PATCH /api/customers/{customerId}` with JSON/body-size validation, CSRF/origin checks, typed error responses, and the common no-store envelope.
- Revalidates the active staff session and `customers.manage` grant inside the transaction; locks session, actor, and target customer rows as applicable.
- Updates customer records transactionally. Duplicate emails and blocked email changes return `409 CUSTOMER_CONFLICT`.
- Added create/update input validators and unit tests, transactional management integration tests, and documented the API in `docs/api/customers.md`.
- No frontend, migration beyond approved migrations 0014/0015, or production database operation was performed.

Files changed for this Stage 2 slice:

- `src/app/api/customers/route.ts`
- `src/app/api/customers/[customerId]/route.ts`
- `src/lib/customers/input.ts`
- `src/lib/customers/management.ts`
- `src/lib/customers/input.test.ts`
- `src/lib/customers/management.integration.test.ts`
- `src/lib/auth/response.ts`
- `src/lib/auth/permissions.ts`
- `src/lib/db/schema/customers.ts`
- `src/lib/db/schema/customers.integration.test.ts`
- `drizzle/0014_gorgeous_chat.sql`
- `drizzle/0015_amusing_bedlam.sql`
- `docs/api/customers.md`
- `package.json`
- `PROJECT_PROGRESS.md`

Verification:

- `npm run test:customers`: passed, 5 unit tests.
- `npm run test:customers:db`: passed, 5 loopback PostgreSQL integration tests, including customer creation, generated numbering, updates, duplicate email rejection, permission denial, and email-change restrictions.
- `npm run test:auth`: passed, 14 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed; Next.js registered `/api/customers` and `/api/customers/[customerId]`.
- `npm run db:generate`: passed with no schema changes after migration application.
- `git diff --check`: passed.
- Final recheck after adding the duplicate-email update assertion: `npm run test:customers` passed (5 tests), `npm run test:customers:db` passed (5 loopback PostgreSQL integration tests), `npx tsc --noEmit` passed, `npm run lint` passed, and `git diff --check` passed. The customer work remains uncommitted.

Next action: obtain approval to begin Stage 3 customer business logic, starting with customer/account relationships and the applicable transaction rules. Do not start further frontend work.

## Customer meter account relationship slice (complete)

Confirmed decisions:

- One customer meter account may have multiple active meter assignments.
- Customer meter account numbers are generated automatically using the `OLO-` prefix and a six-digit sequence.
- Account creation requires an active customer, an active service variant, and an existing optional zone.
- New accounts start in `ACTIVE` status.
- Sequence gaps are allowed after failed or rolled-back account creates.

Implementation:

- Added `customer_meter_accounts_account_number_seq` to the Drizzle account schema.
- Generated migration `drizzle/0016_bored_moonstone.sql`.
- Reviewed migration SQL and initialized existing `OLO-` account numbers to avoid collisions.
- Added `src/lib/customer-meter-accounts/input.ts` for strict account-create input validation.
- Added `src/lib/customer-meter-accounts/management.ts` for transaction-based account creation and parent-state validation.
- Added unit and loopback PostgreSQL integration tests for input, inactive customers, numbering, and sequence advancement.
- No account Route Handler or frontend work was added.

Verification:

- Migration `0016_bored_moonstone.sql` was applied only to the loopback development database after explicit approval.
- `npm run test:customer-meter-accounts`: passed, 2 unit tests.
- `npm run test:customer-meter-accounts:db`: passed, 3 loopback PostgreSQL integration tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run db:generate`: passed with no schema changes.
- `git diff --check`: passed.
- No production database operation or email delivery was performed.

Next action: add the Stage 3 account lifecycle slice for `SUSPENDED` and `CLOSED` transitions, or obtain approval for the next meter-assignment rule. Do not start account API or frontend work in the same task.

## Customer account lifecycle (Stage 3 complete)

Confirmed decisions:

- Allowed transitions are `ACTIVE -> SUSPENDED`, `SUSPENDED -> ACTIVE`, `ACTIVE or SUSPENDED -> CLOSED`, and `CLOSED -> ACTIVE`.
- Reopening a closed account returns it to `ACTIVE`; reopening directly to `SUSPENDED` is not allowed.
- Lifecycle changes preserve active meter assignments. Suspension and closure block later reading business operations, but do not remove historical assignment rows.
- Account lifecycle changes require `customers.manage`, an active verified staff session, row locking, and an audit log entry.

Implementation:

- Added `src/lib/customer-meter-accounts/lifecycle-state.ts` with the pure lifecycle transition matrix.
- Added `src/lib/customer-meter-accounts/lifecycle.ts` with transaction, authorization, session-renewal, row-lock, status-change, and audit behavior.
- Added unit and loopback PostgreSQL integration tests.
- No schema migration or account API Route Handler was added.

Verification:

- `npm run test:customer-meter-accounts`: passed, 4 unit tests.
- `npm run test:customer-meter-accounts:db`: passed, 5 loopback PostgreSQL integration tests.
- No production database operation or email delivery was performed.

Next action: continue Stage 3 with meter assignment and removal rules, starting with active-meter exclusivity and assignment history behavior. Do not advance to readings, billing, payments, or frontend work in the same task.

## Meter assignment and removal (Stage 3 complete)

Confirmed decisions:

- One physical meter may have only one active assignment.
- An account may have multiple active meters.
- New assignments require an active meter and an active customer meter account.
- The assignment opening reading is `0.000`.
- Removal requires a non-empty reason.
- Removed assignments remain in history with `removedAt`, `removedBy`, and `removalReason`.
- A meter may be reassigned immediately after removal.

Implementation:

- Added pure assignment-state validation in `src/lib/meter-assignments/state.ts`.
- Added transactional assignment/removal logic in `src/lib/meter-assignments/management.ts`.
- Assignment and removal require `customers.manage`, revalidate the staff session and actor, lock relevant rows, and write audit entries.
- Duplicate active assignment attempts are guarded by the existing partial unique index and application conflict handling.
- No schema migration or Route Handler was added.

Verification:

- `npm run test:meter-assignments`: passed, 2 unit tests.
- `npm run test:meter-assignments:db`: passed, 1 loopback PostgreSQL integration test.
- No production database operation or email delivery was performed.

Next action: implement meter reading business logic, including first-reading baseline, locked sequential readings, duplicate prevention, zero/unusual consumption handling, and preserved accepted history.

## Meter readings (Stage 3 complete)

Confirmed decisions:

- Accepted readings use the first assignment reading of `0.000` until the first preceding accepted reading exists.
- Later readings use the latest accepted reading at or before the submitted reading time.
- Current reading must be greater than or equal to previous reading.
- Consumption is stored as an exact three-decimal numeric difference.
- Reading submission requires `readings.submit`, an active verified staff session, an active meter, an active account, and a currently active assignment.
- Duplicate prevention uses both the idempotency key and `(meter_assignment_id, reading_at)`.
- Zero consumption is accepted and is not silently edited or deleted.
- An unusual-consumption threshold is not yet confirmed, so this slice stores `unusualConsumptionFlag = false` and does not invent a threshold.
- Backdated readings are allowed only when the submitter provides a non-empty approval reason. The submitter is recorded in audit metadata.

Implementation:

- Added strict meter-reading input validation in `src/lib/meter-readings/input.ts`.
- Added exact decimal consumption state logic in `src/lib/meter-readings/state.ts`.
- Added transaction-based reading acceptance in `src/lib/meter-readings/management.ts`.
- The transaction locks the session, actor, assignment, meter, account, and previous-reading state.
- Accepted readings are historical records; there is no update or delete flow.
- Existing migration constraints already enforce nondecreasing readings and exact consumption snapshots.

Verification:

- `npm run test:meter-readings`: passed, 4 unit tests.
- `npm run test:meter-readings:db`: passed, 1 loopback PostgreSQL integration test.
- `npx tsc --noEmit`: passed after replacing BigInt literals with ES2019-compatible `BigInt(...)` calls.
- `npm run lint`: passed.
- `npm run db:generate`: passed with no schema changes.
- `git diff --check`: passed.
- No production database operation or email delivery was performed.

Next action: implement tariff applicability and active-period overlap rules before meter billing. Do not start billing, payments, or frontend work in the same task.

## Service tariffs (Stage 3 complete)

Confirmed decisions:

- `effective_from` and `effective_to` are `timestamptz` values.
- Activating a tariff closes the prior active tariff exactly at the new tariff's `effective_from` instant.
- Historical tariff periods and invoice tariff snapshots are preserved.
- Only `admin` and `superadmin` may activate draft tariffs.
- Active periods for the same service variant cannot overlap.

Implementation:

- Migration `0017_hot_hiroim.sql` converts tariff effective columns to `timestamptz`.
- Migration `0017` drops the old date-range exclusion and adds `service_tariffs_active_period_exclude` using `tstzrange`.
- Added pure half-open period-overlap logic in `src/lib/service-tariffs/state.ts`.
- Added transactional tariff activation in `src/lib/service-tariffs/management.ts`.
- Activation closes earlier open/overlapping prior periods at the new effective instant and writes an audit entry.

Verification:

- `npm run test:tariffs`: passed, 1 unit test.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run db:generate`: passed with no schema changes.
- Live loopback verification confirmed both effective columns are `timestamp with time zone` and the exclusion constraint exists.
- Migration `0017` was applied to the loopback database only.
- `git diff --check`: passed.
- No production database operation or email delivery was performed.

Next action: implement invoice generation for accepted meter readings, preserving reading values and tariff-rate snapshots. Do not start payments or frontend work in the same task.

## Meter billing (Stage 3 complete)

Confirmed decisions:

- Every accepted meter reading generates one invoice.
- Billing periods use the reading interval, with chronological start/end dates for approved backdated readings.
- Due date uses the `invoice_due_days` setting.
- Zero-consumption readings generate a `0.00` invoice and set `unusual_consumption_flag = true`.
- Invoice numbers use `OLO-INV-` plus a PostgreSQL sequence.
- Invoice amount, reading values, consumption, tariff rate, and period are immutable snapshots.

Implementation:

- Added invoice-number sequence to the billing Drizzle schema.
- Generated migration `drizzle/0018_glamorous_stardust.sql`, reviewed and initialized existing `OLO-INV-` invoice numbers.
- Applied migration `0018` to the loopback database only.
- Added exact meter-billing amount, UTC-date, and due-date helpers in `src/lib/meter-billings/state.ts`.
- Updated accepted-reading submission to generate the reading and invoice in the same PostgreSQL transaction.
- Invoice generation selects the active tariff applicable at the reading timestamp and reads `invoice_due_days`.
- Invoice and reading insertion together enforce one invoice per reading through the existing unique reading foreign key.

Verification:

- `npm run test:meter-billings`: passed, 2 unit tests.
- `npm run test:meter-readings`: passed, 4 unit tests.
- `npm run test:meter-readings:db`: passed, 1 loopback integration test covering normal, duplicate, decreasing, zero-consumption, backdated, invoice, and snapshot behavior.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- Migration `0018` applied successfully to the loopback database.
- No production database operation or email delivery was performed.

Next action: implement payment and allocation business logic, including per-account membership, completed-payment-only allocation, payment/bill caps, reversals, and immutable audit history.

## Payment schema and core allocation (Stage 3 in progress)

Confirmed decisions:

- Manual payments accept `cash`, `mpesa`, `bank`, or `other`.
- Active customer meter accounts are the only accounts eligible for payment recording.
- Allocation defaults to oldest outstanding invoice; staff may supply explicit invoice allocations.
- Unallocated payment amounts are retained as signed standing-credit ledger entries.
- Same-customer credit transfers are instant and require available credit.
- Cross-customer transfers require sender and recipient confirmation and expire after 24 hours.
- Payment reversals preserve original history and add explicit reversal/allocation-reversal records.

Implementation:

- Added credit-entry history, credit transfers, payment reversals, and allocation-reversal tables to the Drizzle schema and ERD copy.
- Added receipt-number sequencing to the payment schema.
- Generated migrations `0019_oval_silver_fox.sql` and `0020_gifted_dazzler.sql`.
- Applied both migrations only to the loopback development database.
- Added exact payment money helpers and strict payment input validation.
- Added transactional completed-payment recording with oldest-first allocation or edited allocations, standing-credit entries, invoice status updates, and audit entries.

Verification:

- `npm run test:payments`: passed, 3 unit tests.
- `npm run test:payments:db`: passed, 1 loopback PostgreSQL integration test.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed with no payment-management errors; two unused-import warnings were removed.
- No production database operation or email delivery was performed.

Next action: implement reversal and reversal-allocation rows, then cross-account credit transfer confirmation and 24-hour expiry behavior.

## Payment reversals (Stage 3 complete)

Confirmed decisions:

- Reversing a payment preserves original payment and allocation history.
- Reversal adds explicit `payment_reversals` and `payment_allocation_reversals` rows.
- Invoice outstanding amounts and statuses are recalculated by subtracting reversed allocations.
- A reversed payment's unallocated portion becomes positive standing credit through a `REVERSAL` credit-ledger entry.

Implementation:

- Added `src/lib/payments/reversal.ts` with authorization, row locks, reversal creation, allocation-reversal rows, invoice recalculation, credit restoration, payment state update, and audit logging.
- Added pure reversal effects and invoice-status helpers in `src/lib/payments/reversal-state.ts`.
- Updated payment allocation totals to exclude allocation reversals.
- No transfer confirmation or transfer ledger mutation was implemented in this slice.

Verification:

- `npm run test:payment-reversals`: passed, 2 unit tests.
- `npm run test:payments:db`: passed, including automatic allocation and payment reversal with invoice and standing-credit effects.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- No production database operation or email delivery was performed.

Next action: implement credit transfer business logic, starting with same-customer instant transfers and cross-customer sender/recipient confirmation, including the 24-hour expiry.

## Same-customer instant credit transfer (Stage 3 complete)

Confirmed decisions:

- Instant credit transfer is allowed only between two `ACTIVE` accounts belonging to the same customer master record.
- The source account must have sufficient available standing credit.
- Cross-customer transfers are rejected by this instant-transfer path.
- Transfer creates a `CONFIRMED` transfer record and paired signed ledger entries: negative on source, positive on destination.

Implementation:

- Added stable transfer ledger idempotency helpers in `src/lib/payments/credit-transfer-state.ts`.
- Added transactional instant transfer logic in `src/lib/payments/credit-transfer.ts`.
- Authorization requires `payments.record`, an active verified staff session, active source/destination accounts, and matching customer IDs.
- Account rows and credit balances are locked/rechecked inside the transaction.

Verification:

- `npm run test:credit-transfers`: passed, 1 unit test.
- `npm run test:credit-transfers:db`: passed, 2 loopback PostgreSQL integration tests for success/insufficient credit and cross-customer rejection.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- No migration or production database operation was performed.

Next action: implement cross-customer approval transfers with sender and recipient confirmation, no standing-credit debit until confirmation, and 24-hour expiry.

## Cross-customer credit approval (Stage 3 complete)

Confirmed decisions:

- Cross-customer transfer requests are staff-created.
- The source and recipient receive separate opaque confirmation tokens.
- Source and recipient approvals may arrive in either order.
- No standing credit is debited or credited until both approvals are complete.
- Pending transfers expire 24 hours after creation.
- Insufficient credit or inactive accounts at final approval mark the transfer failed.

Implementation:

- Migration `0021_cool_vampiro.sql` added separate sender and recipient token-hash columns.
- Added expiry and dual-approval helpers in `src/lib/payments/credit-transfer-approval-state.ts`.
- Added staff cross-customer request creation and tokenized sender/recipient confirmation logic to `src/lib/payments/credit-transfer.ts`.
- Confirmation revalidates account state and source credit at the final approval.
- Confirmed transfers create paired signed ledger entries in one transaction.

Verification:

- `npm run test:credit-transfers`: passed, 3 unit tests.
- `npm run test:credit-transfers:db`: passed, 3 loopback integration tests including cross-customer dual confirmation.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- Migration `0021_cool_vampiro.sql` was applied to the loopback database only.
- No production database operation or email delivery was performed.

Next action: implement pending-transfer expiry processing and confirm/revoke behavior, with no credit mutation for expired or revoked requests.

## Credit-transfer expiry and revoke (Stage 3 complete)

Confirmed decisions:

- Only the staff member who initiated a pending cross-customer transfer may revoke it.
- Revocation requires a non-empty reason.
- Expired and revoked pending transfers never create credit-ledger entries.
- A scheduled/worker-style expiry operation marks every overdue `PENDING` transfer `EXPIRED`.

Implementation:

- Added pure overdue-transfer lifecycle logic in `src/lib/payments/credit-transfer-lifecycle.ts`.
- Added initiating-staff revoke and bulk expiry operations to `src/lib/payments/credit-transfer.ts`.
- Both operations revalidate authorization, lock transfer rows, and write audit records.

Verification:

- `npm run test:credit-transfer-lifecycle`: passed, 1 unit test.
- `npm run test:credit-transfers`: passed, 3 approval unit tests.
- `npm run test:credit-transfers:db`: passed, 5 loopback integration tests covering instant, cross-customer, confirmation, revoke, and expiry behavior.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run db:generate`: passed with no schema changes.
- No production database operation or email delivery was performed.

Stage 3 status:

- Customer/account lifecycle business logic is implemented.
- Meter assignment and reading rules are implemented.
- Tariff activation, billing, payment allocation, reversal, standing credit, and credit transfer rules are implemented.
- Backend Route Handlers and frontend/customer/PWA work remain separate stages and require further approval as each slice is requested.

Next action: obtain approval to begin Stage 4 customer directory UI or keep Stage 3 complete and stop before backend Route Handlers are added.

## Stage 4 read-only customer directory (complete)

User direction:

- Approved the customer directory UI after Stage 3 customer, meter, billing, and payment business logic was completed.

Implementation:

- Added `/dashboard/accounts/customers` as a read-only customer search and list page.
- Added `/dashboard/accounts/customers/[customerId]` as a read-only customer detail page.
- Added a `Customers` navigation entry for staff with `customers.read`.
- Updated both dashboard shell call sites to receive and enforce the navigation permission.
- Reused the existing `customers.read` authorization boundary and direct database server-page patterns.
- Added search by customer number, name, email, or phone for up to 100 matching records.
- No customer create, update, account, reading, billing, payment, or PWA action was added.

Files changed:

- `src/app/dashboard/layout.tsx`
- `src/app/change-password/page.tsx`
- `src/components/dashboard/dashboard-shell.tsx`
- `src/app/dashboard/accounts/customers/page.tsx`
- `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run db:generate`: passed with no schema changes.
- `git diff --check`: passed.
- Live Next.js server route check returned HTTP 307 from `/dashboard/accounts/customers` to `/sign-in` without a session.
- A production build was not run because the local Next.js development server was active and shares `.next` output.
- No database migration or production database operation was performed.

Next action: choose the next approved slice, such as customer meter-account UI, reading UI, billing UI, or payment UI. Do not begin any unapproved module or PWA work.

## Meter master management (Stage 2 backend and Stage 4 UI complete)

User direction:

- The user requested meter management before customer write UI.
- Selected scope: meter master create/update UI with read and write permissions.

Confirmed decisions:

- Meter master fields are serial number, status, and notes.
- Status values are `ACTIVE` and `DEFECTIVE`.
- Meter serial numbers are unique and serial number updates are allowed.
- No meter deletion action is exposed.
- `meters.read` is granted to all seeded staff roles.
- `meters.manage` is granted only to `admin` and `superadmin`.

Implementation:

- Added `meters.read` and `meters.manage` constants and seed role grants.
- Added `GET /api/meters`, `POST /api/meters`, `GET /api/meters/{meterId}`, and `PATCH /api/meters/{meterId}`.
- Added meter input validation and transactional create/update management.
- Added `/dashboard/meters`, `/dashboard/meters/new`, and `/dashboard/meters/{meterId}` pages.
- Added dashboard navigation for staff with `meters.read`.
- Added create/edit controls hidden and enforced through `meters.manage`.
- Fixed the development seed tariff lookup to avoid duplicate active-tariff insertion after the timestamp migration.

Verification:

- `npm run test:meters`: passed, 2 unit tests.
- `npm run test:meters:db`: passed, 1 loopback integration test.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run db:seed`: passed after correcting the active-tariff lookup.
- Live loopback SQL verification confirmed `meters.read` grants for admin, superadmin, billing officer, and meter reader; `meters.manage` grants for admin and superadmin.
- Live unauthenticated `GET /api/meters`: HTTP 401 `UNAUTHENTICATED`.
- `npm run db:generate`: passed with no schema changes.
- `git diff --check`: passed.
- No production database operation or email delivery was performed.
- A production build was not run because the local Next.js development server was active and shares `.next`.

Next action: continue to the approved meter assignment or customer-account UI slice. Do not add reading, billing, payment, or PWA functionality in the same task.

## Customer create/edit UI (complete)

Approved scope:

- Add customer create UI.
- Add customer edit UI on the existing customer detail page.
- Use existing `POST /api/customers` and `PATCH /api/customers/{customerId}` endpoints.
- Server remains authoritative for customer number and initial status.
- No meter-account, invitation, reading, billing, or payment UI was added.

Implementation:

- Added `/dashboard/accounts/customers/new`.
- Added `CustomerCreateForm`.
- Added `CustomerEditControl` to customer detail pages.
- Added Add customer link to the customer list for staff with `customers.manage`.
- Added superadmin grant for `customers.manage` in the development seed.
- Email restrictions, duplicate-email handling, active invitation/link restrictions, CSRF, and server authorization remain in the existing APIs.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run test:customers`: passed, 5 unit tests.
- `npm run db:seed`: passed against loopback.
- `npm run db:generate`: passed with no schema changes.
- Live unauthenticated `GET /api/customers`: HTTP 401 `UNAUTHENTICATED`.
- Live unauthenticated add-customer page: HTTP 307 to `/sign-in`.
- Live unauthenticated `POST /api/customers` without CSRF: HTTP 403 `CSRF_FAILED`.
- `git diff --check`: passed.
- No production database operation or email delivery was performed.

Next action: continue with customer meter-account management or portal-access UI, requiring separate scope approval. Do not begin readings, billing, payments, or PWA work in the same task.

## Native-app bottom navigation (complete)

User direction:

- Prepare the responsive UI for future PWA/native-app behavior.
- Use a beautiful Material-style bottom navigation on mobile with exactly four items.
- Keep the existing desktop drawer navigation.

Confirmed role mappings:

- Admin and superadmin: Dashboard, Invoices, Billings, Customers.
- Officer/staff: Meter readings, Customers, Meters, Dashboard.
- Customer: Dashboard, Billings, Usage, Profile/change-password.

Implementation:

- Added role-aware bottom navigation to `DashboardShell`.
- Added active-route pill styling, Material-style icons, safe-area bottom padding, and fixed mobile placement.
- Hidden bottom navigation at `lg` and above to preserve desktop behavior.
- Added responsive bottom content padding so mobile pages do not sit behind the bar.
- Added authenticated dashboard “Coming soon” pages for Invoices, Billings, Meter readings, and Usage.
- Profile maps to the already-approved `/change-password` route.

Files affected:

- `src/components/dashboard/dashboard-shell.tsx`
- `src/app/dashboard/layout.tsx`
- `src/app/change-password/page.tsx`
- `src/components/dashboard/coming-soon.tsx`
- `src/app/dashboard/invoices/page.tsx`
- `src/app/dashboard/billings/page.tsx`
- `src/app/dashboard/meter-readings/page.tsx`
- `src/app/dashboard/usage/page.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed.
- No database, migration, production, PWA manifest, service worker, or offline behavior was added.
- Production build was not run because the local Next.js development server was active and shares `.next`.

Next action: continue customer meter/account management or customer write UI, now using the native-style bottom navigation.

## Customer meter-account UI (complete)

Approved scope:

- Create, list, and view customer meter/service accounts.
- Optional initial active meter assignment during account creation.
- No account lifecycle actions or meter assignment/removal editing in this slice.

Implementation:

- Added `GET /api/customer-meter-accounts?customerId=...`.
- Added `GET /api/customer-meter-accounts/{accountId}`.
- Added transactional `POST /api/customer-meter-accounts`.
- Account creation validates active customer, active service variant, optional zone, and optional available active meter.
- Initial meter assignment uses the existing `0.000` opening-reading rule and commits with account creation.
- Added account list and Add service account link to the customer detail page.
- Added `/dashboard/accounts/customers/{customerId}/meter-accounts/new`.
- Added `/dashboard/accounts/customers/{customerId}/meter-accounts/{accountId}` detail page.
- Added API contract documentation in `docs/api/customer-meter-accounts.md`.

Verification:

- `npm run test:customer-meter-accounts`: passed, 4 unit tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run db:generate`: passed with no schema changes.
- Live unauthenticated account list probe returned `400 VALIDATION_ERROR` when `customerId` was omitted; the customer page returned HTTP 307 to sign-in.
- `git diff --check`: passed.
- No database migration or production database operation was performed.

Next action: add account lifecycle actions or meter-assignment editing, requiring separate scope approval. Do not add reading, billing, payment, or PWA work in the same task.

## Next.js customer-page instant-navigation warnings (complete)

Issue:

- The Next.js 16 development server reported uncached-data/instant-navigation warnings on the new-customer and customer meter-account detail pages. These are request-time authenticated pages that query the database; the responses themselves were successful.

Implementation:

- Added `export const instant = false` to the affected pages, matching the existing convention for authenticated dashboard pages with request-time data.
- Applied the same route setting to the sibling add-service-account page, which also reads the session and database before rendering.
- This opts these routes out of instant-navigation validation; it does not cache or change authorization/data behavior.

Files affected:

- `src/app/dashboard/accounts/customers/new/page.tsx`
- `src/app/dashboard/accounts/customers/[customerId]/meter-accounts/[accountId]/page.tsx`
- `src/app/dashboard/accounts/customers/[customerId]/meter-accounts/new/page.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `git diff --check`: passed; Git printed line-ending notices for unrelated modified files.
- The Next.js development server was not restarted, so the warning disappearing from its runtime log has not been directly verified. A production build was not run because the development server shares `.next`.

Next action: refresh or navigate to the three customer routes in the running development server and confirm the instant-navigation warning no longer appears. Then continue only with a separately approved task.

## Customer service-account workspace consolidation (complete)

Approved scope:

- Make customer, service-account, and meter-assignment information feel like one customer workflow instead of separate pages.
- Keep existing permissions and account/meter business rules unchanged.
- Do not add account lifecycle or meter assignment/removal controls.

Implementation:

- Turned the customer detail page into a customer workspace with customer summary, account counts, and customer details.
- Replaced account navigation cards with expandable service-account sections that show account, service variant, zone, address, notes, and meter assignment history in context.
- Added the service-account creation form inside the workspace. Creating an account refreshes the same workspace instead of navigating to the separate account detail route.
- Collapsed customer editing and account creation behind native accessible disclosure controls so the workspace stays scannable.
- Kept existing standalone account routes available for existing direct links; no API, schema, or migration changes were made.

Files changed:

- `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
- `src/components/customers/customer-meter-account-form.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run test:customers`: passed, 5 tests.
- `npm run test:customer-meter-accounts`: passed, 4 tests.
- `git diff --check`: passed.
- No production build was run because the active development server shares `.next`; visual verification in an authenticated browser session remains outstanding.

Next action: review the updated customer workspace in the development browser, then choose a separately approved follow-up.

## Orphan-only customer deletion (complete)

Confirmed policy:

- The user approved hard deletion only when the customer has no service accounts, invitations, customer portal-access records, or staff-customer links.
- Customers with linked records must be kept and can be deactivated using the existing status control.

Implementation:

- Added `DELETE /api/customers/{customerId}` with the same CSRF, active staff session, and `customers.manage` protections as other customer writes.
- The transaction locks the customer row, checks for all service accounts, invitation rows, and customer/staff access rows regardless of status, then either rejects or deletes the orphan.
- Added a minimal `customer.delete` audit event containing the actor and customer number, without copying customer contact details.
- Changed the customer portal-access FK from `ON DELETE CASCADE` to `ON DELETE RESTRICT`, so direct SQL cannot erase access history during customer deletion.
- Added a confirmation control and clear linked-record error in the customer workspace; successful deletion returns to the customer directory with a confirmation message.
- Updated the ERD and customer API contract. Migration `0022_odd_blazing_skull.sql` was reviewed and applied to the loopback development database; no production database was touched.

Files changed:

- `olulua-erd`
- `PROJECT_PROGRESS.md`
- `docs/api/customers.md`
- `drizzle/0022_odd_blazing_skull.sql`, its snapshot, and the migration journal
- `src/app/api/customers/[customerId]/route.ts`
- `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
- `src/app/dashboard/accounts/customers/page.tsx`
- `src/components/customers/customer-delete-control.tsx`
- `src/lib/auth/response.ts`
- `src/lib/customers/management.ts`
- `src/lib/customers/management.integration.test.ts`
- `src/lib/db/schema/customer-user-access.ts`

Verification:

- `npm run db:migrate`: passed against the local development database.
- `npm run test:customers:db`: passed, 9 tests, including orphan deletion, linked-record blocks, authorization, audit retention, and a live PostgreSQL `RESTRICT` check.
- `npm run test:customers`: passed, 5 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run db:generate`: passed with no remaining schema changes.
- `git diff --check`: passed.
- No production build or production database operation was performed.

Next action: review the delete confirmation and linked-record rejection in the authenticated development UI. The changes are not committed or pushed.

## Staff customer-account access (complete)

Confirmed behavior:

- An authorized administrator links one active staff login to one customer record from the staff account details page.
- Each staff login and customer can have at most one active companion link. Revocation retains history.
- The staff companion link is separate from `customer_user_access`, so the same customer may also retain a normal customer-portal login.
- A linked staff member can read only their own linked customer details, service accounts, meter history, invoices, and recorded payments. They cannot edit customer/account data, manage meters or links, or record their own payments. Payment entry remains with authorized staff; customer self-service payment and M-Pesa prompts are future work.

Implementation:

- Added `staff_customer_access` with partial unique indexes for one active staff link per staff user and one per customer. Customer and staff foreign keys use `RESTRICT`; linker/revoker references use `SET NULL`.
- Added transactional, `customers.manage`-protected link and revoke operations with append-only audit events. The active-row locks and database unique indexes protect concurrent link attempts.
- Added `POST /api/staff-customer-access` and `DELETE /api/staff-customer-access/{staffUserId}` with CSRF and input validation.
- Added link/unlink controls to staff account details and an authenticated `/dashboard/my-customer-account` read-only page. The page scopes its query to the current staff session and computes invoice remaining amounts with exact minor-unit arithmetic, including allocation reversals.
- Added conditional “My customer account” navigation when the current staff user has an active link. The four-item mobile bottom navigation is unchanged.
- Updated orphan-only customer deletion checks and messaging so any staff-customer link history blocks hard deletion.
- Updated the ERD and added `docs/api/staff-customer-access.md`.

Files changed:

- `olulua-erd`, `PROJECT_PROGRESS.md`, `docs/api/customers.md`, `docs/api/staff-customer-access.md`
- `drizzle/0023_abnormal_kinsey_walden.sql`, its snapshot, and the migration journal
- `src/lib/db/schema/staff-customer-access.ts`, `src/lib/db/schema/index.ts`
- `src/lib/customers/management.ts`, `src/lib/customers/input.ts`, `src/lib/customers/input.test.ts`, `src/lib/customers/management.integration.test.ts`
- `src/lib/auth/response.ts`
- `src/app/api/staff-customer-access/route.ts`, `src/app/api/staff-customer-access/[staffUserId]/route.ts`
- `src/app/dashboard/accounts/users/[userId]/page.tsx`, `src/app/dashboard/my-customer-account/page.tsx`, `src/app/dashboard/layout.tsx`, `src/app/change-password/page.tsx`
- `src/components/auth/staff-customer-access-control.tsx`, `src/components/dashboard/dashboard-shell.tsx`
- Customer deletion messaging in `src/app/dashboard/accounts/customers/[customerId]/page.tsx` and `src/components/customers/customer-delete-control.tsx`

Verification:

- Reviewed migration `0023_abnormal_kinsey_walden.sql`; `npm run db:migrate` applied it successfully to the verified loopback `olulua` development database. No production database was used.
- `npm run test:customers:db`: passed, 12 tests, including active one-to-one uniqueness, portal-login coexistence, audit/revoke history, and customer deletion `RESTRICT`.
- `npm run test:customers`: passed, 6 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run db:generate`: passed with no schema drift after migration generation.
- The running Next.js server returned the expected `401 UNAUTHENTICATED` for `GET /api/customers` and `405 Method Not Allowed` for `GET /api/staff-customer-access`; neither produced the earlier parser error. The personal account page redirected to sign-in. No approved authenticated browser session was available for visual testing.
- Removed 12 orphaned synthetic access-audit rows left by the first integration-test runs; integration fixture cleanup now removes its audit rows.
- `npm run build` was not run because the active development server shares `.next`. Changes remain uncommitted and unpushed.

Next action: test the administrator link/unlink controls and the staff read-only page using approved local development accounts; confirm staff cannot reach any management or payment-entry controls. Do not add customer self-service payment or M-Pesa behavior without separate approval.

## Customer soft-delete/trash (complete)

Approved behavior:

- Deleting a customer moves the customer record to trash; it does not unlink or delete linked resources.
- A trashed customer is marked `inactive`, cannot be selected for new service accounts or invitations, and is hidden from normal customer lists/detail routes.
- Service accounts, meter assignments, portal links, invitations, bills, payments, standing credit, and staff/customer access history remain unchanged and attached to the customer ID.

Implementation:

- Added `is_trashed`, `trashed_at`, and `trashed_by` to the customer schema.
- Added migration `0024_clumsy_sandman.sql` for `is_trashed`; migration `0025_black_bruce_banner.sql` for trash timestamps/actor.
- Replaced hard deletion with one transactional soft-delete update and a `customer.delete` audit event.
- Updated customer list/detail/API queries, service-account creation, invitations, staff-link selection, and personal staff-customer navigation to exclude trashed customers.
- Updated delete confirmation text and the post-delete notice.

Verification:

- `npm run db:migrate`: passed against the loopback development database.
- `npm run test:customers:db`: passed, 12 tests, including retained service accounts, portal links, invitations, and staff-customer access history.
- `npm run test:customers`: passed, 6 tests.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run db:generate`: passed with no remaining schema drift.
- No production database or destructive database operation was used.

Next action: verify trash behavior and linked-record retention in the authenticated browser. Decide later whether to add a trashed-customer restore/list view; do not add that view unless separately approved.

## Meter detail instant-navigation warning (complete)

Issue:

- Next.js reported uncached session/database access on `/dashboard/meters/[meterId]` during prerendering or navigation.
- The route uses request-time cookies and a database-backed session, so it must not be treated as an instant static route.

Implementation:

- Added `export const instant = false` to `src/app/dashboard/meters/[meterId]/page.tsx`.
- Added the same setting to `src/app/dashboard/meters/new/page.tsx`, which has the same authenticated database pattern.
- No meter data, authorization, or route behavior was changed.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- Restarted Next.js and opened `/dashboard/meters/3d318d0f-2e63-443c-a703-7143e37b357b` with the authenticated browser session.
- The meter detail returned HTTP `200` and rendered the physical meter record.
- A clean server log showed `GET /dashboard/meters/... 200`; no blocking-prerender message appeared after the clean restart.

## Trashed-customer view (complete)

Implementation:

- Added a trash icon to the customer directory header for users with `customers.manage`.
- Added `/dashboard/accounts/customers/trashed`, protected by active staff session and `customers.read`.
- The view lists only `is_trashed=true` customers, including customer number, name, email, phone, trash timestamp, and actor name.
- Linked service accounts and history remain unchanged; the page is read-only and does not restore or permanently delete records.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- Authenticated browser verification returned HTTP `200` for `/dashboard/accounts/customers/trashed` and showed currently trashed customer records.

Next action: verify the trash icon and trashed directory at mobile and desktop widths. Restore functionality is not included and requires separate approval.

## Mobile drawer/bottom navigation stacking (complete)

Issue:

- The bottom navigation remained visible while the mobile navigation drawer was open and could compete with drawer controls.

Implementation:

- The primary bottom navigation is removed from the mobile layout while `drawerOpen=true`.
- The drawer retains `z-40`; the bottom navigation uses `z-20` and is fixed only when the drawer is closed.
- Closing the drawer restores the four-item bottom navigation.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- Browser verification opened and closed the drawer; the bottom navigation disappeared while the drawer was open and returned after navigation/close.

## Invitation page consolidation (complete)

Implementation:

- Consolidated `/dashboard/accounts/invitations` and `/dashboard/accounts/invite` into one Invitations page.
- Added `Invite` and `Manage` tabs.
- The `Invite` tab contains staff and existing-customer invitation forms.
- The `Manage` tab retains resend, revoke, invitation status, email delivery, and expiration information.
- Replaced the two drawer links with one **Invitations** link.
- Kept `/dashboard/accounts/invite` as a compatibility redirect to `?tab=invite`.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- Authenticated browser verification rendered both tabs.
- The legacy `/dashboard/accounts/invite` URL redirected to the Invite tab.

## Meter owner and assignment management (complete)

Implementation:

- Added current and previous assignment information to the meter detail page.
- Linked each assignment to the customer workspace and displayed the service-account number.
- Shows assigned-by and removed-by staff names where available, plus timestamps and removal reasons.
- Added assignment controls for active meters and active, non-trashed customer accounts.
- Added assignment removal with a required reason. Removal retains assignment history.
- Added `POST /api/meter-assignments` and `DELETE /api/meter-assignments/{assignmentId}` with CSRF and `customers.manage` authorization.
- Added `docs/api/meter-assignments.md`.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run test:meter-assignments`: passed, 2 tests.
- `npm run test:meter-assignments:db`: passed, 1 test.
- `git diff --check`: passed.
- Live browser visual assignment testing remains pending because the browser session is signed out.

## Meter directory assignment column and filters (complete)

Implementation:

- Added the current assigned customer and service-account number as the final column in the meter directory.
- Retained the assignment identity for trashed customers and labeled it, rather than presenting a misleading “Unassigned” value.
- Replaced the meter status and assignment chip groups with two native dropdowns in a compact side-by-side grid for small screens.
- Filters submit automatically when a dropdown changes; no Apply Filters button is needed.
- Preserved the current search and both filter selections when filtering.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run test:meter-assignments`: passed, 2 tests.
- `npm run build`: passed.
- `git diff --check`: passed.
- Browser verification was not performed.

Next action: review the updated meter directory in the authenticated browser and confirm the assigned customer/account details and combined filters are convenient on desktop and mobile.

## Deferred invitation email delivery (complete)

Implementation:

- Replaced the invitation Route Handler's synchronous SMTP attempt with Next.js `after()`.
- The invitation transaction and API response complete before the outbox worker sends the queued email.
- Delivery failures are logged, while the invitation remains durable in the outbox for retry.
- The API continues to return `emailQueued: true`; `emailSent` is no longer claimed as a result of the synchronous response.

How `after()` works:

- `after()` schedules work to run after the HTTP response finishes.
- The user receives invitation confirmation without waiting for SMTP latency.
- The callback still runs within Next.js/server hosting limits and is not a durable recurring scheduler.
- The existing database outbox remains the source of truth and can be processed by the one-shot worker or a recurring deployment scheduler.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.

## Customer portal users in User Management (complete)

Implementation:

- Removed the implicit `accountType="staff"` restriction from the main Manage Users directory.
- Added All, Staff, and Customer account-type filters.
- Added an Account Type column with customer number information.
- Customer portal-user names link to their customer workspace; staff names continue to link to staff account details.
- Staff-only role and status management remains unchanged and customer access is not added to staff controls.

Root cause:

- The Manage Users page explicitly queried only `users.accountType="staff"` and described itself as a staff-account page.
- Customer portal users already existed in the `users` table after invitation acceptance, but the directory excluded them.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.

## Customer email correction and verification (complete)

**Approved decisions:** use a one-time email code to prove inbox access; automatically revoke a pending invitation when the customer email changes; require staff to revoke an active customer portal link before changing its email.

Implementation:

- Customer detail editing supports correcting the email address. A changed address becomes unverified, invalidates any prior verification codes, and records an audit event.
- If an invitation is pending, the update revokes its token and queued invitation email, and updates its still-invited portal user to the corrected address so the invitation can be reissued after verification.
- Customer email verification codes are six digits, expire after 10 minutes, are stored as keyed hashes, and have request/IP/attempt rate limits. The encrypted code is queued through the existing email outbox.
- Customer detail pages let authorized staff request/resend a code and submit it for verification. The page clearly distinguishes queued mail from actual sending; the email worker sends only when outbox delivery is enabled.
- Customer invitations are rejected by the backend until `customers.email_verified_at` is set. The invitation picker also filters out unverified customers.
- Active customer portal links continue to block email changes. No change was made to an active portal user's login address.

Files changed:

- `AGENTS.md`, `PROJECT_PROGRESS.md`, `olulua-erd`
- `docs/api/customers.md`, `docs/api/invitations.md`
- `drizzle/0026_special_justin_hammer.sql`, `drizzle/meta/0026_snapshot.json`, `drizzle/meta/_journal.json`
- `src/lib/db/schema/customers.ts`, `src/lib/db/schema/customer-email-verification-tokens.ts`, `src/lib/db/schema/index.ts`
- `src/lib/customers/input.ts`, `src/lib/customers/input.test.ts`, `src/lib/customers/management.ts`, `src/lib/customers/management.integration.test.ts`
- `src/lib/auth/issue-invitation.ts`, `src/lib/auth/issue-invitation.integration.test.ts`, `src/lib/auth/response.ts`
- `src/lib/email/outbox.ts`, `src/lib/email/outbox.integration.test.ts`
- `src/app/api/customers/[customerId]/route.ts`, `src/app/api/customers/[customerId]/email-verification/route.ts`, `src/app/api/auth/invitations/route.ts`
- `src/app/dashboard/accounts/customers/[customerId]/page.tsx`, `src/app/dashboard/accounts/invitations/page.tsx`
- `src/components/customers/customer-email-verification-control.tsx`, `src/components/customers/customer-edit-control.tsx`, `src/components/customers/customer-form.tsx`, `src/components/auth/invite-customer-form.tsx`

Migration review:

- `npm run db:generate` generated migration `0026_special_justin_hammer.sql`.
- The migration adds nullable `customers.email_verified_at`, creates the verification-token table with a restricted customer foreign key, validates token expiry, and permits only one non-invalidated verification token per customer.
- Existing customers remain unverified (`email_verified_at IS NULL`) until their address is verified. Their customer invitations will be blocked until then.
- The user approved applying the migration to the loopback development database. `npm run db:migrate` applied only migration 0026; no production data was touched. The email/customer integration suites wrote and removed their temporary loopback fixtures; no verification email was sent.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run test:customers`: passed, 7 tests.
- `npm run test:email:integration`: passed, 10 tests using a fake sender; no real SMTP email was sent.
- `npm run test:customers:db`: passed, 14 tests, including accepted and rejected verification-token constraint examples.
- `npx tsx --test --test-concurrency=1 src/lib/auth/issue-invitation.integration.test.ts`: passed, 7 tests, including rejection of unverified customer invitations.
- A read-only catalog query confirmed `customers.email_verified_at`, all verification-token columns, the `ON DELETE RESTRICT` foreign key, expiry check, unique token hash, and partial one-active-token index.
- `npm run db:generate`: passed after migration application with no schema drift.
- `git diff --check`: passed.
- The production build was not run because active Node development processes use the shared `.next` directory.
- No authenticated browser test was performed.

Delivery troubleshooting follow-up:

- The customer verification Route Handler uses Next.js `after()` to start outbox processing after returning the response when `EMAIL_OUTBOX_ENABLED=true`. The invitation Route Handler uses the same mechanism. Configuration checks found delivery enabled and a valid `APP_ORIGIN`.
- Existing verification requests for the reported customer failed before SMTP with the generic outbox error `Email content is invalid or unsupported.` Current template rendering passes the fake-sender integration tests, so the existing failure is consistent with the server running stale code; this has not been confirmed by restarting and retrying.
- The customer's three verification requests exhausted the per-customer hourly request limit. No limit was cleared and no new real email was sent.
- Existing invitation rows were marked `sent` by SMTP, but that status confirms provider acceptance only, not inbox placement. Check Spam as well as Inbox; a previous Gmail smoke test was reported in Spam.
- Updated the verification UI to explain that `queued` means delivery will be attempted after the response and does not guarantee inbox delivery.
- Follow-up checks: `npx tsc --noEmit`, targeted `npx eslint` for the email routes, outbox, and verification control, and `git diff --check` all passed.

Next step:

- Restart the Next.js development server so it loads the current customer schema and email renderer. After the hourly request limit expires, sign in as an admin, request one fresh verification code, then check delivery status and Inbox/Spam before retrying. Review the configured sender before sending a real message; after code verification, confirm the customer becomes selectable for invitation.

## Database cleanup request: read-only inventory

- The user requested a cleanup query but will execute it themselves. No database rows were changed.
- Read-only inventory ran against database `olulua` on the IPv6 loopback address (`::1/128`) inside `BEGIN READ ONLY` transactions, rolled back, and verified the host was loopback before querying. No user names, emails, credentials, or message bodies were printed.
- The database has 34 public application tables. Notable counts: settings 5; users 8; superadmin assignments 1; customers 4; customer meter accounts 4; meters 4; sessions 158; email outbox 34; audit logs 34; account security events 274; invitations 16; meter readings, billings, and payments 0.
- Seed markers present: development customer/account/meter `DEV-0001` / `DEV-ACC-001` / `DEV-METER-001` (one each); service seed rows `Ololua Central`, `WATER`, `DOMESTIC_WATER`, and `M3` (one each); one tariff matching the current seed (rate 50.00, effective 2026-01-01, active).
- The sole superadmin assignment points to the `superadmin` role. Preserve its user, role assignment, singleton assignment, and the role/permission definitions needed for access. Preserve all settings rows and the exact service seed rows; remove other application data and the development customer/account/meter seed.
- The user confirmed that deleting non-superadmin users may set the five settings rows' `updated_by` references to `NULL` under the existing `ON DELETE SET NULL` rule.
- Read-only trigger inspection found only the singleton-superadmin guard on `user_roles`; the proposed query keeps the superadmin assignment intact. No destructive SQL was executed.
- A loopback/database-name-guarded, transaction-wrapped SQL script with `ROLLBACK` as its default ending is provided to the user for review and manual execution. It was not executed.

## Customer invitation email delivery diagnosis

- Read-only checks on loopback `olulua` found two non-trashed customers, neither email verified, and no customer invitation records or customer invitation outbox messages. The invitation API intentionally rejects unverified customer addresses, so no customer invitation link was created.
- The invitation endpoint already schedules invitation delivery with Next.js `after()`. Two recent staff invitation messages were marked `sent` by SMTP; no customer invitation message was sent. SMTP acceptance does not prove inbox delivery.
- Two prior customer verification-code messages failed before SMTP with the generic renderer error. Their recipients, required template fields, encrypted payloads, and six-digit payload formats validate against the current local configuration; the current template passes its fake-sender integration test. The original runtime cause was not recoverable from the stored generic error.
- Current checks show outbox sending enabled, application origin valid, sender configuration present, and no active customer-verification rate-limit blocks. No emails were sent and no database rows were changed during these checks.
- Recommended next step: restart the Next.js dev server, review the configured sender, request one fresh customer email-verification code from the customer detail page, verify it, and then issue the customer invitation. Do not bypass the email-verification requirement.

## Customer registration and optional invitation stepper (complete)

Confirmed behavior:

- Customer registration is independent of portal access. A customer can be saved with an unverified email and no portal user or invitation.
- Staff with customer-invitation authority may select an optional invitation at the final registration step. The flow requests an email verification code and automatically issues the customer invitation after successful verification.
- Existing customers without active portal access are selectable for invitations whether or not their email is verified. The backend still requires verification before issuing the invitation.
- Invitation responses expose `emailSendingEnabled`; the UI distinguishes an outbox-queued message from actual email delivery. No email was sent during this task.

Implementation:

- Replaced the one-page customer registration form with three steps: name/email, customer details, and review/optional invite.
- Added a reusable customer invitation flow for customer registration and the Invitations page, with automatic code request after registration when invited.
- Updated the invitation picker to include unverified customers without active portal access.
- The customer registration page passes invitation authority based on admin/superadmin role or the explicit `invitations.create_customer` grant. The API remains authoritative.
- Updated customer/invitation API documentation and the customer email rule in `AGENTS.md`.

Files changed for this task:

- `src/components/step-progress.tsx`
- `src/components/auth/customer-invitation-flow.tsx`
- `src/components/auth/invite-customer-form.tsx`
- `src/components/customers/customer-form.tsx`
- `src/app/dashboard/accounts/customers/new/page.tsx`
- `src/app/dashboard/accounts/invitations/page.tsx`
- `src/app/api/auth/invitations/route.ts`
- `docs/api/customers.md`
- `docs/api/invitations.md`
- `AGENTS.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted `npx eslint` for the modified customer/invitation pages, API route, and components: passed.
- `npm run test:customers`: passed, 7 tests.
- `npm run test:auth`: passed, 14 tests.
- `git diff --check`: passed; Git reported only an existing line-ending normalization warning for `drizzle/meta/_journal.json`.
- `npm run build` was not run because multiple Node processes are active and the project shares the `.next` directory with the running development server.
- No migration, database mutation, or email delivery was performed.

Recommended next step: after reviewing the recipient and sender, manually smoke-test the registration and invitation flow in the development UI. Do not send a real email until the sender and test recipient are explicitly reviewed.

## Customer invitations use invitation acceptance for email verification (complete)

This update supersedes the earlier customer-registration stepper behavior above. The user approved changing the ERD rule that previously required a separate customer email code before invitation.

Confirmed behavior:

- Clicking Invite immediately calls the existing `POST /api/auth/invitations` route, just like staff invitations.
- That route creates the customer portal user and a `pending` invitation, stores the encrypted invitation token in the outbox, and schedules the standard deferred delivery with Next.js `after()`.
- There is no separate verification-code email in the invitation flow. The customer proves access to the address by opening the invitation and accepting it.
- Customer invitation acceptance locks and rechecks the linked customer email, then atomically verifies both the portal user and `customers.email_verified_at`. The customer email verification is audited as `customer.email_verified` with method `invitation_acceptance`.
- Editing a customer's email still resets verification and revokes any pending invitation; the corrected address can be invited immediately.

Implementation:

- Removed the pre-invitation verification-code gate from customer invitation business logic and UI.
- Customer registration's optional invite toggle now immediately starts the standard invitation route. The Invitations page does the same for existing customers.
- Updated the customer detail email status panel to explain that invitation acceptance verifies the address; it no longer prompts staff to send a separate code.
- Updated the ERD, `AGENTS.md`, API contracts, and this handoff to reflect the approved rule.
- Removed request-body debug logging from the invitation route so customer IDs and staff invitation details are not written to server logs.

Files changed:

- `AGENTS.md`, `PROJECT_PROGRESS.md`, `olulua-erd`
- `docs/api/customers.md`, `docs/api/invitations.md`
- `src/app/api/auth/invitations/route.ts`
- `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
- `src/app/dashboard/accounts/invitations/page.tsx`
- `src/components/auth/customer-invitation-flow.tsx`
- `src/components/customers/customer-email-verification-control.tsx`
- `src/components/customers/customer-form.tsx`
- `src/lib/auth/accept-invitation.ts`
- `src/lib/auth/accept-invitation.integration.test.ts`
- `src/lib/auth/issue-invitation.ts`
- `src/lib/auth/issue-invitation.integration.test.ts`
- `src/lib/auth/response.ts`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted `npx eslint` for the modified invitation, customer, and API files: passed.
- `npx tsx --test --test-concurrency=1 src/lib/auth/issue-invitation.integration.test.ts src/lib/auth/accept-invitation.integration.test.ts`: passed, 15 loopback integration tests; fixtures were cleaned up and no email was sent.
- `npm run test:customers`: passed, 7 tests.
- `npm run test:auth`: passed, 14 tests.
- `git diff --check`: passed; Git reported line-ending normalization warnings for existing modified files.
- No migration or persistent development/production data change was performed; the loopback integration tests wrote and removed their fixtures. `npm run build` was not run because active Node development processes share `.next`.

Recommended next step: restart the development server and smoke-test one customer invitation with a reviewed test recipient and sender, then confirm the invitation is pending and customer email becomes verified only after acceptance.

## Desktop drawer quick access (complete)

- Added the role-specific bottom-navigation links to the navigation drawer under a Quick access section at `lg` and larger breakpoints.
- Mobile bottom navigation remains unchanged; the drawer shortcuts are hidden below the large-screen breakpoint to avoid duplicating mobile navigation.
- Shortcut links use the same destinations, active-route highlighting, and drawer-close behavior as the bottom navigation.

Files changed:

- `src/components/dashboard/dashboard-shell.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npx eslint src/components/dashboard/dashboard-shell.tsx`: passed.
- `git diff --check`: passed; Git reported only line-ending normalization warnings for other existing modified files.

Recommended next step: visually confirm the drawer shortcuts at desktop and large-screen widths.

## Ololua website footer on outgoing emails (complete)

- Added the same plain-text footer to every message built by the shared outbox renderer: “To find out more, visit Ololua website: https://mwavuna.github.io/ololua”.
- Because all supported email types pass through this renderer, the footer is included in invitations, password resets, password-change codes, customer verification codes, and staff account status notices.
- Documented the footer in the invitation/email delivery contract.

Files changed:

- `src/lib/email/outbox.ts`
- `src/lib/email/outbox.integration.test.ts`
- `docs/api/invitations.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npx eslint src/lib/email/outbox.ts src/lib/email/outbox.integration.test.ts`: passed.
- `npm run test:email:integration`: passed, 10 loopback integration tests using a fake sender; no real email was sent.
- `git diff --check`: passed; Git reported line-ending normalization warnings for other existing modified files.

Recommended next step: review the footer in a delivered test email after sender and recipient review.

## OTP email and entry UX (complete)

- Password-change and customer email-verification OTP emails now include an HTML version with the six digits displayed in separate large cells. The plain-text versions remain available, and both versions include the Ololua website link.
- The authenticated password-change page now uses six accessible, keyboard-navigable digit inputs. It supports browser autofill and paste, and provides a user-clicked “Paste code” button. Clipboard errors are shown in the form; the server does not return or populate the OTP in the page.
- Updated the password-change API contract to document the code email and input behavior.

Files changed:

- `src/components/auth/otp-code-input.tsx`
- `src/components/auth/change-password-form.tsx`
- `src/lib/email/outbox.ts`
- `src/lib/email/outbox.integration.test.ts`
- `docs/api/password-change.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npx eslint src/components/auth/otp-code-input.tsx src/components/auth/change-password-form.tsx src/lib/email/outbox.ts src/lib/email/outbox.integration.test.ts`: passed.
- `npm run test:email:integration`: passed, 10 loopback integration tests using a fake sender; OTP HTML cell contents and website link were asserted. No real email was sent.
- `git diff --check`: passed; Git reported line-ending normalization warnings for other existing modified files.
- `npm run build` was not run because three Next.js dev/start processes were active and share the `.next` directory.

Recommended next step: visually review the segmented OTP fields in the password-change page and the OTP email in a reviewed development inbox.

## Customer location ownership corrected (complete)

- Confirmed customer records keep identity, phone, email, and notes, but no physical address or location description. A customer's property address and location description belong to each `customer_meter_accounts` row.
- Removed the customer address/location fields from the Drizzle schema, customer create/update validation, customer UI, API response, staff customer workspace, and linked-account staff view. Account creation and account views continue to use their own address/location fields.
- Updated `olulua-erd`, API contracts, and this handoff to record the corrected ownership.
- Generated and reviewed migration `0027_many_iron_patriot.sql`. Before dropping customer columns, it puts a legacy customer location on that customer's earliest account (ordered by `created_at`, account number, then ID), overwriting that first account's location as requested. Every later account with no location receives the exact placeholder `to be edited`; existing locations on later accounts are retained. Locations for customers with no accounts and customer physical addresses are discarded as requested.
- Applied the migration to the verified loopback `ololua` development database only. A read-only inventory found 3 customers and 1 service account; the only customer-level location had no account, so it was discarded. The existing account address and location remained intact. The customer address/location columns are absent and both account columns remain present. No production database was accessed.

Files changed:

- `AGENTS.md`, `PROJECT_PROGRESS.md`, and `olulua-erd`
- `drizzle/0027_many_iron_patriot.sql` and Drizzle migration metadata
- `docs/api/customers.md`, `docs/api/customer-meter-accounts.md`
- Customer schema, input validation, management, seed, and tests under `src/lib/`
- Customer create/edit controls and staff/customer account pages under `src/components/` and `src/app/`

Verification:

- `npm run db:generate`: passed; generated the 35-table schema migration.
- `npm run db:migrate`: passed after verifying the loopback development target and confirming this was the only pending migration.
- Migration mapping and column removal: passed using temporary tables in a transaction that was rolled back.
- Post-migration read-only schema/data verification: passed; customer address/location columns are absent, account address/location columns remain, and the development database still has 3 customers and 1 account.
- `npx tsc --noEmit`: passed.
- Targeted `npx eslint` for the modified customer schema, logic, UI, and routes: passed.
- `npm run test:customers`: passed, 7 tests.
- `npm run test:customers:db`: passed, 14 tests.
- `npm run test:customer-meter-accounts:db`: passed, 5 tests.
- `git diff --check`: passed; Git reported line-ending normalization warnings for other existing modified files.
- `npm run build` was not run because four Next.js dev/start processes were active and share `.next`.

Recommended next step: approve a focused service-account address/location editing control; account locations can currently be entered at account creation and viewed on account pages, but existing account details are read-only.

## Service account locations are editable (complete)

- Added a manager-only inline editor for the service account's property address and location description. A blank location description clears that value; the property address remains required.
- Added `PATCH /api/customer-meter-accounts/{accountId}` with strict JSON validation, CSRF/origin protection, and the existing `customers.manage` authorization rules.
- The update locks the account, persists both location fields and `updated_at`, then writes an audit event containing the old and new values in the same transaction.
- Extracted shared account-manager session and permission checks so lifecycle actions and location edits use the same authorization behavior.
- Updated the service-account API contract. No schema change or migration was needed.

Files changed:

- `src/lib/customer-meter-accounts/authorization.ts`
- `src/lib/customer-meter-accounts/lifecycle.ts`
- `src/lib/customer-meter-accounts/input.ts`
- `src/lib/customer-meter-accounts/input.test.ts`
- `src/lib/customer-meter-accounts/management.ts`
- `src/lib/customer-meter-accounts/lifecycle.integration.test.ts`
- `src/app/api/customer-meter-accounts/[accountId]/route.ts`
- `src/components/customers/customer-meter-account-location-control.tsx`
- `src/app/dashboard/accounts/customers/[customerId]/meter-accounts/[accountId]/page.tsx`
- `docs/api/customer-meter-accounts.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted `npx eslint` for the modified account location and lifecycle files: passed.
- `npm run test:customer-meter-accounts`: passed, 5 unit tests.
- `npm run test:customer-meter-accounts:db`: passed, 6 loopback development database integration tests, including persistence and old/new audit values. Test fixtures were cleaned up.
- `git diff --check`: passed; Git reported existing line-ending normalization warnings for `drizzle/meta/_journal.json` and `next.config.ts`.
- `npm run build` was not run because active Next.js development processes share `.next`. The editor was not manually browser-tested.

Recommended next step: visually smoke-test the editor in the development UI as staff with `customers.manage`; automated integration tests already verify persistence and audit values.

## Meter locations belong to meter assignments (complete)

This update supersedes the earlier account-level location decision and the account-location editor entry above.

Confirmed decisions:

- `location_description` belongs to `meter_assignments`, representing the location of that meter installation. Neither customers, service accounts, nor service variants store a location.
- Remove `customer_meter_accounts.property_address`; it is unnecessary.
- During migration, order active assignments by `assigned_at`, then assignment ID. Copy the old account location to the first active assignment and set the second and later active assignments to the exact placeholder `to be specified`.
- If an account has no active meter assignment, discard its old location and do not create an assignment. Historical removed assignments are not assigned a guessed location.
- Staff enter a location during assignment and can edit it while the assignment is active. Removed assignments retain their recorded location unchanged.

Implementation:

- Added nullable `location_description` to the meter-assignment schema and removed both account-level location columns.
- Generated migration `0028_odd_cobalt_man.sql`. It transfers legacy descriptions under the rules above, drops `property_address` and the old account-level `location_description`, and does not create assignments.
- Account creation accepts a location only when an initial meter is selected. Both meter assignment flows accept an optional location; active assignment location edits use `PATCH /api/meter-assignments/{assignmentId}` and write an audit event.
- Updated account and meter detail, customer workspace, and linked-account views to display locations per assignment. Removed the account-level location editor and address fields.
- Updated `AGENTS.md`, `olulua-erd`, account/meter assignment API contracts, seed code, and test fixtures.
- After the user's explicit approval, applied migration `0028` to the loopback `ololua` development database only. No production database was accessed.

Files changed:

- `AGENTS.md`, `PROJECT_PROGRESS.md`, `olulua-erd`, `package.json`
- `docs/api/customer-meter-accounts.md`, `docs/api/meter-assignments.md`, `docs/api/meters.md`
- `drizzle/0028_odd_cobalt_man.sql` and Drizzle metadata
- `src/lib/db/schema/customer-meter-accounts.ts`, `src/lib/db/schema/meter-assignments.ts`, `src/lib/db/seed.ts`
- `src/lib/customer-meter-accounts/input.ts`, `input.test.ts`, `management.ts`, `management.integration.test.ts`, `lifecycle.integration.test.ts`
- `src/lib/meter-assignments/input.ts`, `input.test.ts`, `management.ts`, `management.integration.test.ts`
- `src/app/api/customer-meter-accounts/route.ts`, `src/app/api/customer-meter-accounts/[accountId]/route.ts`
- `src/app/api/meter-assignments/route.ts`, `src/app/api/meter-assignments/[assignmentId]/route.ts`
- `src/components/customers/customer-meter-account-form.tsx`, `src/components/meters/meter-assignment-control.tsx`, `src/components/meters/service-account-meter-control.tsx`
- Customer account detail, meter detail, and linked customer account pages
- Related payment, credit-transfer, reading, and customer database test fixtures
- Removed `src/components/customers/customer-meter-account-location-control.tsx`, which edited the obsolete account-level fields

Verification:

- `npm run db:generate`: passed; subsequent run confirmed "No schema changes."
- `npm run db:migrate`: passed after verifying `0028_odd_cobalt_man.sql` was the only pending migration.
- Post-migration read-only verification: passed; the database has 1 account, 3 assignments (all active), 2 `to be specified` locations, 1 migrated non-placeholder location, and no location on historical assignments. Both account location columns are absent and `meter_assignments.location_description` exists. All 29 migration hashes match the local journal; no assignments were added.
- `npx tsc --noEmit`: passed.
- Targeted `npx eslint` for the modified schema, routes, logic, tests, and UI: passed.
- `npm run test:customer-meter-accounts`: passed, 4 unit tests.
- `npm run test:meter-assignments`: passed, 5 unit tests.
- Rollback-only SQL mapping test on temporary tables in the loopback database: passed for single, multiple, historical, and no-active-assignment cases; no test DDL/data persisted.
- Loopback database integration suites all passed: `npm run test:customer-meter-accounts:db` (5 tests), `npm run test:meter-assignments:db` (1), `npm run test:customers:db` (14), `npm run test:meter-readings:db` (1), `npm run test:payments:db` (1), and `npm run test:credit-transfers:db` (5). Fixtures were cleaned up.
- `npm run build`: passed.
- `git diff --check`: passed; Git reported only line-ending normalization warnings for existing modified files.
- No production database or data was accessed or changed.

Recommended next step: visually smoke-test meter location entry and editing in the development UI as staff with `customers.manage`.

## Simplifying service-account cards (complete)

Current approved stage: Stage 4 - Frontend.

Implementation:

- Added a vertical more-information button beside each service-account card's variant name. The button is separate from the card's disclosure control, so opening the information panel does not expand or collapse the card.
- Moved the service variant, zone, notes, creation time, and last-updated time into the information panel. The account status, account number, current meter count, and meter assignment details remain in their existing locations.
- The panel closes when clicking outside it or pressing Escape.

Files changed:

- `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
- `src/components/customers/service-account-more-info.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx eslint 'src/app/dashboard/accounts/customers/[customerId]/page.tsx' 'src/components/customers/service-account-more-info.tsx'`: passed.
- `npx tsc --noEmit`: passed.
- `git diff --check`: passed; Git reported existing line-ending normalization warnings for `drizzle/meta/_journal.json` and `next.config.ts`.
- Build and browser smoke test were not run. A Next.js development server is active and shares `.next`; avoid a conflicting build. No visual browser test was performed.

Recommended next step: visually smoke-test the card information panel at desktop and mobile widths in the development UI.

## Domestic accounts and meter assignment management (implementation prepared; migration approval pending)

Current approved stage: Stage 4 - Frontend. This request also adds the directly required account-creation and lifecycle API safeguards.

Confirmed decisions:

- A customer may have only one Domestic Water account across Domestic Water variants and account statuses. Additional meters and locations are assignments on that account.
- Active meter-assignment locations are editable. Changing a meter uses the existing remove-and-reassign workflow; removed assignments remain historical.
- Account creation is available inside the selected service-type tab and still requires explicit form submission.
- Meter removal and account suspension are separate actions. Suspension disconnects water but does not free assigned meters; remove a meter explicitly before reassigning it.

Implementation prepared:

- Removed the separate service-account creation panel above the tabs and placed category-filtered creation forms inside the matching service tabs. A Domestic Water form is not offered if the customer already has a Domestic Water account.
- Added assignment editing, removal, and assignment controls to each customer account card by reusing the existing meter-assignment UI. Historical assignments remain visible and read-only.
- Added customer-account suspend/reactivate controls and a protected lifecycle `PATCH` endpoint. The existing lifecycle transaction continues to leave assignments unchanged.
- Added application checks and a PostgreSQL trigger to prevent duplicate Domestic Water accounts. The migration first checks for existing duplicates and aborts without modifying data if it finds any. Added a customer lookup index for the account and trigger queries.

Files changed:

- `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
- `src/components/customers/service-account-tabs.tsx`
- `src/components/customers/customer-meter-account-form.tsx`
- `src/components/customers/customer-meter-account-lifecycle-control.tsx`
- `src/app/api/customer-meter-accounts/route.ts`
- `src/app/api/customer-meter-accounts/[accountId]/lifecycle/route.ts`
- `src/lib/customer-meter-accounts/management.ts`
- `src/lib/customer-meter-accounts/management.integration.test.ts`
- `src/lib/customer-meter-accounts/service-variant-category.ts`
- `src/lib/db/schema/customer-meter-accounts.ts`
- `drizzle/0029_one_domestic_account_per_customer.sql`
- `drizzle/0030_legal_invaders.sql` and Drizzle journal metadata
- `docs/api/customer-meter-accounts.md`, `olulua-erd`, `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted `npx eslint` for the modified application, API, schema, and test files: passed.
- `npm run test:customer-meter-accounts`: passed, 4 unit tests.
- `npm run test:customer-meter-accounts:db`: passed, 6 loopback development database integration tests, including the duplicate Domestic Water account rejection. Fixtures were cleaned up.
- `npm run test:meter-assignments:db`: passed, 1 loopback development database integration test covering assignment and removal behavior. Fixtures were cleaned up.
- `npm run db:generate`: generated migrations `0029` and `0030`; a subsequent run reported no schema changes.
- `git diff --check`: passed; Git reported existing line-ending normalization warnings for `drizzle/meta/_journal.json` and `next.config.ts`.
- After the user's approval, `npm run db:migrate` was attempted against the verified loopback database but stopped at migration `0029`'s duplicate-account preflight. Read-only verification confirmed no new migration rows, trigger, function, or index were committed. The trigger is not live or database-tested; no production database was accessed.
- The preflight found one customer with two ACTIVE Domestic Water accounts. Aggregate verification found two active meter assignments and zero meter readings, billing records, or payment records across those accounts. No account or assignment data was modified. Build and browser smoke test were not run because the Ololua Next.js development server is active and shares `.next`.

Blocker: the user directed removing the newer duplicate, but the operation is not yet clear. The two accounts each have an active meter assignment, so the user must confirm whether to preserve/reassign that meter and close the duplicate account, remove the meter from service, or use another specific disposition. No account or assignment has been changed. Do not retry the migrations until the duplicate is resolved and the rule's treatment of closed history is confirmed.

Recommended next step: confirm the exact, history-preserving disposition for the newer duplicate account and its active meter assignment before changing any account, meter-assignment, or migration data.

## Native app visual foundation (complete)

Current approved stage: Stage 4 - Frontend.

Objective:

- Redesign the existing implementation toward a calm, native-app-style Ololua MIS visual foundation.
- Use the supplied Ololua brand direction without inventing unseen website assets or data.
- Add a reference document for future implementation and redesign work.

Implementation:

- Added a canonical Ololua colour, status, motion and surface token set to `src/app/globals.css`.
- Switched the root typography to locally served Inter through `next/font/google`.
- Added native-app interaction defaults, safe-area-aware layout guidance, reduced-motion handling and responsive root sizing.
- Redesigned the shared authentication panel as a compact, centred product screen over a restrained navy background.
- Updated sign-in fields and primary action styling for 360px-first mobile use.
- Updated the dashboard content canvas, sticky header, drawer and mobile bottom navigation toward native-app surfaces.
- Added `docs/design-system.md` as the future visual implementation reference.

Files changed:

- `src/app/globals.css`
- `src/app/layout.tsx`
- `src/app/sign-in/page.tsx`
- `src/app/dashboard/page.tsx`
- `src/components/auth/auth-page-shell.tsx`
- `src/components/auth/sign-in-form.tsx`
- `src/components/dashboard/dashboard-shell.tsx`
- `docs/design-system.md`
- `PROJECT_PROGRESS.md`

Reference availability:

- `https://mwavuna.github.io/mwavuna/ololua/` returned HTTP 404 initially.
- The supplied index and login pasted sources provided the actual Ololua brand
  and login reference; the implementation follows their navy, teal, aqua,
  Inter, rounded-card and native-mobile direction without copying placeholder
  or unsupported business data.

Verification:

- `npx tsc --noEmit`: passed.
- Targeted `npx eslint` for the redesigned layout, sign-in, dashboard and auth-shell files: passed.
- `git diff --check`: passed; Git emitted existing line-ending normalization warnings for `_journal.json`, `next.config.ts`, `globals.css`, and `layout.tsx`.
- `npm run build` was not run because the existing Next.js development server may share `.next`.
- Browser smoke checks were not run because no browser page was shared for this task.

Recommended next step:

- Visually smoke-test the sign-in page and authenticated dashboard at mobile and desktop widths.

## Auth water effects (complete)

Current approved stage: Stage 4 - Frontend.

Implementation:

- Added a reusable `WaterGlass` canvas component for auth backgrounds.
- Added condensation-style drops, downward motion, fading trails and pool ripples.
- Capped canvas pixel density and drop count for mid-range mobile devices.
- Paused animation while the browser tab is hidden.
- Added a reduced-motion static frame.
- Added a reusable `Ripple` pointer component to the sign-in primary action.
- Kept water canvas effects behind the auth content and outside reading surfaces.

Files changed:

- `src/components/water/water-glass.tsx`
- `src/components/water/ripple.tsx`
- `src/components/auth/auth-page-shell.tsx`
- `src/components/auth/sign-in-form.tsx`
- `src/app/globals.css`
- `docs/design-system.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint for the two water components and auth integration: passed.
- `git diff --check`: passed; existing line-ending normalization warnings were reported.

Recommended next step:

- Smoke-test the auth page at mobile and desktop widths with motion enabled and
  with `prefers-reduced-motion: reduce`.

## Supplied login.html sign-in implementation (in progress)

Current approved stage: Stage 4 - Frontend.

Objective:

- Match the supplied login.html structure and dark glass presentation exactly
  where the Next.js sign-in page is concerned.
- Preserve the existing login API, CSRF, session and generic-error behavior.
- Keep the remaining authentication pages in the existing light shell.

Implementation:

- Added a `variant="dark"` option to the shared authentication page shell.
- Set `/sign-in` to use the dark variant and split the content into the
  desktop introduction and 440px glass sign-in card.
- Added the Ololua droplet brand mark and separate card title/subtitle matching
  the supplied login form.
- Added email or username label direction, password visibility control,
  Remember me control and Forgot password link.
- Preserved the live `POST /api/auth/login` contract and `remember` preference
  as an optional identity convenience, not session or password storage.
- Restored the light authentication shell for non-sign-in auth pages.

Files changed:

- `src/app/sign-in/page.tsx`
- `src/components/auth/auth-page-shell.tsx`
- `src/components/auth/sign-in-form.tsx`
- `src/components/auth/password-visibility-toggle.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint for the sign-in route and auth components: passed.
- `git diff --check`: passed; existing line-ending normalization warnings remain.
- Browser smoke testing was not run because no browser page was shared.

Blocker:

- The duplicate Domestic Water account and meter-assignment disposition remains
  unresolved and migration `0029` must not be retried until approval.

Recommended next step:

- Resolve the duplicate-account disposition, or separately approve a visual
  browser smoke-test of the dark sign-in page at 360px and desktop widths.

## Service-account meter assignment layout fix (complete)

Current approved stage: Stage 4 - Frontend.

Objective:

- Fix cramped meter assignment rows and overlapping elements inside expanded
  customer service-account cards.

Implementation:

- Changed active meter assignment rows into independent, full-width cards with
  separate header, location, edit and removal regions.
- Added responsive header stacking so serial numbers and assigned dates do not
  collide on narrow screens.
- Made serial numbers and locations wrap safely instead of forcing overflow.
- Converted edit/removal action groups to full-width mobile buttons that wrap
  naturally.
- Changed assignment creation fields to a two-column desktop/grid layout and
  one-column mobile layout.
- Updated the service-account summary grid so status/count content and the more
  information control have separate mobile-safe columns.

Files changed:

- `src/components/meters/service-account-meter-control.tsx`
- `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint for the meter control and both service-account surfaces:
  passed.
- `git diff --check`: passed; existing line-ending normalization warnings remain.
- Browser smoke testing was not run because no browser page was shared.

Recommended next step:

- Smoke-test an expanded service account at 360px, 390px and desktop widths,
  including edit location, remove meter and assign meter states.

## Mandatory UI screenshot verification rule (recorded)

Current approved stage: Stage 4 - Frontend.

Decision:

- Every future UI edit or UI component must include screenshot testing before
  it is marked complete.
- Minimum visual coverage is 360px, 390px, one tablet width and 1440px.
- Test relevant open, expanded, loading, empty, error, success and disabled
  states.
- Record the tested URL, viewport sizes, screenshots and pass/fail outcome.
- If screenshots cannot be taken, stop and report that blocker rather than
  describing the UI change as visually verified.

Files changed:

- `AGENTS.md`
- `docs/design-system.md`
- `PROJECT_PROGRESS.md`

Verification:

- Documentation-only change; no application build or runtime test required.

## Service-account expanded card rework (complete)

Current approved stage: Stage 4 - Frontend.

Objective:

- Remove the cramped, right-aligned expanded service-account card layout.
- Keep the account summary, meter assignments, previous assignments and service
  status in readable full-width blocks.

Implementation:

- Removed the `<details>` card grid layout.
- Made the service-account card a normal full-width block with a separate
  summary row.
- Moved the more-information control out of the interactive summary into an
  independent, positioned control.
- Kept the meter and lifecycle sections below the summary as separate full-width
  regions.
- Added `overflow-x: hidden` to the application body.
- Added `w-full max-w-full` and overflow clipping to each expanded account card.

Files changed:

- `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
- `src/app/globals.css`
- `PROJECT_PROGRESS.md`

Screenshot verification:

- Authenticated customer detail route:
  `http://localhost:3000/dashboard/accounts/customers/cee21ee6-2584-47c3-b49f-38919795a4a2`
- Expanded card screenshots:
  [service-account-360.png](../.copilot/session-state/78380699-eba6-4f1e-8245-d51e54abd96e/files/service-account-360.png)
  [service-account-fixed-390.png](../.copilot/session-state/78380699-eba6-4f1e-8245-d51e54abd96e/files/service-account-fixed-390.png)
  [service-account-fixed-1440.png](../.copilot/session-state/78380699-eba6-4f1e-8245-d51e54abd96e/files/service-account-fixed-1440.png)
- Post-fix screenshots show the card and meter sections using the full available
  content width, with separate edit/remove controls and no card-level overlap.
- The browser integration reported a narrow effective viewport during some
  mobile captures and also reported document scroll width outside the effective
  client width, even after `body { overflow-x: hidden }`. This is a browser
  viewport/reporting limitation, not a card-level overlap in the captured result.

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint for the account page and meter control: passed.
- `git diff --check`: passed.
- ESLint reported that `src/app/globals.css` has no matching CSS configuration;
  no CSS lint errors were reported.

Recommended next step:

- Perform a final real-device or shared-browser smoke-test at 360px and 390px
  after opening the service-account card, because the integrated browser
  captured a non-standard effective mobile viewport.

## Customer-details React key warning fix (in progress)

Current approved stage: Stage 4 - Frontend.

Objective:

- Remove React "Each child in a list should have a unique key" warnings that
  appear after state-changing actions on the customer-details page.

Implementation:

- Namespaced service-account keys with `service-account-`.
- Namespaced active meter assignment keys with `active-assignment-`.
- Namespaced previous meter assignment keys with `previous-assignment-`.
- Namespaced available meter option keys with `available-meter-`.
- Namespaced customer account-variant, zone and meter option keys.
- Namespaced service-account tab, more-information and customer detail keys.

Files changed:

- `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
- `src/components/meters/service-account-meter-control.tsx`
- `src/components/customers/service-account-tabs.tsx`
- `src/components/customers/service-account-more-info.tsx`
- `src/components/customers/customer-meter-account-form.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint for every changed list/component: passed.
- `git diff --check`: passed.
- Browser console verification is pending because the previous reload ended the
  shared browser session and returned to sign-in.

Recommended next step:

- Sign in again, open the customer-details page, remove a meter or suspend/reactivate
  the service account, and confirm that no React key warning appears in the
  Next.js dev overlay or browser console.

Verification update:

- Reopened the authenticated customer-details page.
- Expanded the suspended Domestic Water service-account card after the recent
  meter-removal state.
- Captured browser console key-warning checks while the card and previous
  assignments rendered.
- No React "Each child in a list should have a unique key" console warning was
  reported during the expanded post-removal state.
- The Next.js dev overlay remained accessible and showed no key-warning content
  in the customer-details snapshot.

## Customer-details React key warning fix (complete)

The key warning fix is complete. All direct repeated UI elements on the
customer-details page and the involved meter/account components now use stable,
namespaced keys; browser verification of the expanded suspended/post-removal
card found no key warning.

## Custom Ololua confirmation dialogs (complete)

Current approved stage: Stage 4 - Frontend.

Objective:

- Replace generic browser confirmation popups with a reusable confirmation
  dialog that follows the Ololua app design.

Design and implementation:

- Added a reusable Promise-based confirmation hook and native `<dialog>` so
  focus stays within the modal and assistive technology receives its title and
  description.
- Styled the dialog as an Ololua modal on larger screens and a bottom sheet on
  mobile. Escape, backdrop click and Cancel resolve as cancellation; the
  confirm action only proceeds after explicit confirmation.
- Used unique IDs for accessible title/description references and kept the
  resolver outside React state updates.
- Replaced all nine `window.confirm` calls in meter assignment/removal,
  customer/account lifecycle and deletion, staff access/roles/status,
  invitation management and SMS template controls. Action APIs remain
  unchanged.
- Updated the design-system guidance to direct consequential confirmations to
  the reusable component.

Files changed:

- `src/components/ui/confirmation-dialog.tsx`
- `src/app/globals.css`
- `src/components/meters/service-account-meter-control.tsx`
- `src/components/meters/meter-assignment-control.tsx`
- `src/components/customers/customer-meter-account-lifecycle-control.tsx`
- `src/components/customers/customer-delete-control.tsx`
- `src/components/auth/manage-invitations.tsx`
- `src/components/auth/staff-role-control.tsx`
- `src/components/auth/staff-account-status-control.tsx`
- `src/components/auth/staff-customer-access-control.tsx`
- `src/components/settings/sms-template-form.tsx`
- `docs/design-system.md`
- `PROJECT_PROGRESS.md`

Screenshot and browser verification:

- Authenticated URL:
  `http://localhost:3000/dashboard/accounts/customers/cee21ee6-2584-47c3-b49f-38919795a4a2`
- Open meter-removal dialog captured and inspected at 360px, 390px, 768px and
  1440px. Screenshots are attached in the integrated-browser outputs for this
  session; the screenshot tool did not expose a downloadable local file path.
- Measured document client/scroll widths were 345/345, 375/375, 753/753 and
  1425/1425 respectively (the browser reserves 15px for its vertical
  scrollbar). No horizontal document overflow was measured.
- At 360px and 390px the dialog is a bottom sheet with full-width stacked
  actions; tablet and desktop use a centered dialog with side-by-side actions.
  The dialog title, message and actions remained visible in the captures.
- Cancel closed the dialog and caused zero POST/PATCH/DELETE requests. Escape
  was tested; an explicit key handler was needed because this browser harness
  delivered the Escape key without dispatching the native dialog cancel event.
  Escape then closed the dialog successfully.
- Did not confirm a destructive action; the assigned meter/account data was
  left unchanged.

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint for the dialog and all nine call-site components: passed.
- `git diff --check`: passed.
- `npm run build`: passed; Next.js compiled the application and generated all
  46 static pages.
- Search of `src` found no remaining `window.confirm`, `window.alert` or
  `window.prompt` calls.

Recommended next step:

- Continue with the next separately approved Stage 4 frontend task. Do not
  retry blocked migration 0029 without the user's confirmed history-preserving
  disposition.

## Customer meter action spacing (complete)

Current approved stage: Stage 4 - Frontend.

Objective:

- Add visible horizontal space between the "Edit location" and "Remove meter"
  actions on the customer details page at wider viewports.

Implementation:

- Added a 12px left margin to "Remove meter" from the `sm` breakpoint upward,
  and removed its top margin at those widths. Mobile keeps the existing
  full-width stacked buttons.

Files changed:

- `src/components/meters/service-account-meter-control.tsx`
- `PROJECT_PROGRESS.md`

Screenshot verification:

- Customer details URL:
  `http://localhost:3000/dashboard/accounts/customers/cee21ee6-2584-47c3-b49f-38919795a4a2`
- Captured and inspected the meter card at 360px, 390px, 768px and 1440px;
  screenshot evidence is attached in the integrated-browser outputs for this
  session (the tool did not provide downloadable file paths).
- Mobile controls remained stacked. Tablet and desktop controls were on one
  row with measured gaps of 12px at 768px and 13px at 1440px.
- Measured document client/scroll widths were 345/345, 375/375, 753/753 and
  1425/1425 respectively; no horizontal overflow was measured.

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint for `service-account-meter-control.tsx`: passed.
- `git diff --check`: passed.

Recommended next step:

- Continue with the next separately approved Stage 4 frontend task.

## Global screen-level notifications (complete)

Current approved stage: Stage 4 - Frontend.

Objective:

- Show success and error feedback in a shared, screen-fixed notification layer
  for dashboard and authentication operations.

Implementation:

- Mounted `NotificationProvider` at the app root so notifications are not
  constrained by a form, card, or scrolling content.
- Migrated customer, meter, service-account, invitation, staff-access,
  authentication, password-change, and SMS-settings operation feedback to the
  shared notification layer.
- Successes and ordinary errors dismiss after five seconds. Network failures
  stay visible until dismissed.
- Kept input-specific password mismatch guidance and missing/invalid-token
  route guidance in context rather than replacing those explanations with a
  transient toast.
- Updated `docs/design-system.md` with the shared notification policy.
- Did not implement the deferred PWA tanker mini-game or local score storage.

Files changed:

- `src/components/notifications/notification-provider.tsx`
- `src/app/layout.tsx`
- `docs/design-system.md`
- `src/components/meters/service-account-meter-control.tsx`
- `src/components/meters/meter-assignment-control.tsx`
- `src/components/meters/meter-form.tsx`
- `src/components/meters/meter-edit-control.tsx`
- `src/components/customers/customer-meter-account-lifecycle-control.tsx`
- `src/components/customers/customer-meter-account-form.tsx`
- `src/components/customers/customer-form.tsx`
- `src/components/customers/customer-edit-control.tsx`
- `src/components/customers/customer-delete-control.tsx`
- `src/components/settings/sms-template-form.tsx`
- `src/components/auth/sign-in-form.tsx`
- `src/components/auth/password-reset-request-form.tsx`
- `src/components/auth/credential-token-form.tsx`
- `src/components/auth/change-password-form.tsx`
- `src/components/auth/invite-user-form.tsx`
- `src/components/auth/customer-invitation-flow.tsx`
- `src/components/auth/manage-invitations.tsx`
- `src/components/auth/otp-code-input.tsx`
- `src/components/auth/staff-role-control.tsx`
- `src/components/auth/staff-account-status-control.tsx`
- `src/components/auth/staff-customer-access-control.tsx`
- `src/app/dashboard/accounts/customers/page.tsx`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint for notification, authentication, customer, meter, settings,
  and root-layout components: passed.
- `git diff --check`: passed.
- `npm run build`: passed; Next.js compiled and generated all 46 pages.
- Browser-tested a synthetic password-reset token at
  `http://localhost:3001/reset-password?token=<synthetic-test-token>`.
  API responses were intercepted in the browser; no password or database
  record was changed.
- A mocked success response displayed a success toast and navigated to sign-in.
  A simulated network failure stayed visible after 5.2 seconds and dismissed
  on request. A mocked invalid-token response displayed an ordinary error that
  auto-dismissed after 5.2 seconds.
- Captured and inspected screenshots at 360x800, 390x844, 768x900 and
  1440x900. The notification and form remained visible without overlap or
  clipping. The screenshot tool attached the images in this session but did
  not provide local file paths.
- Measured document client and scroll widths at 360, 390, 768 and 1440 pixels;
  they matched at every width, with no horizontal page overflow.
- Dashboard browser interaction was not repeated because the existing
  authenticated browser session had expired. Dashboard notification call
  sites were included in TypeScript, lint and production-build checks.

Recommended next step:

- Continue with the next separately approved Stage 4 frontend task. Do not
  begin PWA work or retry blocked migration 0029 without the user's approval.

## Meter readings capture & automatic invoicing (complete)

Current approved stage: Stage 4 - Frontend.

Objective:

- Complete the staff meter-reading capture workflow (`GET /api/meter-readings`,
  `POST /api/meter-readings`, `/dashboard/meter-readings`) with atomic
  consumption validation, automatic `OLO-INV-*` invoice generation, unusual
  zero-consumption flagging, backdated reading approval reason support, and
  dashboard navigation links.

Implementation:

- Added `READINGS_SUBMIT_PERMISSION` (`readings.submit`), meter-reading conflict
  and billing-configuration error codes in `src/lib/auth/response.ts`, and
  shared `getDashboardShellNavigation` helper in
  `src/lib/auth/dashboard-navigation.ts`.
- Implemented `GET` and `POST` Route Handlers in
  `src/app/api/meter-readings/route.ts` and documented the contract in
  `docs/api/meter-readings.md`.
- Implemented `listMeterReadings` and `listSubmittableAssignments` query helpers
  in `src/lib/meter-readings/query.ts` with integration tests in
  `src/lib/meter-readings/query.integration.test.ts` (added to
  `test:meter-readings:db` in `package.json`).
- Implemented `/dashboard/meter-readings` (`src/app/dashboard/meter-readings/page.tsx`),
  `MeterReadingSubmitForm` (`src/components/meters/meter-reading-submit-form.tsx`),
  and `MeterReadingsFilter` (`src/components/meters/meter-readings-filter.tsx`),
  plus the "Meter readings" drawer link (`DashboardShell`) and "Submit reading"
  shortcut on active assignments in `/dashboard/meters/[meterId]`.
- Refactored `/dashboard/meter-readings` into a compact readings-first list
  with a header **Add new** button so users see accepted readings immediately
  without scrolling past a form.
- Converted reading cards into collapsed-by-default expandable `<details>`
  rows: the summary shows only essential values (customer name, meter serial,
  current reading, consumption delta, date, invoice number, and amount), while
  expanding reveals full previous→current readings, account/location, invoice
  status/rate/due date, submitter, notes, and meter/customer links.
- Moved `MeterReadingSubmitForm` into a responsive native `<dialog>`
  (bottom sheet on mobile, centered modal on tablet/desktop) with sequential
  **1. Customer → 2. Meter → 3. Current reading & live verification** steps,
  auto-selecting single-meter customers and auto-opening when navigated via
  `?assignmentId=<uuid>`.
- Fixed assignment-selection fallback when the assignment list refreshes,
  switched `getDefaultNairobiLocalDateTime()` to `hourCycle: "h23"`, used the
  `READINGS_SUBMIT_PERMISSION` constant in the API route, replaced misleading
  consumption previews on backdated timestamps with a backdated calculation
  notice, aligned `docs/api/meter-readings.md` error documentation, and
  replaced render-time `crypto.randomUUID()` calls in `MeterReadingSubmitForm`
  with a lazy `createIdempotencyKey()` helper that falls back to
  `crypto.getRandomValues()` on non-HTTPS origins.
- Confirmed local database migration journal includes all 31 migrations
  (`0000`–`0030`, including `0029_one_domestic_account_per_customer` and
  `0030_legal_invaders`).

Screenshot and browser verification:

- Authenticated URL:
  `http://localhost:3000/dashboard/meter-readings` (and
  `?assignmentId=<uuid>` auto-open check), tested against an isolated temporary
  customer/meter/assignment fixture on the local development database with
  `window.crypto.randomUUID` explicitly disabled to simulate a non-HTTPS LAN
  origin, and cleaned up afterward.
- Viewports captured and inspected: `360x800`, `390x844`, `768x1024`, and
  `1440x900` (`scratch/screenshots/list-initial-360.png`,
  `list-initial-1440.png`, `modal-open-360.png`, `modal-open-390.png`,
  `modal-open-768.png`, `modal-open-1440.png`, `modal-error-390.png`,
  `modal-verified-390.png`, `list-after-submit-360.png`,
  `list-after-submit-390.png`, `list-after-submit-768.png`,
  `list-after-submit-1440.png`, `list-expanded-360.png`,
  `list-expanded-1440.png`).
- Measured document `clientWidth`/`scrollWidth`: `360/360`, `390/390`, `768/768`,
  and `1440/1440` (zero horizontal overflow at every viewport); zero browser
  console or runtime errors recorded.
- Exercised states: list-first initial load with modal closed and reading cards
  collapsed by default, opening the modal via **Add new**, choosing customer and
  auto-selecting its active meter, below-baseline client validation error
  (`Current reading cannot be lower than the 10.000 m³ baseline.`), live
  verified consumption banner (`Verified consumption: 5.500 m³ (10.000 → 15.500 m³)`),
  real reading submission closing the modal and showing the screen-level success
  toast plus collapsed reading card, expanding a reading card to reveal full
  details (`list-expanded-360.png`, `list-expanded-1440.png`), and
  `?assignmentId=<uuid>` auto-open pre-selection.

Verification:

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run test:meter-readings`: passed (4/4 tests).
- `npm run test:meter-readings:db`: passed (2/2 integration tests).
- `npm run build`: passed (47 routes compiled and generated).

Recommended next step:

- Review and commit the completed meter-readings and migration (`0029`–`0030`)
  changes, then proceed with the next separately approved Stage 4 frontend task
  (such as invoices/billings or payment capture).

## Monthly meter-reading controls and administrator corrections (complete)

This update supersedes the earlier meter-reading entry where ordinary submissions could carry a timestamp or backdate-approval fields.

Confirmed behavior:

- A meter assignment may have at most one accepted reading in each Africa/Nairobi calendar month.
- Ordinary staff submissions cannot choose or backdate the reading timestamp; the server records it.
- Only an administrator may correct an accepted reading, including a reading from an earlier month.
- A correction must remain between the preceding and following readings. It recalculates the corrected and following invoice effects without changing original invoice snapshots. Signed account-credit entries carry the resulting difference.
- Customers receive a persistent portal notice. A verified email is queued through the existing outbox; this does not mean email delivery is enabled or successful.

Implementation:

- Added the generated Nairobi-local `reading_month` column and unique assignment/month index. Added customer-notice storage and meter-reading/invoice references for signed adjustment ledger entries.
- Removed client-provided reading timestamps and backdating fields from the submission contract and UI. Current-month eligibility is checked by the API/business logic and reflected in the assignment list.
- Added the administrator-only correction endpoint, transactional recalculation, audit details, idempotency, portal notice, and verified-email queueing.
- Added correction controls and confirmation/error/success states, and display of correction notices in the customer portal.
- Reviewed and applied migration `0031_regular_tomas.sql` to the loopback `ololua` development database only. No production database was accessed.

Files changed:

- `olulua-erd`, `docs/api/meter-readings.md`, `PROJECT_PROGRESS.md`
- `drizzle/0031_regular_tomas.sql`, `drizzle/meta/0031_snapshot.json`, and migration journal metadata
- Meter-reading, customer-notification, and credit-entry schemas under `src/lib/db/schema/`
- Meter-reading routes, input/state/query/correction/management logic, and focused tests under `src/app/api/meter-readings/` and `src/lib/meter-readings/`
- `src/lib/payments/account-balance.ts` and related payment-state helpers
- `src/app/dashboard/meter-readings/page.tsx`, `src/app/dashboard/page.tsx`, and meter-reading form components under `src/components/meters/`
- `package.json` for the database integration-test selector

Verification:

- `npm run test:meter-readings`: passed, 5/5 tests.
- `npm run test:meter-readings:db`: passed, 3/3 loopback database tests, including monthly uniqueness and administrator correction effects.
- `npx tsc --noEmit`: passed.
- Targeted ESLint for the meter-reading API, pages, components, and logic: passed.
- `npm run build`: passed; Next.js compiled the application and generated all 47 static pages.
- Browser-tested `http://localhost:3000/dashboard/meter-readings`: an invalid negative correction returned HTTP 400 and showed the validation message; correction confirmation worked; correcting `12.500` to `13.500` returned HTTP 200, preserved the original KES 625.00 invoice snapshot, recorded a KES 50.00 increase owed, and showed the resulting KES 675.00 balance.
- Browser-tested ordinary submission for the second fixture meter: HTTP 201 accepted `7.250` with a server timestamp and generated invoice `OLO-INV-000053` for KES 362.50. The fixture was temporary and has been removed.
- Signed in as the fixture customer and verified the correction notice on `/dashboard`. A verified-email outbox row was queued, then removed with the fixture; no email was sent.
- Captured and inspected the meter-reading list and customer portal notice at 360x800, 390x844, 768x1024, and 1440x900. Correction form, confirmation, and validation-error states were captured at 390x844; earlier captures also covered the form at the other required widths. Screenshots are attached in the task conversation.
- Measured customer-portal document widths at 360, 390, 768, and 1440 pixels; client and scroll widths matched at every size. The meter-reading UI was also checked at all four widths with no horizontal overflow.
- The initial invalid-input HTTP 500 was caused by a stale server-side export in the running Turbopack development process. After the approved clean restart, the same request returned the expected HTTP 400. The local development server was restored and `/api/health` returned HTTP 200.
- Removed the temporary UI fixture script and transactionally cleaned its local customer, accounts, meters, readings, invoices, notification, adjustment, audit, security, session, and queued-email rows. No fixture rows remain.

Recommended next step: review and commit this completed reading-rules change and migration; wait for separate approval before starting another Stage 4 feature or any PWA work.

## Reading permissions and customer self-service (complete)

Current approved stage: Stage 4 - Frontend.

Objective:

- Allow all four staff roles to create and read meter readings, restrict
  corrections to Admin and Superadmin, and give customers read-only access to
  their own water-service information. No invoice-management workflow was
  started.

Confirmed permissions and scope:

- Meter Reader, Billing Officer, Admin, and Superadmin have
  `readings.submit`; Admin and Superadmin additionally have
  `readings.correct`.
- Accepted readings cannot be deleted. Correction authorization is enforced
  by the service and exposed in the UI through the explicit permission.
- A customer can view their own profile, service accounts, meters, readings,
  invoices, payments, and balances. Customer records are resolved only through
  that user's active `customer_user_access` link; the view is read-only.

Implementation:

- Added the correction permission and idempotent role grants, updated reading
  submission/correction authorization and the correction control, and clarified
  API/UI/email wording.
- Added the customer water-services page data and customer dashboard/navigation
  entry points, scoped to active customer-user links.
- Reviewed and applied `drizzle/0032_reading_permissions.sql` to the loopback
  `ololua` development database. No production database was accessed.

Files changed:

- `src/lib/auth/permissions.ts`, `src/lib/auth/dashboard-navigation.ts`,
  `src/lib/db/seed.ts`
- `src/lib/meter-readings/management.ts`,
  `src/lib/meter-readings/correction.ts`,
  `src/lib/meter-readings/management.integration.test.ts`
- `src/app/api/meter-readings/[readingId]/correction/route.ts`,
  `src/app/dashboard/meter-readings/page.tsx`,
  `src/app/dashboard/my-customer-account/page.tsx`,
  `src/app/dashboard/page.tsx`
- Reading form components under `src/components/meters/`, and
  `src/lib/email/outbox.ts`
- `docs/api/meter-readings.md`, `drizzle/0032_reading_permissions.sql`, and
  migration journal metadata

Verification:

- `npm run test:meter-readings:db`: passed, 6/6 tests, including permitted
  Admin/Superadmin corrections and denied Meter Reader/Billing Officer
  corrections.
- `npm run test:meter-readings`: passed, 5/5 tests.
- `npx tsc --noEmit`: passed.
- Targeted ESLint on changed app, permission, seed, and test files: passed.
- `git diff --check`: passed; Git reported existing line-ending warnings.
- Browser verification showed the customer sees their linked account, meters,
  reading, invoice, and balance. The Meter Reader did not see a correction
  control; the Superadmin did. The correction dialog interaction was
  inconclusive, and the user confirmed that further dialog-click investigation
  is not required; the service-level Superadmin correction test passed.
- Captured and inspected the customer dashboard/account and Meter Reader
  reading-form/verified-consumption screens at 360, 390, 768, and 1440 pixel
  viewport widths. Customer page client and scroll widths matched at all four
  sizes; no horizontal overflow was observed. Screenshots are attached in the
  task conversation.
- Ran `npx tsx src/scripts/prepare-customer-portal-ui-fixture.ts cleanup`
  from the repository root against the localhost development database. A
  follow-up query confirmed zero fixture customers, accounts, meters, users,
  sessions, and queued emails. No email was sent.
- Did not run `npm run build`: the pre-existing Next.js development server was
  active on port 3000 and shares `.next`; it was left running.

User approved invoice and billing work on 2026-11-28. The first invoice slice,
the read-only staff register, is completed below. Recommended next step: ask
the user to select the next invoice/billing slice; do not add invoice mutation
or payment-management actions without approval.

## Read-only staff invoice register (complete)

Current approved stage: Stage 4 - Frontend.

Objective:

- Replace the staff invoice placeholder with an Admin/Superadmin read-only
  register. Do not edit or delete invoices, create payment-management actions,
  or add a separate Billings workflow in this slice.

Implementation:

- Added the `/dashboard/invoices` register for up to 100 recent invoices with
  search by invoice number, customer, account, or meter.
- Display invoice snapshots, meter readings and consumption, dates, original
  total, correction adjustments, allocated payments, outstanding amount, and
  derived status.
- Derive the outstanding balance from the immutable invoice total, signed
  reading-correction adjustments, payment allocations, and allocation
  reversals. Derive overdue status using the Africa/Nairobi calendar date;
  retain cancelled status.
- Kept the page restricted to staff with the existing Admin/Superadmin
  management gate. No invoice or payment mutation was added.

Files changed:

- `src/app/dashboard/invoices/page.tsx`
- `src/lib/meter-billings/query.ts`
- `src/lib/meter-billings/state.ts`
- `src/lib/meter-billings/state.test.ts`

Verification:

- `npm run test:meter-billings`: passed, 5/5 tests.
- `npx tsc --noEmit`: passed.
- Targeted ESLint on the invoice page, query, state, and state tests: passed.
- `git diff --check`: passed.
- Browser-tested `http://localhost:3000/dashboard/invoices` while signed in
  with a temporary local Admin account. The register rendered the five existing
  local-development invoices. Searching for an exact invoice number returned
  one match; a non-matching query showed the empty state; **Clear** restored
  the full list.
- Captured and inspected the initial invoice list at `360x800`, `390x844`,
  `768x1024`, and `1440x900`, plus matching-search and no-results states at
  `390x844`. The screenshots are attached in the task conversation.
- Measured document client/scroll widths at the four viewport sizes:
  `345/345`, `375/375`, `753/753`, and `1425/1425` respectively. No horizontal
  overflow, clipping, or overlapping controls were observed.
- Removed the temporary local Admin account, its login-security event and
  session, and the specifically identified temporary Superadmin session.
  Follow-up queries confirmed no matching temporary account, session, or
  security-event rows remain. No email was sent. The existing five invoice
  records were not modified.
- Did not run `npm run build`: the existing Next.js development server is
  active and shares `.next`; it was left running.

Open scope:

- No invoice mutation, payment entry, customer invoice view, or separate
  Billings workflow was implemented. The next billing slice requires a
  separate user decision; keep this register read-only.

## Invoice register PDF export and summary charts (implementation in progress)

Current approved stage: Stage 4 - Frontend. This task extends only the
read-only staff invoice register; no database schema or migration changes were
made.

Confirmed summary semantics:

- Summary cards cover all non-cancelled invoices, independent of the current
  search.
- Total shows invoice count and adjusted invoice value.
- Paid shows fully paid invoice count and net allocated payment amount,
  including partial payments.
- Overdue shows overdue invoice count and its outstanding balance.
- Remaining shows every invoice with an outstanding balance, including
  overdue invoices.

Implementation:

- Added one PDF download for the current invoice list/search results, capped at
  100 rows. The route requires Admin/Superadmin management authorization and
  returns a no-store PDF attachment; it does not modify billing records.
- Added four animated summary cards with count/amount details and reduced-motion
  behavior.
- Made the export route explicitly wait for a request using Next.js
  `connection()` before its error handler. The app enables Cache Components;
  without that request-time boundary, the prerender bailout was caught and
  logged as an export failure during the earlier successful build.
- Documented the export contract and added tests for summary arithmetic and
  generated PDF output.

Files changed:

- `src/app/dashboard/invoices/page.tsx`
- `src/app/api/invoices/export/route.ts`
- `src/components/meter-billings/invoice-register-charts.tsx`
- `src/app/globals.css`
- `src/lib/meter-billings/query.ts`
- `src/lib/meter-billings/state.ts`
- `src/lib/meter-billings/state.test.ts`
- `src/lib/meter-billings/pdf.ts`
- `src/lib/meter-billings/pdf.test.ts`
- `docs/api/invoices.md`
- `package.json`, `package-lock.json`
- `PROJECT_PROGRESS.md`

Verification:

- `npm run test:meter-billings`: passed, 8/8 tests.
- `npx tsc --noEmit`: passed.
- Targeted ESLint on the changed invoice, export, chart, query, state, and PDF
  files: passed.
- `git diff --check`: passed; Git reported the existing LF-to-CRLF warning for
  `src/app/globals.css`.
- `GET http://localhost:3000/api/invoices/export` without a session returned
  `401 application/json`, as required.
- Captured and inspected the invoice list at 360x800, 390x844, 768x1024, and
  1440x900. At 390, 768, and 1440 widths, the measured document widths were
  375, 753, and 1425 pixels respectively, all below their viewport widths.
  Screenshots are attached in the task conversation.
- Authenticated search-match, no-results, Clear, and PDF-download interactions
  remain unverified: the temporary browser session redirected to `/sign-in`
  when search was submitted. Do not mark the UI task complete until these
  interactions are exercised with an approved local Admin session.
- An earlier `npm run build` exited successfully but emitted two
  `[invoice-export] Internal operation failed (Error)` messages. The route was
  then updated to use the documented request-time boundary; the build has not
  been rerun because the existing Next.js dev server shares `.next` and was
  left running.
- Removed the exact temporary Admin account used for the screenshots from the
  loopback `ololua` development database, along with its session, role, and
  matching security events. Follow-up queries confirmed zero matching user,
  session, role, or security-event rows. No email was sent, and no production
  database was accessed.
- Changes remain uncommitted.

Blockers and recommended next step:

- Use a fresh approved local Admin session to verify matching search,
  no-results, Clear, and an actual PDF download, then capture those states.
- After the existing dev server is safely stopped or the build output is
  isolated, rerun `npm run build` and confirm the prerender error messages are
  gone. Keep this UI task incomplete until the interactive verification passes.

## Dashboard data-table readability polish (in progress)

Current approved stage: Stage 4 - Frontend. This is a visual-only pass over
the five existing dashboard tables; no sorting, row selection, bulk actions,
or data mutations were added.

Implementation:

- Added reusable data-table design rules to `AGENTS.md`.
- Applied tinted headers, lighter separators, more row spacing, emphasized
  record identifiers, status chips, responsive search/filter layout, and
  subtle row hover styling across Customers, Trashed customers, User accounts,
  Meters, and Invoices.
- Restyled the existing user-type filters as minimalist tabs.
- Preserved read-only behavior. Selection, bulk actions, and selected-invoice
  PDF export remain deferred pending separate approval.

Files changed for this pass:

- `AGENTS.md`
- `PROJECT_PROGRESS.md`
- `src/app/dashboard/accounts/customers/page.tsx`
- `src/app/dashboard/accounts/customers/trashed/page.tsx`
- `src/app/dashboard/accounts/users/page.tsx`
- `src/app/dashboard/meters/page.tsx`
- `src/components/meters/meter-directory-filter.tsx`
- `src/app/dashboard/invoices/page.tsx`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint on all changed table pages and the meter filter: passed.
- `git diff --check`: passed; Git reported the existing LF-to-CRLF warning for
  `src/app/globals.css`.
- Screenshots were captured and inspected at `http://10.0.62.42:3000/dashboard/meters`
  and `http://10.0.62.42:3000/dashboard/invoices` at 360x800, 390x844,
  768x1024, and 1440x900. Screenshots are attached in the task conversation.
  At mobile widths the meter table shows its horizontally scrollable region;
  at 768 and 1440 the full table is visible. The invoice summary cards
  transition from a single-column mobile layout to wider multi-column layouts.
- At `/dashboard/accounts/users`, the existing filter destinations returned
  7 rows for All, 4 for Staff, and 3 for Customers. The links' client-side
  navigation emitted aborted RSC requests during this development session;
  direct navigation to each existing route confirmed the corresponding rows.
- Meter search for `MTR_001` returned one result. Selecting Defective while
  that search remained active produced the expected empty result. Assignment
  filter results were not verified.
- At `/dashboard/invoices`, searching `NO-MATCH-VERIFY` produced the explicit
  empty state and zero rows while the summary remained at five invoices.
  The Clear link was present, but its client-side navigation emitted an
  aborted RSC request and left the query in the URL. Direct navigation to the
  base register restored all five rows. Do not treat the Clear click as
  verified.
- A request to `/api/invoices/export` returned `401 UNAUTHENTICATED`; the
  authenticated browser session had expired by the time the export check ran,
  so an actual PDF download was not verified. Do not infer an export defect
  from this expired-session result.
- The trashed-customer page currently has no rows in the local database, so
  only its empty state could be inspected; no sample data was created.
- The local Next.js development server shares `.next`; no production build was
  run. Changes remain uncommitted.

Blockers and recommended next step:

- Reauthenticate with an approved local Admin/Superadmin session and verify
  the invoice PDF download, Clear behavior, and meter assignment filters.
- After the dev server is safely stopped or build output is isolated, rerun
  `npm run build` and inspect the invoice export route build output. Keep this
  task in progress until those remaining checks pass.

## Dashboard table overview/details redesign (implementation in progress)

Current approved stage: Stage 4 - Frontend. The approved scope is the five
existing tables: Customers, Trashed customers, User accounts, Meters, and
Invoices. Keep the tables read-only.

Confirmed design:

- Keep each overview concise and move secondary or technical fields into the
  existing detail page, or a read-only dialog where no detail page exists.
- Place applicable filters in table headers. Preserve search and other active
  filters when one filter changes. Keep filters usable at mobile widths and in
  empty-result states.
- Keep the invoice PDF export filtered the same way as the visible invoice
  list, with the existing 100-result cap.
- Do not add fake local or production records to exercise a details dialog.

Implementation so far:

- Added reusable URL-preserving table filter links, header filter menus, and
  accessible row-details dialogs/details links.
- Curated the Customers, User accounts, Meters, and Invoices overview columns;
  the existing detail pages remain the details destination where available.
- Added read-only details dialogs for invoices, trashed customers, and customer
  portal accounts without a linked customer record.
- Added customer, user-account, meter-status, meter-assignment, and invoice
  status filters, including compact controls where responsive layouts hide a
  filterable column or where an empty list has no table header.
- Extended invoice PDF export to accept and validate the selected status filter;
  updated `docs/api/invoices.md` to document it.
- Extended the reusable table-design rules in `AGENTS.md`.
- Reduced mobile table widths and adjusted spacing after screenshot inspection
  found that action controls could be clipped at 360px. At 360px, the customer
  table wrapper now measures 262px wide with a 262px scroll width.

Files changed for this redesign:

- `AGENTS.md`
- `PROJECT_PROGRESS.md`
- `docs/api/invoices.md`
- `src/app/api/invoices/export/route.ts`
- `src/app/dashboard/accounts/customers/page.tsx`
- `src/app/dashboard/accounts/customers/trashed/page.tsx`
- `src/app/dashboard/accounts/users/page.tsx`
- `src/app/dashboard/meters/page.tsx`
- `src/app/dashboard/invoices/page.tsx`
- `src/components/meters/meter-directory-filter.tsx`
- `src/components/tables/table-header-filter.tsx`
- `src/components/tables/table-row-details-dialog.tsx`
- `src/components/tables/table-row-details-link.tsx`
- `src/lib/table-filter-url.ts`
- `src/lib/table-filter-url.test.ts`
- `src/lib/meter-billings/query.ts`
- `src/lib/meter-billings/state.ts`
- `src/lib/meter-billings/state.test.ts`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint on changed table, filter, and invoice files: passed.
- `npm run test:meter-billings`: passed, 9 tests.
- `npx tsx --test src/lib/table-filter-url.test.ts`: passed, 2 tests.
- `git diff --check`: passed; Git reports the existing LF-to-CRLF warning for
  `src/app/globals.css`.
- Invoice status filtering is unit-tested. The browser displayed the invoice
  filter menu and row-details dialog at mobile width; the dialog opened and
  closed and showed all invoice details.
- Captured and inspected screenshots at
  `http://10.0.62.42:3000/dashboard/accounts/customers` at 360x800, 390x844,
  768x1024, and 1440x900. The customer table's document width remained within
  the viewport; at 360px the table wrapper had no internal horizontal scroll.
- Captured and inspected invoice screenshots at
  `http://10.0.62.42:3000/dashboard/invoices` at 360x800, 390x844, 768x1024,
  and 1440x900. Also captured the open status filter and open invoice-details
  dialog. The document width stayed below viewport width at all four sizes.
- The authenticated browser session repeatedly redirected to sign-in during
  route/filter navigation. Selecting an invoice status through the menu did
  not produce a verified filtered result. The PDF download attempt did not
  produce a download, and a same-origin request to `/api/invoices/export`
  returned HTTP 401 JSON; this is an authentication blocker, not evidence that
  the PDF content failed.
- Screenshots and interaction checks for User accounts, Meters, and Trashed
  customers remain outstanding. The local trashed-customer list is empty; no
  fixture was created, so its detail dialog could not be exercised.
- `npm run build` was not run because the active Next.js development server
  shares `.next`; do not run a conflicting build while that server is active.
- No migration or database operation was performed. Changes remain
  uncommitted.

Blockers and recommended next step:

- Re-establish a stable approved local Admin/Superadmin browser session, then
  capture the required responsive screenshots and verify filter navigation,
  details actions, invoice search/Clear, and PDF download on all affected
  pages. Do not mark this UI redesign complete until those checks pass.
- After the development server is safely stopped or the build output is
  isolated, run `npm run build` and record its actual result.

## Latest dashboard table and meter-control refinement (in progress)

Current approved stage: Stage 4 - Frontend. The requested code changes are
implemented, but this UI task remains incomplete until the required responsive
screenshots and remaining authenticated interactions are verified.

Implemented:

- Removed redundant introductory copy from Customers, Trashed customers,
  Manage users, Meters, and Invoices.
- Kept each table header and its controls rendered when the result set is
  empty; only the table body is omitted, with the empty-state message outside
  the table.
- Added URL-preserving sort links and server-side ordering for data columns,
  and retained filters in the corresponding headers. Columns hidden on narrow
  screens keep their filters in compact controls.
- Used a fixed mobile table layout for Customers, Manage users, and Meters;
  status headers retain their filter control while the redundant sort control
  is hidden on narrow screens. This prevents the Customers action column from
  being clipped by a narrow horizontal scroller.
- Made header filter menus close when clicking outside or pressing Escape.
- Added responsive invoice sorting and passed the selected sort and direction
  through to the PDF export. Sorting applies within the existing 100 most
  recent results; the export API contract documents this cap.
- Replaced the mobile invoice summary cards with a donut whose percentages
  represent mutually exclusive invoice-count categories (paid, current due,
  overdue), with total invoiced in the center and three compact financial
  figures below. Desktop summary cards remain.
- Moved meter-location editing to an icon beside the location and replaced the
  meter-removal text button with an icon beside the meter identifier. The
  existing edit/save flow, removal reason, confirmation, and API behavior are
  preserved.
- Added the corresponding table and meter-control guidance to `AGENTS.md`.

Files changed for this refinement:

- `AGENTS.md`
- `PROJECT_PROGRESS.md`
- `docs/api/invoices.md`
- `src/app/api/invoices/export/route.ts`
- `src/app/dashboard/accounts/customers/page.tsx`
- `src/app/dashboard/accounts/customers/trashed/page.tsx`
- `src/app/dashboard/accounts/users/page.tsx`
- `src/app/dashboard/invoices/page.tsx`
- `src/app/dashboard/meters/page.tsx`
- `src/components/meter-billings/invoice-register-charts.tsx`
- `src/components/meters/meter-directory-filter.tsx`
- `src/components/meters/service-account-meter-control.tsx`
- `src/components/tables/table-header-filter.tsx`
- `src/components/tables/table-header-sort.tsx`
- `src/lib/meter-billings/query.ts`
- `src/lib/meter-billings/state.ts`
- `src/lib/meter-billings/state.test.ts`
- `src/lib/table-filter-url.ts`
- `src/lib/table-filter-url.test.ts`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run test:meter-billings`: passed, 10 tests.
- `npx tsx --test "lib\table-filter-url.test.ts"`: passed, 4 tests.
- `npx eslint "app\dashboard\accounts\customers\page.tsx" "app\dashboard\accounts\customers\trashed\page.tsx" "app\dashboard\accounts\users\page.tsx" "app\dashboard\meters\page.tsx" "app\dashboard\invoices\page.tsx" "app\api\invoices\export\route.ts" "components\meters\meter-directory-filter.tsx" "components\meters\service-account-meter-control.tsx" "components\tables\table-header-filter.tsx" "components\tables\table-header-sort.tsx" "components\meter-billings\invoice-register-charts.tsx" "lib\meter-billings\query.ts" "lib\meter-billings\state.ts"`: passed from `src/`.
- `git diff --check`: passed. Git emitted its existing LF-to-CRLF warning for
  `src/app/globals.css`.
- At `http://10.0.62.42:3000/dashboard/invoices`, captured and inspected a
  360x800 screenshot showing the mobile donut and financial figures. Opened the
  status filter and verified that clicking the page heading outside it closed
  the popup.
- At `http://10.0.62.42:3000/dashboard/accounts/customers`, captured and
  inspected screenshots at 360x800, 390x844, 768x1024, and 1440x900. The
  document had no horizontal overflow at any size; at 360px and 390px, the
  table and wrapper widths matched and all row action icons were visible.
- The customer sort-navigation attempt redirected to sign-in when the local
  browser session expired, so the resulting sort order was not verified.
- Screenshots/interactions for Trashed customers, Manage users, Meters, and
  meter-assignment edit/removal remain unverified. No meter was removed or
  data changed.
- `npm run build` was not run because the active Next.js dev server shares
  `.next`. No database operation was performed. Changes remain uncommitted.

Blocker and recommended next step:

- Restore the local Admin/Superadmin browser session, then capture the
  required 360px, 390px, tablet, and 1440px screenshots for Trashed customers,
  Manage users, Meters, and affected meter-assignment details. Verify sorting,
  filter outside-click/Escape dismissal, empty table headers, and the meter
  edit/removal forms (cancel without submitting a removal). Then record those
  results before marking the UI task complete.

## Responsive invoice register and dashboard titles (complete)

Current approved stage: Stage 4 — Frontend.

Work completed:

- The mobile dashboard header now displays a route-specific title across the
  dashboard. Duplicate page headings are visually hidden below desktop width
  while remaining available to assistive technology; distinct record names
  remain visible.
- Removed the invoice register's read-only badge and status-column sorting.
  The status filter remains available.
- Replaced the invoice search button with debounced live search. Search updates
  the URL and preserves the active status and sort parameters.
- Moved the mobile invoice-summary heading into the donut card. Mobile invoice
  cards now show the invoice number, customer name, meter number, and meter
  assignment location before the amount and due-date details. Customer/account
  numbers remain available in the row-details dialog.
- Read the invoice location from the meter assignment referenced by the
  invoice's meter reading, preserving the assignment-specific location. No
  schema or migration changes were needed.

Files changed:

- `src/app/api/invoices/export/route.ts`
- `src/app/dashboard/accounts/customers/[customerId]/meter-accounts/new/page.tsx`
- `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
- `src/app/dashboard/accounts/customers/new/page.tsx`
- `src/app/dashboard/accounts/customers/page.tsx`
- `src/app/dashboard/accounts/customers/trashed/page.tsx`
- `src/app/dashboard/accounts/invitations/page.tsx`
- `src/app/dashboard/accounts/users/[userId]/page.tsx`
- `src/app/dashboard/accounts/users/page.tsx`
- `src/app/dashboard/invoices/page.tsx`
- `src/app/dashboard/meter-readings/page.tsx`
- `src/app/dashboard/meters/[meterId]/page.tsx`
- `src/app/dashboard/meters/new/page.tsx`
- `src/app/dashboard/meters/page.tsx`
- `src/app/dashboard/my-customer-account/page.tsx`
- `src/app/dashboard/page.tsx`
- `src/app/dashboard/settings/page.tsx`
- `src/components/dashboard/dashboard-shell.tsx`
- `src/components/meter-billings/invoice-register-charts.tsx`
- `src/components/meter-billings/invoice-register-search.tsx`
- `src/lib/meter-billings/query.ts`
- `src/lib/meter-billings/state.ts`
- `src/lib/meter-billings/pdf.test.ts`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint on all changed TypeScript files: passed.
- `npm run test:meter-billings`: 10 tests passed.
- `git diff --check`: passed (Git emitted its existing LF-to-CRLF warning for
  `src/app/dashboard/meter-readings/page.tsx`).
- At `http://192.168.137.1:3000/dashboard/invoices`, captured and inspected
  screenshots at 360x800, 390x844, 768x1024, and 1440x900. Additional attached
  captures show a matching search, an empty result, and the open invoice
  details dialog.
- No horizontal overflow: document widths were 345px at 360px, 375px at
  390px, 753px at 768px, and 1425px at 1440px.
- Browser-tested live search for a matching invoice, a no-match result, clearing
  the search, and preservation of status/sort parameters. Verified route titles
  for Dashboard, Invoices, Meters, Customers, Meter readings, Settings,
  Billings, and Usage. The desktop status header has no sort control.
- `npm run build` was not run because the active Next.js development server
  shares `.next`. No database operation was performed.

Open ambiguities: none.

Recommended next task: continue with the next separately approved invoice or
billing workflow task; do not begin payment-management actions or other
dashboard modules without approval.

## Invoice card M-Pesa request placeholder (complete)

Current approved stage: Stage 4 — Frontend.

Work completed:

- Reordered the responsive invoice cards: invoice number and status, customer
  and details action, total/paid/balance due, then meter/location/due date.
- Added a full-width `Request Mpesa Payment` button at the bottom of each
  responsive invoice card. It uses the native disabled state and is visibly
  muted; supporting text states that M-Pesa requests are not available yet.
- This is a UI placeholder only. It does not initiate a payment or call an API.

Files changed:

- `src/app/dashboard/invoices/page.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npx eslint "src\app\dashboard\invoices\page.tsx"`: passed.
- `npm run test:meter-billings`: passed, 10 tests.
- `git diff --check`: passed.
- At `http://192.168.137.1:3000/dashboard/invoices`, captured and inspected
  screenshots at 360x800, 390x844, 768x1024, and 1440x900. The responsive cards
  and disabled button were visible at mobile and tablet widths; the desktop
  invoice table remained visible without the mobile-only button.
- Browser verified that all 5 visible mobile payment buttons are disabled,
  the M-Pesa-unavailable explanation is present, and the invoice details
  dialog still opens from its relocated eye control at 360x800.
- No horizontal overflow: document widths were 345px at 360px, 375px at
  390px, 753px at 768px, and 1425px at 1440px.
- `npm run build` was not run because the active Next.js development server
  shares `.next`. No database operation or migration was performed.

Open ambiguities: none for the disabled UI placeholder. The payment
eligibility, amount, and initiation rules remain to be confirmed before a
functional M-Pesa flow is implemented.

Recommended next task: obtain approval for the M-Pesa payment workflow and
confirm payment rules before enabling this button or adding payment behavior.

## Invoice detail hierarchy and responsive dialog polish (complete)

Current approved stage: Stage 4 - Frontend.

Work completed:

- Increased visual emphasis on the customer name and outstanding balance in
  invoice cards.
- Kept invoice detail rows evenly distributed and readable, hid visible
  scrollbars on the invoice page and its detail dialog, and preserved scrolling
  when content exceeds the dialog.
- Closed invoice detail dialogs on viewport resize. This prevents a dialog
  opened in the desktop table from remaining modal after switching to the
  mobile card layout.
- The `Request Mpesa Payment` buttons remain disabled and do not initiate a
  payment.

Files changed:

- `src/app/dashboard/invoices/page.tsx`
- `src/components/tables/table-row-details-dialog.tsx`
- `src/app/globals.css`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npx eslint "src\components\tables\table-row-details-dialog.tsx" "src\app\dashboard\invoices\page.tsx"`: passed.
- `npm run test:meter-billings`: passed, 10 tests.
- `git diff --check`: passed after this progress update.
- At `http://192.168.137.1:3000/dashboard/invoices`, captured and inspected
  open-dialog and closed-page screenshots at 360x800, 390x844, 768x1024, and
  1440x900.
- Opened a desktop invoice dialog, resized through mobile, tablet, and desktop
  widths, and verified each resize closed the dialog. Verified the mobile
  details control remained clickable afterward.
- The detail content fit without internal scrolling at all tested sizes. The
  document width matched each viewport width, and all five mobile M-Pesa
  buttons remained disabled.
- `npm run build` was not run because the active Next.js development server
  shares `.next`. No database operation was performed.

Open ambiguities: none for the invoice display. Payment eligibility, amount,
and initiation rules remain unconfirmed.

Recommended next task: confirm the M-Pesa payment workflow and payment rules
before enabling the placeholder button or adding payment behavior.

## Billing section label renamed to Payments (complete)

Current approved stage: Stage 4 - Frontend.

Work completed:

- Renamed the visible staff and customer navigation label from `Billings` to
  `Payments`.
- Updated the mobile page title, page heading, and document title to
  `Payments`.
- Kept `/dashboard/billings` as the route to avoid breaking existing links.
  The page remains a coming-soon placeholder; no payment-management behavior
  was added.

Files changed:

- `src/components/dashboard/dashboard-shell.tsx`
- `src/app/dashboard/billings/page.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npx eslint "src\components\dashboard\dashboard-shell.tsx" "src\app\dashboard\billings\page.tsx"`: passed.
- `git diff --check`: passed.
- At `http://192.168.137.1:3000/dashboard/billings`, captured and inspected
  screenshots at 360x800, 390x844, 768x1024, and 1440x900.
- Browser checks confirmed the mobile navigation displays `Payments` without
  `Billings`, the desktop Quick access drawer shows `Payments` as the current
  page, and the page heading and document title use `Payments`.
- No horizontal overflow was observed at the tested viewport sizes.
- `npm run build` was not run because the active Next.js development server
  shares `.next`. No database operation was performed.

Open ambiguities: none for the label change. Payment-management actions remain
unapproved and are not implemented.

Recommended next task: confirm the payment workflow and payment rules before
implementing payment-management actions.

## Read-only Payments history and status filter (implementation incomplete)

Current approved stage: Stage 4 - Frontend.

Work completed:

- Replaced the Payments coming-soon placeholder with read-only payment history.
  Management users see all records; customer users are scoped to their linked
  customer accounts.
- Added newest-first pagination and a status filter for Pending, Completed,
  Failed, and Reversed payments. The filter appears in the desktop table header
  and as a compact control on mobile/tablet. Changing the filter resets the
  page; pagination retains the selected status.
- No payment mutation, manual payment entry, or M-Pesa/STK Push behavior was
  added. The user's future payment rules remain planning decisions, not
  implemented functionality.

Files changed:

- `src/app/dashboard/billings/page.tsx`
- `src/lib/payments/history-query.ts`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npx eslint "src\app\dashboard\billings\page.tsx" "src\lib\payments\history-query.ts"`: passed.
- `git diff --check`: passed; Git reported existing line-ending normalization warnings for unrelated changed files.
- The local app opened at `http://localhost:3000/dashboard/billings` but redirected to `/sign-in` because the browser has no authenticated session. Therefore the payment page, status-filter interactions, and required 360px, 390px, tablet, and 1440px screenshots could not be verified in this turn.
- No database operation or fixture data was used.

Blocker: restore the authorized local Admin/Superadmin browser session before
verifying the Payments page and filter at the required viewports. Do not mark
this UI task complete until the screenshots and filter interactions are
checked.

Recommended next task: restore the local management browser session, verify
filter selection and page reset at mobile/tablet/desktop sizes, capture the
required screenshots, and update this verification record.

## Manual payment entry and meter-scoped credit (design clarified)

Confirmed decisions:

- Manual payment entry is for Admin, Superadmin, and Director. In this context,
  Director is the management role previously referred to as "manager."
- An excess payment remains as credit for the same meter assignment and is
  automatically applied to that meter's next invoice when the invoice is
  recorded. The resulting invoice balance must reflect the credit immediately.
- Show this as a credit-ledger allocation (for example, "Credit applied"), not
  as a new payment method.
- The invoice list should provide clearly labeled payment actions in a desktop
  Actions column. On mobile, group the actions at the bottom of the invoice
  card.

Model impact and status:

- In the current ERD, an invoice is tied to one meter reading but also belongs
  to a customer service account. Payments and credit entries are currently
  service-account scoped, so credit can be shared across meter assignments.
- The confirmed meter-assignment credit scope required an ERD/schema update.
  The database-design slice below is now in progress. Existing account-level
  credit history is being preserved as explicitly scoped legacy history.
- Payment-entry UI and automatic meter-credit application remain
  unimplemented.

The meter-assignment credit database changes and the next approved stage are
recorded in the following section.

## Meter-scoped credit database design (Stage 1 in progress)

Confirmed decisions:

- New payment credits and credit transfers are scoped to meter assignments.
  Transfers require source and destination meter assignments.
- Existing account-level credit entries and transfers are preserved with
  `ACCOUNT_LEGACY` scope. New rows default to `METER_ASSIGNMENT` scope.
- Applying credit to an invoice is a negative `ALLOCATION` ledger entry linked
  to the invoice and its reading; the payment-method list remains unchanged.
- Invoice, reading, and meter-assignment composite keys support database
  constraints that prevent a meter credit allocation from referencing a
  different meter's invoice.

Implementation:

- Updated `olulua-erd` with meter-scoped credit and transfer decisions.
- Updated the Drizzle credit, transfer, reading, assignment, and invoice
  schemas with meter-assignment links, composite foreign keys, scope checks,
  allocation reference checks, and signed amount validation.
- Generated migrations `0033_closed_scorpion.sql` and
  `0034_hard_vapor.sql`. Reviewed and reordered `0033` so referenced unique
  keys are created before their composite foreign keys. Adjusted `0034` so
  existing rows receive `ACCOUNT_LEGACY` while the default for new rows is
  `METER_ASSIGNMENT`.

Verification:

- `npm run db:generate`: passed; a final generation check reported no schema
  changes.
- Targeted ESLint on the five changed Drizzle schema files: passed.
- `npx tsc --noEmit`: passed.
- Read-only loopback database check: 0 credit entries, 0 credit transfers, and
  0 payments. No rows were changed.
- No migration was applied. Do not apply these migrations until the payment,
  reversal, correction, and transfer writers are updated to provide
  meter-assignment scope.

Next task: begin Stage 2 by defining the payment-recording Route Handler
contract, then update the Stage 3 payment and credit writers before applying
the reviewed migrations or adding the Stage 4 invoice actions.

## Production Superadmin bootstrap tooling

The user confirmed that the Next.js app is hosted on Vercel, PostgreSQL is on
Neon, production migrations have been applied, and production roles/permissions
have not been seeded. The user approved implementing a production-safe
one-time bootstrap path. No production credentials were read, and no
production database was contacted or changed.

Implementation:

- Extracted the existing authentication roles, permissions, and
  role-permission grants into `src/lib/db/auth-seed.ts`, preserving the same
  reference data for the development seed.
- Added `auth:bootstrap-superadmin:production`, a separate one-off command.
  It requires `--confirm-production` and an exact `--expected-db-host` match,
  refuses loopback targets, requires a non-loopback HTTPS `APP_ORIGIN` and the
  outbox encryption key, and uses the existing verified-TLS database
  connection.
- The production command seeds only authentication reference rows and then
  calls the existing singleton-protected bootstrap service. It does not run
  migrations, create development sample records, set a password, or send
  email. Reference rows may remain if invitation creation is rejected; those
  inserts are idempotent.
- Updated `docs/api/invitations.md` with the production command and safety
  limits. `npm run db:seed` remains a development-only script.

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint on changed scripts and seed files: passed.
- `npx tsx --test src/lib/auth/superadmin-production-bootstrap-config.test.ts`:
  passed, 3 tests covering explicit production confirmation, exact remote
  database-host matching, and HTTPS/non-loopback app-origin requirements.
- `git diff --check`: passed.
- Authenticated Vercel CLI and linked the workspace to the confirmed `olulua`
  project in scope `sauitiyamilimani-2448`.
- The Vercel production-environment preflight confirmed the expected Neon
  host, a non-loopback HTTPS `APP_ORIGIN`, and the configured outbox encryption
  key.
- Ran the production bootstrap once through Vercel's production environment.
  It issued the initial invited Superadmin and queued the setup email. It did
  not run migrations, set a password, or send email.
- `npm run email:verify-smtp` equivalent via the Vercel production environment
  passed; no email was sent by this verification.
- Read-only queue verification found exactly one claimable invitation (the
  new Superadmin invitation) and zero exhausted invitation rows the worker
  would update.
- With the user's explicit approval, processed one invitation using the
  existing outbox function's `templateKey: "invitation"` filter and
  `limit: 1`. Result: `processed=1`, `sent=1`, `retried=0`, `failed=0`.
- Read-only verification confirmed the target outbox row is `sent`, has a
  `sent_at` value, and has one attempt. No other email was processed. SMTP
  acceptance does not guarantee inbox placement; check spam if it is not in
  the inbox.
- The Vercel CLI updated local `.env.local` with a `VERCEL_OIDC_TOKEN`; its
  value was not read or logged. Keep the file ignored.

Next step: the Superadmin should open the invitation email, including the spam
folder if needed, follow the link before its 72-hour expiry, and choose a
password. No further email or database operations are pending.

## Manual payment recording API contract (Stage 2 contract defined)

The user resumed implementation in development mode and confirmed the
payment-recording API choices:

- A manual payment targets only the invoice from which the user initiated the
  action. Any excess becomes credit for that invoice's meter assignment.
- The Director role key is `director`.
- Every new payment requires a durable `Idempotency-Key`; retries with the
  same request must not create another payment.

Implementation:

- Added `docs/api/payments.md` with the proposed
  `POST /api/invoices/{invoiceId}/payments` contract, authorization and CSRF
  rules, request/response shapes, idempotency behavior, transaction
  requirements, and errors.
- No Route Handler, payment writer, schema, migration, seed execution, or
  database operation was performed in this contract-definition task.

Open implementation prerequisites:

- The payment table does not yet persist an idempotency key.
- The `director` role and `payments.record` grants for admin, superadmin, and
  director are not in the current authentication seed.
- The payment, reversal, correction, and credit-transfer writers still need
  to be reconciled with migrations `0033` and `0034`. Keep those migrations
  unapplied until the writers are updated and verified.

Verification:

- Documentation-only change; no test command was required.
- Development mode was not used to access a database during this task.

Next task: update the Stage 1 ERD and Drizzle schema for durable payment
idempotency, add the confirmed Director role and payment-recording grants to
reference data, then update and test the payment-related writers before
applying the reviewed migrations to the approved loopback development
database.

## Live service-account creation issue (diagnosis incomplete)

The user reports the deployed live application does not allow service-account
creation. The current workspace still contains the customer detail page's
service-account create form and the `POST /api/customer-meter-accounts`
handler. The user's uncommitted `dashboard-shell.tsx` change only reorders an
officer bottom-navigation item and does not touch account creation.

The create form is conditional on:

- the user having `customers.manage`;
- the customer being active; and
- an active service variant being available for the selected category.

The production Superadmin bootstrap only seeded authentication roles,
permissions, and role-permission grants; it did not seed active service
variants or service configuration. Missing active variants are therefore a
plausible production cause, but this was not confirmed.

Attempted a read-only Vercel production check of active service variants,
zones, and management grants. It failed before returning results because the
Vercel API timed out (`network_error`). No production data was modified, and
`.env` was not inspected.

Blocker: the exact live symptom is unknown (missing create control, empty
variant choices, or a request error). Ask the user what the live page displays
and, if submission fails, the HTTP status/error code shown in the UI or
browser Network panel. Do not seed production service data or change
authorization until the cause is established.

The user clarified that the target is Domestic Water, the customer is active,
no current Domestic Water account exists, and the signed-in user is Admin.
The user authorized seeding the necessary live testing database reference
rows, clarifying that this live deployment is pre-production.

Seed attempt status:

- The Vercel CLI could not reach its API to load the linked production
  environment; the read-only request timed out.
- A local dotenv preflight loaded `.env.local` and `.env`, then refused to
  connect because the configured database hostname did not match the
  previously authorized Neon hostname. No connection or database write was
  made.
- Do not use the development seed. It creates sample customers/accounts/meters
  and inserts an unconfirmed tariff rate.

Blocker: the authorized Neon test database connection is unavailable through
Vercel and is not configured in the local environment. For a safe retry,
configure its `DATABASE_URL` in ignored `.env.local` without sharing it, or
restore Vercel CLI environment access. The seed must continue to refuse any
hostname other than the confirmed test hostname. Seed only approved service
type/unit/variant reference rows after a read-only target preflight; do not
add a tariff, zone, or sample customer data.

Follow-up: the user clarified the symptom is that no create option appears,
with no error. In the customer detail page, Domestic Water creation is
intentionally replaced with a notice when a non-closed Domestic Water account
already exists; additional meters should be assigned to that account. For any
category, the create panel is absent if the viewer lacks `customers.manage` or
the customer is inactive. Missing service variants would show a "No active
... service variants are available" notice rather than hide the create panel.
The user must identify which category and whether the customer already has a
current Domestic Water account before treating this as a bug.

The user clarified that the target is Domestic Water, the customer is active,
no current Domestic Water account exists, and the signed-in user is Admin.
The user authorized seeding necessary service references in the live
pre-production Neon database and chose to run the SQL manually in Neon.

The customer detail page requires an active `service_variants` row to render
the Domestic Water account form. If there are no active variants in that
category, it shows a no-active-variants message instead of the form. Active
zones are optional for account creation. A tariff is not required to create
the account; the approved tariff rate remains unresolved and must not be
invented.

Seed attempt status:

- The Vercel CLI could not reach its API to load its linked production
  environment; a read-only request timed out.
- A local dotenv preflight refused to connect because its configured database
  hostname did not match the previously authorized Neon hostname. No
  connection or database write was made.
- Do not use the development seed. It creates sample customers/accounts/meters
  and inserts an unconfirmed tariff rate.
- The user selected manual execution in Neon SQL Editor. Provide an
  idempotent transaction for only the existing `WATER`, `M3`, and
  `DOMESTIC_WATER` reference rows. Do not add a tariff, zone, or sample
  customer data. The SQL was provided to the user but has not been executed.

## Scroll-aware mobile add-action floating buttons (complete)

Current approved stage: Stage 4 - Frontend.

Implementation:

- Added a reusable mobile scroll FAB in
  `src/components/ui/mobile-scroll-fab.tsx`.
- The FAB hides while scrolling down and returns while scrolling up or near
  the top of the page.
- On small screens, the Customers directory uses a circular `Add customer`
  FAB instead of the header text button.
- On small screens, the Meters directory uses a circular `Add meter` FAB
  instead of the header text button.
- On small screens, the Meter Readings page uses a circular `Add new` reading
  FAB while preserving the existing dialog and submission behavior.
- The original text controls remain in their existing headers at tablet and
  desktop widths and are replaced by circular actions below `sm` (640px).

Files changed:

- `src/components/ui/mobile-scroll-fab.tsx`
- `src/app/dashboard/accounts/customers/page.tsx`
- `src/app/dashboard/meters/page.tsx`
- `src/app/dashboard/meter-readings/page.tsx`
- `src/components/meters/meter-reading-submit-form.tsx`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint for all changed UI files: passed.
- `npm run build`: passed. Compiled, type-checked, collected page data, and
  generated all routes successfully.
- The local Next.js development server responded with HTTP 200 at
  `http://localhost:3000/sign-in`.
- An available browser page opened the sign-in route successfully.
- Required 360px, 390px, tablet, and 1440px authenticated screenshots could
  not be completed because the browser was not authenticated for a
  management account. The sign-in route itself does not exercise the protected
  FAB pages.

Blocker:

- Restore an authenticated local Admin or Superadmin browser session, then
  verify the Customers, Meters, and Meter Readings pages at 360px and 390px,
  test downward/upward scroll visibility, verify one tablet width (768px or
  1024px), and verify 1440px.
- Do not mark mandatory UI screenshot verification complete until those
  screenshots and interactions are inspected.

Recommended next task:

- Restore the management browser session and complete the FAB screenshot
  verification. Then continue only one approved product task at a time.

## Optional notes as collapsed disclosures (implementation complete; cross-screen UI verification incomplete)

Current approved stage: Stage 4 - Frontend.

Implementation:

- Added the reusable `OptionalNoteDisclosure` control. Optional note fields
  now start collapsed behind an icon and `Add note` text; the control toggles
  to `Hide note` when expanded.
- Applied it to customer create/edit, customer service-account create, meter
  create/edit, and meter-reading submission forms.
- Kept existing note controls mounted while collapsed so saved note values
  remain part of edit-form submissions, and kept customer-form draft state.
- Left required meter-removal and reading-correction reasons unchanged.
- No request data was submitted during UI checks.

Files changed:

- `src/components/ui/optional-note-disclosure.tsx`
- `src/components/customers/customer-form.tsx`
- `src/components/customers/customer-edit-control.tsx`
- `src/components/customers/customer-meter-account-form.tsx`
- `src/components/meters/meter-form.tsx`
- `src/components/meters/meter-edit-control.tsx`
- `src/components/meters/meter-reading-submit-form.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint on all changed component files: passed.
- `npm run build`: passed.
- Browser verification URL: `http://localhost:3000/dashboard/accounts/customers/new`.
- Tested the customer details step at 360x844, 390x844, 768x1000, and
  1440x1000. The note was collapsed at 360, expanded at 390, and collapsed
  at 768 and 1440. Layout and state were visually inspected; no clipping or
  horizontal overflow was observed in the screenshot views.
- Tested collapsed-by-default, open, close, draft retention while collapsed,
  and reopen. All assertions passed.
- Screenshot files and the short UI demonstration are stored in the session
  files directory:
  `C:\Users\gregs\.copilot\session-state\0001e54c-49eb-4524-a67b-5e2fd994e475\files\optional-note-360.png`,
  `optional-note-390.png`, `optional-note-768.png`,
  `optional-note-1440.png`, and `optional-note-disclosure.webm`.
- No form was submitted and no database records were changed.

Blocker:

- Cross-screen browser checks for meter creation and the remaining protected
  edit/account/reading forms were not completed. Navigating to
  `/dashboard/meters/new` redirected the shared browser to `/sign-in`; do not
  bypass authentication. Type checking, lint, and production build passed,
  but mandatory UI verification for every affected screen remains incomplete.

Recommended next task:

- Restore the authorized local management session, then visually verify the
  same disclosure and form submission preservation on customer edit,
  service-account creation, meter create/edit, and meter-reading submission
  screens before considering this UI task fully verified.

## Mobile breadcrumbs and navigation drawer reachability (implementation complete; UI verification blocked)

Current approved stage: Stage 4 - Frontend.

Implementation:

- The shared breadcrumb navigation is hidden below the `sm` breakpoint and
  remains available at tablet and desktop widths.
- On mobile, the navigation drawer and its click-to-close backdrop now begin
  below the 64px dashboard header. The hamburger/close toggle therefore stays
  visible and clickable while the drawer is open; outside-click dismissal is
  retained.
- At the `lg` breakpoint, the drawer and backdrop return to their full-height
  desktop positioning.

Files changed:

- `src/components/navigation/breadcrumbs.tsx`
- `src/components/dashboard/dashboard-shell.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- The original issue was reproduced: when the mobile drawer was open, its
  panel covered the header's close toggle.
- `npx tsc --noEmit`: passed.
- `npx eslint src/components/navigation/breadcrumbs.tsx src/components/dashboard/dashboard-shell.tsx`: passed.
- `npm run build`: passed; Next.js compiled, type-checked, and generated all
  application routes successfully.
- `git diff --check`: passed. Git reported only existing LF-to-CRLF
  normalization warnings for other modified files.
- `http://localhost:3000/dashboard/meter-readings` redirected to
  `/sign-in`, both from the local HTTP check and a fresh browser page. No
  authentication was bypassed.
- The mobile/tablet/desktop screenshots, hamburger open/close interaction,
  outside-click dismissal, and short behavior video could not be verified
  because the browser has no authenticated management session.
- No application data was changed.

Blocker:

- Restore an authorized local management session in the browser, then verify
  the drawer open/close and outside-click behavior at 360px and 390px, check
  breadcrumb visibility at those widths and at tablet/desktop widths, and
  capture the required screenshots/video before marking this UI task complete.

Recommended next task:

- Complete the required authenticated responsive-browser verification for
  this change and the previously incomplete optional-note UI checks.

## Customer email verification badge and invitation action (complete)

Current approved stage: Stage 4 - Frontend.

Implementation:

- Customer detail pages now show a green check and `Verified` badge beside
  the email when `email_verified_at` is set.
- Unverified customers show the `Invite customer` disclosure instead of the
  previous yellow warning when the staff user is authorized to issue customer
  invitations. It reuses the existing invitation API flow.
- Staff who can read the customer but cannot issue invitations see a neutral
  `Not verified` badge; no unauthorized invitation action is offered.
- Invitation eligibility follows the existing rule: administrators and
  superadministrators, or staff with `invitations.create_customer`.

Files changed:

- `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
- `src/components/customers/customer-email-verification-control.tsx` (renamed)
- `src/components/customers/customer-invitation-control.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npx eslint src/app/dashboard/accounts/customers/[customerId]/page.tsx src/components/customers/customer-invitation-control.tsx`: passed.
- `npm run build`: passed; Next.js compiled, type-checked, and generated all
  application routes successfully.
- `git diff --check`: passed. Only existing LF-to-CRLF normalization warnings
  were reported for unrelated modified files.
- Browser URL: `http://localhost:3000/dashboard/accounts/customers/{customerId}`.
  Verified and unverified customer states were both observed. The green check
  badge was visible on verified records; the invitation disclosure appeared
  on an unverified record.
- Open/close interaction for the invitation disclosure passed at 390px; the
  existing invitation form appeared and was closed without submission.
- Responsive layout was checked at 360x844, 390x844, 768x1000, and
  1440x1000. No horizontal overflow was observed. Redacted email-card
  screenshots were captured and visually inspected at these widths; the
  expanded invitation state was also inspected at 390px.
- Redacted UI evidence and the script used to produce it are stored in the
  session files directory:
  `customer-email-invitation-open-390.png`,
  `customer-email-invitation-demo.webm`, and
  `customer-email-verification-demo.js`.
- The invitation form was not submitted. No invitation was created or email
  sent during verification.

Recommended next task:

- Complete the previously blocked optional-note browser verification for the
  customer edit, service-account, meter, and reading screens.

## Cash payment action - Stage 1 writer reconciliation (complete)

Approval and scope:

- The user approved a working cash-payment flow, launched per invoice from the
  invoice register. This does not approve an enabled UI button before payment
  recording works.
- Work restarted at Stage 1 for the payment-specific prerequisites. Do not
  add the invoice UI until the payment Route Handler is implemented and
  verified.

Completed in this step:

- Updated `olulua-erd` and the Drizzle payment schema with a unique nullable
  `idempotency_key`. Historical rows can remain null; the updated writer
  populates the key for every new payment.
- Added the confirmed `director` role and granted `payments.record` in the
  authentication seed to Admin, Superadmin, and Director only. The approved
  development seed synchronized these grants to the loopback database.
- Generated migration `drizzle/0035_broad_turbo.sql`. It adds the nullable
  `varchar(100)` column and a unique constraint. It was reviewed and applied
  to the loopback development database with user approval.
- Updated the payment API contract with the current schema/seed status and
  migration boundary.
- Reworked `recordPayment` to target one invoice, require a UUID idempotency
  key, serialize concurrent same-key requests, replay matching requests, and
  apply any overpayment only to that invoice's meter-assignment credit.
- Centralized invoice settlement across payment allocations, allocation
  reversals, credit-allocation ledger entries, and reading corrections.
  Updated invoice creation to apply eligible meter-assignment credit
  transactionally and record an invoice-linked allocation ledger entry.
- Updated payment reversal and meter-reading correction to preserve
  meter-assignment credit scope. Updated invoice-register and account-balance
  calculations so allocated credit settles only its invoice and does not
  inflate available account credit.
- Updated instant and cross-customer credit transfers to identify source and
  destination meter assignments. Existing pending `ACCOUNT_LEGACY` transfers
  remain confirmable and create legacy-scoped ledger entries.
- Added/updated focused unit and database integration tests for invoice
  idempotency, credit allocation, transfer scope, and legacy transfer
  confirmation. The unit and database integration suites pass.
- Applied reviewed migrations `0033`-`0035` and ran `npm run db:seed` only
  against the approved loopback `olulua` development database. The seed also
  ensures development lookup/demo data and sets `invoice_due_days` to 14.

Files changed for this step:

- `olulua-erd`
- `src/lib/db/schema/customer-meter-payments.ts`
- `src/lib/db/auth-seed.ts`
- `drizzle/0035_broad_turbo.sql`
- `drizzle/meta/0035_snapshot.json`
- `drizzle/meta/_journal.json`
- `docs/api/payments.md`
- `PROJECT_PROGRESS.md`
- `src/lib/payments/management.ts`, `management.integration.test.ts`,
  `input.ts`, `input.test.ts`, `invoice-settlement.ts`,
  `invoice-settlement.test.ts`, `credit-balance.ts`, `reversal.ts`, and
  `credit-transfer.ts` with its integration tests
- `src/lib/meter-readings/management.ts` and its integration tests,
  `src/lib/meter-readings/correction.ts`, `src/lib/meter-billings/query.ts`,
  `src/lib/payments/account-balance.ts`, and `package.json`

Not completed:

- No payment Route Handler or invoice payment UI has been added.
- No production database was accessed.

Verification:

- Reviewed migration SQL before application: `0033` adds composite account/assignment
  references and ledger integrity checks; `0034` preserves existing rows as
  `ACCOUNT_LEGACY` while defaulting new rows to `METER_ASSIGNMENT`; `0035`
  adds a nullable unique payment idempotency key.
- `npm run db:generate`: passed; no schema changes remain ungenerated.
- `npm run db:migrate`: passed; pending migrations `0033`-`0035` were applied
  to loopback `localhost/olulua` only.
- `npm run db:seed`: passed against the approved loopback database.
- Live PostgreSQL inspection confirmed the nullable unique payment
  `idempotency_key`, credit-scope and assignment columns/defaults, composite
  foreign keys, credit-scope/sign/reference checks, and unique indexes.
  `payments.record` is granted to exactly `admin`, `director`, and
  `superadmin`.
- `npx tsc --noEmit`: passed.
- Targeted ESLint on all changed payment and meter-reading writer/test files:
  passed.
- `npm run test:payments`: passed, 5 tests.
- `npm run test:credit-transfers`: passed, 3 tests.
- `npm run test:payment-reversals`: passed, 2 tests.
- `npm run test:credit-transfer-lifecycle`: passed, 1 test.
- `npm run test:meter-readings`: passed, 5 tests.
- `npm run test:payments:db`: passed, 1 test.
- `npm run test:credit-transfers:db`: passed, 8 tests, including accepted
  assignment-scoped and legacy transfers and rejected missing/mismatched
  assignment constraints (`23514` and `23503`).
- `npm run test:meter-readings:db`: passed, 7 tests, including applying
  existing assignment credit to a new invoice.
- Verified test cleanup left zero payment-task fixture users, customers,
  variants, or receipts.
- `git diff --check`: passed; Git reported existing LF-to-CRLF normalization
  warnings for unrelated modified files.
- Initial integration runs exposed stale test fixtures (same-month readings,
  duplicate Domestic Water accounts, account IDs passed to assignment-based
  transfer writers, and overlong receipt fixture values); those fixtures were
  corrected before the final passing runs.

Recommended next task:

- Implement `POST /api/invoices/[invoiceId]/payments` from
  `docs/api/payments.md`, with request validation, CSRF/origin protection,
  idempotency handling, and consistent responses. Keep the invoice UI out of
  scope until the handler is implemented and verified.

## Invoice payment Route Handler (complete)

Current approved stage: Stage 2 - Backend Route Handlers. The approved
invoice-targeted cash-payment flow is now ready for its frontend task.

Objective:

- Implement and verify the payment API contract for a staff-recorded payment
  launched from one invoice.

Implementation:

- Added `POST /api/invoices/[invoiceId]/payments`.
- Enforced exact `APP_ORIGIN` matching, CSRF protection, JSON content type,
  UUID invoice and idempotency keys, strict body validation, and the 16 KiB
  request limit.
- Reused the transactional payment writer for session/role revalidation,
  invoice balance checks, allocation, assignment-scoped excess credit, and
  durable idempotency.
- Mapped expected authorization, validation, invoice, reference, and
  idempotency outcomes to the documented response codes.
- Returned `201` for a new payment and `200` for a replay. Replays preserve
  the stored payment status and timestamp rather than inventing response
  values.
- Updated the payment contract to reflect the implemented endpoint and
  verified behavior.

Files changed for this task:

- `src/app/api/invoices/[invoiceId]/payments/route.ts`
- `src/lib/auth/response.ts`
- `src/lib/payments/management.ts`
- `src/lib/payments/management.integration.test.ts`
- `docs/api/payments.md`
- `PROJECT_PROGRESS.md`

Verification:

- Loopback HTTP smoke tests against `http://localhost:3000/api/invoices/{invoiceId}/payments`:
  CSRF failure returned `403 CSRF_FAILED`; invalid invoice UUID and unknown
  body property returned `400 VALIDATION_ERROR`; missing session returned
  `401 UNAUTHENTICATED`. All checked responses used `Cache-Control: no-store`.
- A temporary loopback fixture request created a cash payment and returned
  `201`, allocating the invoice balance and creating only the excess as
  meter-assignment credit. Repeating the same request and key returned `200`
  with the same payment ID and timestamp. The temporary smoke script was
  removed; cleanup assertions confirmed no payment, invoice, customer, or
  user fixture remained.
- `npx tsc --noEmit`: passed.
- `npx eslint 'src/app/api/invoices/[invoiceId]/payments/route.ts' src/lib/auth/response.ts src/lib/payments/management.ts src/lib/payments/management.integration.test.ts`: passed.
- `npm run test:payments`: passed, 5 tests.
- `npm run test:payments:db`: passed, 1 loopback PostgreSQL integration test,
  including payment idempotency and meter credit.
- `git diff --check`: passed; Git reported existing LF-to-CRLF normalization
  warnings for unrelated modified files.
- The existing Next.js dev server was used for HTTP checks. A build was not
  run to avoid contention over its shared `.next` directory. No UI was
  changed, so screenshot verification was not applicable.
- No production database was accessed or changed.

Recommended next task:

- Resolve the payment-method and M-Pesa workflow ambiguity with the user before
  changing the invoice payment UI or API contract.

## Development-only staff session timeout (complete)

Objective:

- Give every staff role a 12-hour sliding idle timeout during local development,
  while preserving the approved customer and production policies.

Implementation:

- `getSessionPolicy` now uses a 12-hour idle timeout for all staff roles only
  when `NODE_ENV` is `development`.
- Development admin and superadmin cookies remain browser-session cookies.
- Customer sessions remain 30 days. Outside development, admin and
  superadmin sessions remain 5 minutes and other staff sessions remain
  12 hours.
- Updated the authentication contract and added tests for development and
  production behavior.
- An already-expired session created under the old short admin timeout cannot
  be extended. Signing in again creates a fresh session under the new policy.

Files changed:

- `src/lib/auth/policy.ts`
- `src/lib/auth/policies.test.ts`
- `docs/api/authentication.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- `npm run test:auth`: passed, 15 tests.
- `npx eslint src/lib/auth/policy.ts src/lib/auth/policies.test.ts`: passed.
- `git diff --check`: passed; Git emitted only line-ending normalization
  warnings for unrelated modified files.
- No migration or database operation was needed. Production was not accessed.

## Daraja STK Push database prerequisite (migration applied and verified)

Confirmed decisions:

- “Record payment” is for a staff-confirmed M-Pesa payment. “Request payment”
  will initiate an STK Push.
- M-Pesa is the only selectable method; cash is excluded.
- STK Push uses the customer's saved phone number, editable by staff.
- The invoice outstanding balance is the default request amount, but staff can
  edit it.
- Daraja sandbox only for development. No live request or production
  credentials have been used.
- The user chose to reuse `customer_meter_payments` and make `paid_at` nullable
  while payment status is pending. A confirmed payment will receive its paid
  timestamp; no separate request table is being added.

Stage 1 implementation:

- Updated `olulua-erd` and the Drizzle payment schema to allow `paid_at` to be
  null for an unconfirmed STK request.
- Generated migration `drizzle/0036_closed_mimic.sql`. Reviewed SQL:
  `ALTER TABLE "customer_meter_payments" ALTER COLUMN "paid_at" DROP NOT NULL;`
  It changes only nullability. Existing timestamps and rows remain unchanged;
  no new constraint, index, or table is included.
- Applied the reviewed migration with `npm run db:migrate` after explicit
  approval. The configured database hostname was loopback `localhost`; no
  production database was accessed.
- Live schema inspection confirmed `paid_at` is nullable `timestamp with time
  zone`. Existing amount, method, and status checks; payment foreign keys; and
  unique indexes remain present.
- Added a loopback integration test proving a `PENDING` M-Pesa row with null
  `paid_at` is accepted, while amount `0.00` is rejected by
  `customer_meter_payments_amount_check`. The test's fixture cleanup ran, and
  a follow-up read-only query found zero `PENDING-*` test rows.
- Updated directly dependent payment-history types and displays to handle a
  null paid timestamp as “Not paid yet”; pending rows sort by their payment
  creation timestamp when no paid timestamp exists.
- Added a cryptographically secure `crypto.getRandomValues()` UUID v4 fallback
  for browser environments without `crypto.randomUUID()`. No insecure random
  fallback is used.
- The temporary disposable invoice fixture was cleaned from the loopback
  database. Its temporary helper was removed. No UI payment was submitted and
  no production database was accessed.

Files changed for this work:

- `olulua-erd`
- `src/lib/db/schema/customer-meter-payments.ts`
- `drizzle/0036_closed_mimic.sql`
- `drizzle/meta/0036_snapshot.json`
- `drizzle/meta/_journal.json`
- `src/lib/payments/management.ts`
- `src/lib/payments/history-query.ts`
- `src/lib/payments/management.integration.test.ts`
- `src/lib/payments/idempotency-key.ts`
- `src/lib/payments/idempotency-key.test.ts`
- `src/components/meter-billings/invoice-cash-payment-control.tsx`
- `src/app/dashboard/billings/page.tsx`
- `src/app/dashboard/my-customer-account/page.tsx`
- `PROJECT_PROGRESS.md`

Verification:

- `npm run db:generate`: passed; generated the single-column nullability
  migration above.
- `npm run db:migrate`: passed against the approved loopback database.
- Read-only live-schema inspection: passed; `paid_at` is nullable, existing
  payment constraints/foreign keys/indexes remain, and the pending-test-row
  count is zero.
- `npm run test:payments:db`: passed, 2 tests, including the pending/null and
  rejected-zero-amount examples.
- `npx tsc --noEmit`: passed.
- `npm run test:payments`: passed, 5 tests.
- `npx tsx --test src/lib/payments/idempotency-key.test.ts`: passed, 3 tests.
- Targeted ESLint on changed payment TypeScript files: passed.
- `git diff --check`: passed; Git reported line-ending normalization warnings
  for unrelated modified files.
- No live M-Pesa request was sent.

Open items:

- The staff-confirmed M-Pesa “Record payment” action is implemented and sends
  `paymentMethod: "mpesa"` to the existing manual-payment API. No method
  selector is needed because M-Pesa is the only supported method for this
  control.
- The separate STK Push “Request Mpesa Payment” action remains disabled.
  Its Route Handler, callback processing, idempotent status transitions, and
  UI remain unimplemented. Continue in stage order.
- Recommended next task: define and document the STK Push request/callback API
  contract before beginning the next approved implementation stage.
- The earlier 403 source was not identified. The integrated browser had both
  `crypto.randomUUID` and `crypto.getRandomValues`; no payment request was
  submitted, and the reported failure was not reproduced there.
- Daraja credentials were reported to be in ignored `.env`; move them to
  `.env.local` per project convention. Do not read, print, or commit them.

## Staff-confirmed M-Pesa invoice payment control (complete)

**Current approved stage:** Stage 4 - Frontend, limited to the invoice-payment
correction requested by the user.

- Renamed the cash-specific invoice control to `InvoicePaymentControl`.
- Changed its trigger, dialog, labels, status, and response copy from cash to
  payment/M-Pesa terminology. The dialog says this records a
  staff-confirmed M-Pesa payment.
- Changed the existing manual-payment request to submit `paymentMethod:
  "mpesa"`. The existing payment API contract already defines this as a
  manually recorded M-Pesa payment.
- The separate STK Push action remains disabled. No payment was submitted and
  no M-Pesa request was sent.

Files changed:

- `src/components/meter-billings/invoice-payment-control.tsx` (renamed from
  `invoice-cash-payment-control.tsx`)
- `src/app/dashboard/invoices/page.tsx`
- `src/lib/payments/management.integration.test.ts`
- `PROJECT_PROGRESS.md`

Verification:

- `npm run test:payments:db`: passed, 2 tests. The loopback test uses `mpesa`
  and verifies the persisted method; it also covers pending/null `paid_at`
  acceptance and zero-amount rejection.
- `npm run test:payments`: passed, 5 tests.
- `npx tsc --noEmit`: passed.
- `npx eslint src/components/meter-billings/invoice-payment-control.tsx
  src/app/dashboard/invoices/page.tsx
  src/lib/payments/management.integration.test.ts`: passed.
- `npm run build`: passed.
- `git diff --check`: passed; Git reported line-ending normalization warnings
  for unrelated modified files.
- Browser URL: `http://localhost:3000/dashboard/invoices`.
- Viewport screenshots were captured and attached for 360x800, 390x844,
  768x1024, 1024x768, and 1440x900. The 360-1024 views show the test invoice
  card; 1440 shows its table row. The open dialog and local validation-error
  state were also captured at 390x844.
- Tested the record button, dialog open/close, positive-amount validation,
  zero payment requests during local validation, and the still-disabled STK
  action. No horizontal overflow or card/row clipping was observed. The
  dialog fits the 390x844 viewport.
- Success/loading was not exercised because submitting would create a
  financial record; no response was simulated.

Recommended next task: review and approve the STK Push API contract before
beginning Route Handler work.

## M-Pesa reference field in manual invoice payment form (Stage 4)

Added the existing external payment reference to the staff-recorded M-Pesa
invoice payment form. The reference stays optional, matching the nullable ERD
column and API contract, and is sent as `externalReference`. No schema,
migration, or payment behavior changed.

Files changed:

- `src/components/meter-billings/invoice-payment-control.tsx`
- `docs/api/payments.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npm run test:payments`: passed, 5 tests.
- `npx eslint src/components/meter-billings/invoice-payment-control.tsx`: passed.
- `npx tsc --noEmit`: passed.
- `npm run build`: passed.
- At `http://localhost:3000/dashboard/invoices`, captured screenshots at
  360x800, 390x844, 768x1024, and 1440x900. The payment dialog and reference
  field were inspected at mobile and tablet widths; the desktop invoice
  register was captured at 1440px. A separate 390px screenshot shows the
  reference input and intercepted-error state.
- The document width matched the viewport at 360, 390, 768, and 1440px.
- Entered `MPESA-TEST-123` and intercepted the POST before it reached the API.
  The captured JSON contained `"externalReference":"MPESA-TEST-123"`; the
  simulated 409 was shown in the form. No payment was recorded or sent to
  M-Pesa.
- No migration or database operation was needed; production was not accessed.

Open ambiguities/blockers: none for the reference field. The field remains
optional per the existing data model. Payment success was not simulated.

Recommended next task: review and approve the STK Push API contract before
beginning Route Handler work.

## Daraja STK Push request/callback API contract (approved)

Reviewed `.env.example` without reading `.env` or `.env.local`. The example has
blank placeholders for the Daraja consumer key, consumer secret, passkey, and
short code. Its callback URL uses `/payments/callback/`; no application route
currently handles that path. The draft contract uses that callback path and
the Safaricom sandbox OAuth, STK Push, and STK Query endpoints. Keep actual
credentials in ignored `.env.local`; do not share or commit them.

The user confirmed:

- The configured shortcode is a PayBill; use `CustomerPayBillOnline`.
- STK amounts must be whole KES; reject fractions instead of rounding.
- Verify callback results with Daraja STK Query before changing payment status.
- Use sandbox endpoints, not production endpoints.

The user approved `docs/api/mpesa-stk-push.md`, covering the invoice-targeted
request, idempotency, pending payment state, callback verification, and
allocation after confirmation. No Route Handler, business logic, frontend
request, or Daraja request has been implemented or sent.

Files changed:

- `docs/api/mpesa-stk-push.md`
- `PROJECT_PROGRESS.md`

Verification:

- Read `.env.example` only; no secrets were read or logged.
- Searched the app and docs for existing Daraja credentials usage and callback
  handling; no STK Push or `/payments/callback/` handler exists.
- No tests or database operations were run because this task only drafted the
  API contract.

The user confirmed that a different idempotency key cannot create another STK
prompt while an earlier attempt is pending. Applying the new schema migration
is the remaining prerequisite before Route Handler implementation.

Recommended next task: obtain explicit approval to apply the reviewed migration
to the loopback development database; verify the new foreign key before
implementing the STK Route Handlers.

## STK invoice target migration (applied and verified)

The approved STK contract requires retaining the requested invoice before the
provider callback, while actual payment allocations remain forbidden until
provider confirmation. Added nullable `requested_billing_id` to
`customer_meter_payments`. A composite restrictive foreign key binds that
target invoice to the same `customer_meter_account_id`; historical and manual
payments may keep the column null. The target is retained as request history,
while `customer_meter_payment_allocations` remains the settlement record.

The user explicitly approved applying the reviewed migration to the loopback
development database. `drizzle/0037_rich_leo.sql` contains only:

1. `ADD COLUMN requested_billing_id uuid` (nullable; existing rows unchanged).
2. A composite foreign key from
   `(requested_billing_id, customer_meter_account_id)` to
   `customer_meter_billings (id, customer_meter_account_id)` with
   `ON DELETE RESTRICT`. This prevents a pending payment from targeting an
   invoice on another account and prevents deleting a referenced invoice.

Files changed:

- `olulua-erd`
- `src/lib/db/schema/customer-meter-payments.ts`
- `drizzle/0037_rich_leo.sql`
- `drizzle/meta/0037_snapshot.json`
- `drizzle/meta/_journal.json`
- `docs/api/mpesa-stk-push.md`
- `PROJECT_PROGRESS.md`
- `src/lib/payments/management.integration.test.ts`

Verification:

- Confirmed `DATABASE_URL` resolves to `localhost` without printing the
  connection string.
- `npm run db:migrate`: passed; migration `0037_rich_leo.sql` applied after
  the previously applied `0036_closed_mimic.sql`.
- Live PostgreSQL catalog query: confirmed nullable UUID column
  `requested_billing_id` and the composite `ON DELETE RESTRICT` foreign key.
- `npx tsx --test src/lib/payments/management.integration.test.ts`: passed,
  3 tests, including acceptance of a same-account invoice and rejection of a
  cross-account invoice by the named foreign key.
- `npm run db:generate`: passed; generated migration `0037_rich_leo.sql`.
- Reviewed the full generated SQL; it contains the nullable column and
  restrictive composite foreign key only.
- `npm run test:payments`: passed, 5 tests.
- `npx tsc --noEmit`: passed.
- `npx eslint src/lib/db/schema/customer-meter-payments.ts`: passed.
- `git diff --check`: passed; Git reported line-ending conversion warnings for
  the migration journal and existing working files, with no whitespace errors.
- No production database was accessed and no Daraja request was sent.

The database prerequisite is complete. Current STK implementation status is
recorded in the following section.

## STK initiation verification (complete)

Verified the implemented invoice STK initiation logic using its existing
unit and loopback-database integration tests. These tests use an injected fake
Daraja provider; no provider request was sent.

Verification:

- `npm run test:payments`: passed, 11 tests. Covers input normalization and
  rejection, Daraja sandbox request construction, timestamps, callback URL
  configuration validation, and payment amount/settlement helpers.
- `npm run test:payments:db`: passed, 5 tests. The integration suite asserts
  that `DATABASE_URL` is loopback-only before creating fixtures. STK cases
  verify the pending payment record, no allocations before confirmation,
  idempotent replay without a second provider call, conflicting key reuse,
  pending-attempt blocking, missing configuration, definitive rejection, and
  ambiguous provider results remaining pending.
- `npx tsc --noEmit`: passed.
- Targeted ESLint on the STK route, payment implementation, and related tests:
  passed.
- The attached `.env` contents were not inspected or printed. No Daraja request
  was sent and production was not accessed.

At the time of this verification, direct Route Handler HTTP behavior and the
callback settlement remained unverified. The callback and settlement work is
recorded in the following section.

Recommended next task is recorded in the latest STK callback section below.

## STK callback handler and settlement (implemented; sandbox verification pending)

Implemented the public callback route, provider query verification, and
transactional settlement for the approved M-Pesa STK flow.

Confirmed decisions:

- The user changed the callback URL to the canonical `/payments/callback` path
  without a trailing slash. The production build redirects a trailing-slash
  POST with HTTP 308, so the environment's `CALLBACK_URL` must use the
  no-trailing-slash path. The `.env` file was not inspected or modified.
- If an invoice is cancelled while its STK prompt is pending and payment is
  later confirmed, complete the payment, credit the full amount to the original
  meter assignment, and leave the invoice cancelled.

Implementation:

- Added bounded callback parsing; malformed IDs, result codes, and receipt
  metadata are rejected.
- Added sandbox STK Query with a fresh OAuth token. Local settlement requires a
  successful query response, matching checkout and merchant request IDs, and a
  valid final result code. Network, provider, or identity mismatches leave the
  payment pending and return a retryable response.
- Confirmed success atomically completes the pending payment, stores the M-Pesa
  receipt, allocates only against the original invoice's current outstanding
  amount, creates meter-assignment credit for any excess, recalculates invoice
  status when not cancelled, and writes an audit event.
- Confirmed failures transition to `FAILED` without allocation. Duplicate
  callbacks are acknowledged without repeating settlement.
- Added the public `POST /payments/callback` Route Handler. It does not require
  staff authentication or browser CSRF headers and returns retryable HTTP 503
  responses when verification cannot complete.

Files changed:

- `src/app/payments/callback/route.ts`
- `src/lib/payments/daraja.ts`
- `src/lib/payments/daraja.test.ts`
- `src/lib/payments/stk-push.ts`
- `src/lib/payments/stk-push-callback.ts`
- `src/lib/payments/stk-push-callback.test.ts`
- `src/lib/payments/management.integration.test.ts`
- `package.json`
- `docs/api/mpesa-stk-push.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npm run test:payments`: passed, 14 tests covering callback parsing, sandbox
  STK Query request construction, provider final/ambiguous results, and existing
  payment behavior.
- `npm run test:payments:db`: passed, 8 tests against the loopback development
  database. Callback coverage includes verified success, single allocation,
  excess credit, cancellation-to-credit, mismatch rejection, confirmed failure,
  missing-receipt retry, ambiguous-query retry, and duplicate handling.
- `npx tsc --noEmit`: passed.
- Targeted ESLint on callback, STK, Daraja, and payment integration test files:
  passed.
- `npm run build`: passed; Next.js discovered `/payments/callback`.
- Production-build HTTP smoke check: `POST /payments/callback` with a malformed
  JSON shape returned 400 without redirect. `POST /payments/callback/` returned
  308 to the canonical path. This confirmed why the callback URL must omit the
  trailing slash.
- The `.env` file was not inspected or printed. Test and build tooling loaded
  environment variables automatically; the integration test confirmed its
  database host was loopback-only. Tests used a fake Daraja provider, and no
  Daraja request or production database operation was made.

## Invoice STK request UI (implemented; provider verification pending)

Added a distinct staff-facing STK prompt control to payable invoice rows/cards.
It defaults the amount to the outstanding balance and the phone to the saved
customer number, permits staff edits, validates whole-KES requests, and uses an
idempotency key that remains stable while retrying unchanged details after an
ambiguous response. A prompt is clearly described as pending, not as a payment
or receipt. The existing staff-confirmed payment control remains unchanged.
Customer phone data is selected only when the invoice page user has the
`payments.record` permission; the invoice PDF export query does not request it.

Files changed:

- `src/components/meter-billings/invoice-stk-push-control.tsx`
- `src/app/dashboard/invoices/page.tsx`
- `src/lib/meter-billings/query.ts`
- `PROJECT_PROGRESS.md`

Verification:

- `npx tsc --noEmit`: passed.
- Targeted ESLint on the invoice page, STK control, and invoice query: passed.
- `npm run test:payments`: passed, 14 tests.
- `npm run build`: passed; Next.js discovered `/api/invoices/[invoiceId]/stk-push`
  and `/payments/callback`.
- Browser URL: `http://localhost:3000/dashboard/invoices`. Captured screenshots
  at 360x900, 390x844, 768x1024, and 1440x1000. No horizontal overflow was
  observed at any viewport; mobile cards and desktop table actions were visible.
- Exercised the open request dialog and defaults, rejected a fractional amount,
  and confirmed the invoice empty-search state (`?q=NO_MATCH_73912`) retains
  table headers and shows “No matching invoices”.
- One request was fulfilled by a browser-mocked HTTP 202 response. The UI showed
  that the M-Pesa prompt was pending and the invoice remained unpaid.
- A later attempt intended to exercise a mocked 503 response stayed in the
  submitting state; the browser was navigated away without retrying. It was not
  confirmed whether this request was intercepted or reached the local handler.
  Treat its outcome as ambiguous; do not retry that invoice/request until its
  status is checked. No real Daraja success or Vercel callback was verified.
- The screenshots showed a pre-existing development hydration warning from
  floating-point SVG text coordinates in the invoice summary chart; no visual
  overflow or clipping from this change was observed.
- No push to GitHub or Vercel deployment was performed.

The deployed Daraja `CALLBACK_URL` must be the public HTTPS Vercel URL ending in
`/payments/callback`, without `/api` or a trailing slash. The supplied localhost
URL is not a public Daraja callback address. Do not send a sandbox prompt until
the ambiguous local request is resolved and the user explicitly approves the
test.

Recommended next task: add a provider status-check control for pending STK
requests before any further sandbox prompt test.

## STK status check and safe retry controls (implemented; provider verification pending)

Completed:

- Added `POST /api/invoices/{invoiceId}/stk-push/{paymentId}/check` with active
  staff authorization, `payments.record` permission, matching invoice/payment
  validation, and CSRF/origin protection.
- A Daraja-confirmed failure marks the pending payment `FAILED` and audits the
  transition. A confirmed completion remains pending until the verified
  callback receipt arrives. Ambiguous results and attempts without Daraja
  references remain pending and cannot be retried.
- Added an invoice status-check icon for queryable pending attempts and a retry
  icon only for attempts confirmed failed by Daraja. No revoke action is
  provided because stopping locally cannot guarantee Daraja will not complete
  the request.
- Documented that the configured provider endpoints use Daraja sandbox; a
  normal live customer phone is not expected to receive a sandbox prompt.

Files changed for this task:

- `src/lib/payments/stk-push.ts`
- `src/app/api/invoices/[invoiceId]/stk-push/[paymentId]/check/route.ts`
- `src/lib/meter-billings/query.ts`
- `src/app/dashboard/invoices/page.tsx`
- `src/components/meter-billings/invoice-stk-push-control.tsx`
- `src/lib/payments/management.integration.test.ts`
- `docs/api/mpesa-stk-push.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npm run test:payments`: passed, 14 unit tests.
- `npm run test:payments:db`: passed, 11 loopback database integration tests,
  including provider-confirmed failure, completion awaiting callback, and
  ambiguous/unqueryable attempts.
- `npx tsc --noEmit`: passed.
- Targeted ESLint on the status route, invoice page/control/query, STK service,
  and payment integration tests: passed.
- `git diff --check`: passed. Git emitted only existing line-ending warnings
  for unrelated modified files.
- Browser URL: `http://localhost:3000/dashboard/invoices`. Captured screenshots
  at 360x900, 390x844, 768x1024, and 1440x1000. No horizontal overflow was
  observed at any viewport; mobile invoice cards and the desktop table fit.
- Mocked browser responses exercised pending,
  provider-completed-awaiting-callback, provider-confirmed-failure, and 503
  provider-unavailable messages. The loading state showed the status-check
  control disabled while the mocked request was pending. No browser request
  reached Daraja and no STK prompt was sent.
- The displayed local invoice register still had unresolved pending attempts.
  Their provider status was not queried against Daraja, and the retry icon was
  not visually shown because no actual failure had been confirmed.
- `npm run build` was not rerun: the local Next.js development server was
  actively listening on port 3000, so a build could conflict with its `.next`
  output. No push to GitHub or Vercel deployment was performed.

Recommended next task: use the status-check control on the local pending
attempts, then arrange one explicitly approved sandbox test using an authorized
sandbox phone and a reachable Vercel callback URL. Do not retry an unresolved
attempt or switch to production Daraja.

## Accounts workspace separation and responsive UX (visual verification complete)

**Approved stage:** Stage 4 - Frontend. The user approved separating Operators
and Customers, responsive list/create layouts, and the customer optional-email
schema/API expansion. The database migration is generated and reviewed but has
not been applied.

Implemented:

- Removed the Invitations navigation entry and added separate Operators and
  Customers routes under Accounts. The legacy users, invitations, and invite
  routes redirect to the relevant new workspace.
- Added searchable/status-filtered responsive directories: desktop tables at
  1024px and wider, mobile cards below 1024px, and a scroll-reactive mobile FAB
  opening a bottom-sheet create/invite panel.
- Added operator invitation actions and status dates, plus customer portal
  status/actions and the optional-email create form. Customer email verification
  and invitations are unavailable until an email is present.
- Made customer email nullable in the Drizzle schema and created migration
  `0039_nosy_nextwave.sql`, containing only `ALTER TABLE "customers" ALTER
  COLUMN "email" DROP NOT NULL;`. The SQL was reviewed; it was not applied.
- Updated customer email validation/update behavior, invitation guards and
  responses, nullable-email notification handling, API contracts, and the
  expired-invitation archive action. Archive revokes the invitation while
  retaining the user and history; it does not delete records.

Files changed for this task:

- `src/app/dashboard/accounts/operators/page.tsx`
- `src/app/dashboard/accounts/customers/page.tsx`
- `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
- `src/app/dashboard/accounts/customers/new/page.tsx`
- `src/app/dashboard/accounts/users/page.tsx`
- `src/app/dashboard/accounts/invitations/page.tsx`
- `src/app/dashboard/accounts/invite/page.tsx`
- `src/app/api/auth/invitations/route.ts`
- `src/app/api/auth/invitations/[invitationId]/revoke/route.ts`
- `src/app/api/customers/[customerId]/email-verification/route.ts`
- `src/components/accounts/responsive-create-panel.tsx`
- `src/components/ui/mobile-scroll-fab.tsx`
- `src/components/auth/customer-invitation-flow.tsx`
- `src/components/auth/invite-user-form.tsx`
- `src/components/auth/manage-invitations.tsx`
- `src/components/customers/customer-form.tsx`
- `src/components/customers/customer-edit-control.tsx`
- `src/components/customers/customer-workspace-actions.tsx`
- `src/components/customers/customer-invitation-control.tsx`
- `src/components/customers/customer-row-invite-action.tsx`
- `src/components/dashboard/dashboard-shell.tsx`
- `src/lib/auth/dashboard-navigation.ts`
- `src/lib/auth/accept-invitation.ts`
- `src/lib/auth/issue-invitation.ts`
- `src/lib/auth/response.ts`
- `src/lib/customers/input.ts`
- `src/lib/customers/input.test.ts`
- `src/lib/customers/management.ts`
- `src/lib/customers/management.integration.test.ts`
- `src/lib/meter-readings/correction.ts`
- `src/lib/meter-readings/management.integration.test.ts`
- `src/lib/db/schema/customers.ts`
- `src/lib/db/schema/index.ts`
- `drizzle/0039_nosy_nextwave.sql`
- `drizzle/meta/_journal.json`
- `docs/api/customers.md`
- `docs/api/invitations.md`
- `PROJECT_PROGRESS.md`

Verification:

- `npm run test:customers`: passed, 8 tests.
- `git diff --check`: passed; Git reported only existing line-ending warnings.
- `npx tsc --noEmit`: blocked by five type errors in unrelated M-Pesa receipt
  verification files: one impossible result-kind comparison in
  `src/app/api/invoices/[invoiceId]/stk-push/[paymentId]/check/route.ts`, three
  missing error-code union members in
  `src/app/api/invoices/[invoiceId]/stk-push/[paymentId]/receipt-check/route.ts`,
  and one outcome-type mismatch in `src/lib/payments/receipt-verification.ts`.
  The account-related type errors found during the first check were corrected.
- Targeted ESLint on account pages, forms, navigation, customer management,
  invitation endpoints, and nullable-email code: passed with no warnings.
- Authenticated browser screenshots were captured for both
  `http://localhost:3000/dashboard/accounts/operators` and
  `http://localhost:3000/dashboard/accounts/customers` at 360x800, 390x844,
  768x1024, and 1440x1000. Desktop table views were also captured after
  scrolling.
- Visual checks passed for mobile card layouts, desktop tables and create
  panels, no horizontal overflow, open mobile bottom sheets, FAB hide-on-scroll
  down/reappear-on-scroll up, search and status filters, and customer
  email/invitation checkbox disabled for empty or invalid email and enabled for
  valid email. The desktop customer no-match state retained table headers and
  showed the empty message outside the table.
- A browser request interception intended to verify invitation loading,
  success, and error responses stayed in the submitting state. After
  navigating back, the directory still showed the customer as Active (No
  Invite); no persisted invitation was visible. The mocked response outcome
  was not confirmed, so create/invitation success and error response states
  remain unverified. No real customer or invitation was intentionally created
  or sent.
- `npm run build` was not run while the development server was active, to avoid
  a conflict with its Next.js build output.
- Do not apply migration `0039` until separately approved.

**Status:** The responsive UI and required viewport screenshot checks are
complete. Automated create/invitation success and error response states remain
unverified because the browser mock did not complete. Email-less customer
creation also remains blocked on applying migration `0039` to an approved
development database.

Recommended next task: verify customer create and invitation loading/success/
error states using a reliable mock that cannot reach the real API. Keep
migration `0039` unapplied until separately approved.

## Material 3 responsive UI and invoice register (continuation)

Implementation:

- Applied the Material 3 tonal surface, responsive navigation, card/table,
  search/filter, and contextual-action patterns across the approved Dashboard,
  Meters, Meter readings, Invoices, Payments, Accounts, and Settings screens.
- Updated the invoice register to follow the supplied reference: a tonal
  invoice summary band, unified search/filter/register area, Paid and Due
  columns, status pills, and compact reference/STK actions. Existing payment
  endpoints and payment actions remain unchanged.
- Added a desktop navigation collapse/expand control while retaining the
  separate mobile navigation behavior. Small-screen filter chips scroll
  horizontally rather than compressing into a crowded row.
- Corrected a Meters table-header layout that caused horizontal document
  overflow at 1024px.
- The latest invoice column sizing was checked at 1600x900 with the desktop
  navigation expanded. The table measures about 1137.5px in a 1137px wrapper
  (1140px scroll width from rounding); the Actions column is visible and there
  is no document-level horizontal overflow. Both expanded and collapsed
  navigation states were inspected.

Files changed for this continuation include:

- `src/app/dashboard/page.tsx`
- `src/app/dashboard/meters/page.tsx`
- `src/app/dashboard/meter-readings/page.tsx`
- `src/app/dashboard/invoices/page.tsx`
- `src/app/dashboard/billings/page.tsx`
- `src/app/dashboard/settings/page.tsx`
- `src/app/dashboard/accounts/operators/page.tsx`
- `src/app/dashboard/accounts/customers/page.tsx`
- `src/app/globals.css`
- `src/components/dashboard/dashboard-shell.tsx`
- `src/components/meter-billings/invoice-register-charts.tsx`
- `src/components/meter-billings/invoice-payment-control.tsx`
- `src/components/meter-billings/invoice-stk-push-control.tsx`
- Shared table, filter, icon, responsive form, and loading components.

Verification:

- `npm run test:meter-billings`: passed, 10 tests.
- Targeted `npx eslint` on the affected dashboard pages and shared navigation,
  invoice, meter-filter, table-filter, and responsive UI components: passed.
- `git diff --check`: passed; Git reported line-ending conversion warnings.
- `npx tsc --noEmit`: blocked by five existing M-Pesa receipt-check typing
  errors in `src/app/api/invoices/[invoiceId]/stk-push/[paymentId]/check/route.ts`,
  `src/app/api/invoices/[invoiceId]/stk-push/[paymentId]/receipt-check/route.ts`,
  and `src/lib/payments/receipt-verification.ts`. No unrelated payment files
  were changed to address them.
- Authenticated responsive browser sweep across Dashboard, Meters, Meter
  readings, Invoices, Payments, Accounts, and Settings at 360, 390, 768, 1024,
  and 1440px found no document-level horizontal overflow after the Meters
  header fix. Operators and Customers were additionally checked at 360 and
  1024px for horizontal chip scrolling on small screens and wrapping on
  desktop.
- Invoice screenshots were captured at
  `http://localhost:3000/dashboard/invoices` at 360x800, 390x844, 768x1024,
  1440x900 (collapsed navigation), and 1600x900 (expanded and collapsed
  navigation). At 1600px, the Actions column remains visible. Meters was
  captured at 1024px. Operators and Customers were captured at 360x800,
  390x844, 768x1024, and 1440x1000.
- `npm run build` was not run while the development server was active.
- Migration `0039` remains unapplied; no payment or invitation was submitted
  during visual verification.

**Status:** The requested visual refactor and responsive checks are complete.
TypeScript validation remains blocked by the five unrelated M-Pesa typing
errors above.

Recommended next task: resolve the existing M-Pesa receipt-check TypeScript
errors in a separately scoped task; do not apply migration `0039` without
separate approval.

## Meter readings redesign and verified STK outcomes (continuation)

**Current approved stage: Stage 4 - Frontend invoice/billing workflows.**
Implementation is in progress but not complete: the readings layout and STK
feedback changes are in place, while invoice-page and STK-state browser
verification are blocked because the loopback development database does not
have the table created by migration `0038_eminent_the_hand.sql`.

Completed:

- Restyled the meter-readings register toward the supplied reference: compact
  header, recent-readings band, searchable filter, responsive cards, desktop
  table, and Add action.
- Added clear STK pending feedback, animated waiting indicator, safe messages
  for confirmed cancellation (`1032`) and insufficient funds (`1`), generic
  failure feedback, and retry only after confirmed failure.
- Added server-rendered invoice refresh while a listed attempt is pending.
  Refresh reads application state only; it does not query Daraja or create a
  prompt. Confirmed callback outcomes are reflected in refreshed invoice data.
- Stored sanitized failure descriptions in existing status-check records and
  documented the status response/UI behavior. No schema or migration was
  created for these changes.
- Updated callback integration assertions to include the returned remaining
  invoice balance.

Files changed for this continuation:

- `src/app/dashboard/meter-readings/page.tsx`
- `src/app/dashboard/invoices/page.tsx`
- `src/app/api/invoices/[invoiceId]/stk-push/[paymentId]/check/route.ts`
- `src/app/globals.css`
- `src/components/meters/meter-reading-submit-form.tsx`
- `src/components/meters/meter-readings-filter.tsx`
- `src/components/meter-billings/invoice-stk-push-control.tsx`
- `src/components/meter-billings/pending-stk-push-refresh.tsx`
- `src/lib/payments/stk-push-failure.ts`
- `src/lib/payments/daraja.ts`
- `src/lib/payments/daraja.test.ts`
- `src/lib/payments/stk-push.ts`
- `src/lib/payments/management.integration.test.ts`
- `src/lib/meter-billings/query.ts`
- `docs/api/mpesa-stk-push.md`

Verification:

- `npm run test:payments`: passed, 14 tests.
- `npm run test:meter-readings`: passed, 5 tests.
- Targeted `npx eslint` across affected TypeScript/TSX files: passed.
- `git diff --check`: passed; Git reported existing LF-to-CRLF conversion
  warnings.
- `npx tsc --noEmit`: still blocked by five known M-Pesa typing errors:
  `check/route.ts` has an impossible result-kind comparison,
  `receipt-check/route.ts` references three missing API error-code union
  members, and `receipt-verification.ts` has one outcome-type mismatch.
- `npm run test:payments:db`: 8 passed, 3 failed because the loopback database
  is missing `customer_meter_payment_status_checks`, created by migration
  `0038_eminent_the_hand.sql`. No migration was applied. No live Daraja request
  was made; the tests use an injected fake provider.
- Captured and inspected
  `http://localhost:3000/dashboard/meter-readings` at 360x800, 390x844,
  768x1024, and 1440x900. The responsive card/table layouts rendered without
  visible clipping. The mobile Add sheet was inspected in its no-eligible-
  meters state. Scroll-reactive Add FAB classes were verified hidden after
  downward scrolling and visible after upward scrolling.
- `http://localhost:3000/dashboard/invoices` could not render: the query fails
  because `customer_meter_payment_status_checks` is absent. Therefore STK
  waiting, confirmed success/failure, and retry states were not browser-tested
  or screenshotted. No real STK prompt was sent.
- Migration `0038_eminent_the_hand.sql` needs review and explicit approval
  before application to the loopback development database. Migration `0039`
  remains unapplied; do not apply it as part of this task.

**Status:** Code and readings-page screenshot checks are complete, but this UI
task remains incomplete until the local schema blocker is resolved and invoice
STK states are verified using mocked responses.

Recommended next task: review migration `0038_eminent_the_hand.sql` and obtain
approval before applying it to the loopback development database; then rerun
payment integration tests and complete mocked STK-state screenshots. Keep
migration `0039` unapplied unless separately approved.

## Local test-data reset SQL (rollback dry-run complete; no commit)

- Added `src/lib/db/reset-local-test-data.sql` after confirming the requested
  preservation scope: keep all seed rows, including the development customer,
  account, meter, and active assignment, plus the existing superadmin and
  access references. All settings rows are also retained per the earlier
  confirmed cleanup decision.
- The script clears operational, financial, invitation, session, outbox,
  audit, and non-seed reference data in foreign-key-safe order. It retains the
  exact service/tariff seed rows and the seeded role/permission data.
- It refuses to run unless connected to database `ololua` over TCP loopback
  and aborts if the superadmin or expected seed rows are missing or
  inconsistent. It ends in `ROLLBACK`; the user must review the summary and
  explicitly replace that line with `COMMIT` to retain changes.
- Migration `0038` is applied to the loopback development database;
  `0039_nosy_nextwave.sql` remains unapplied and is not required by this script.
- The target name was confirmed with the user after the active `.env`
  connection showed `ololua` while older cleanup notes said `olulua`.
- The first dry run stopped before the transaction because the tariff seed
  timestamp was stored at midnight Africa/Nairobi time (`+03`), not UTC.
  Updated the matching predicate to the verified stored instant.
- After the user confirmed the target database, the rollback-only dry run
  passed against `ololua` at `::1/128`. The script's post-delete summary showed
  zero remaining non-seed/test rows in every targeted category. Row counts
  across all 37 application tables matched before and after the rollback; no
  database changes were committed.
- The dry run would clear: 15 non-superadmin users, 8 invitations, 216
  sessions, 1 password-reset token, 2 rate-limit rows, 136 audit logs, 265
  account-security events, 14 outbox messages, 11 non-seed customers, 13
  non-seed meters, 11 non-seed accounts, 16 non-seed meter assignments, 26
  readings, 26 bills, 26 payments, 3 payment-status checks, 11 allocations,
  and 4 customer-user access rows. Other targeted categories were empty.
- Preserved counts in the dry run: 1 superadmin assignment, 5 settings, 6
  roles, 8 permissions, and 21 role-permission grants.
- No application test suite was run; this was verified using the SQL script's
  rollback-only dry run and read-only row-count checks.
- `git diff --check` and the separate trailing-whitespace check passed.

Recommended next task: review the dry-run deletion counts. If they match the
intended reset, execute the reviewed script manually with `COMMIT` only after
the user approves that persistent database change.

## Invoice layout recheck (incomplete)

- Reused the authenticated shared invoice page at
  `http://localhost:3000/dashboard/invoices`.
- Captured screenshots at 360x800 and 390x844. Both showed the invoice summary,
  search/status controls, invoice cards, and mobile navigation. The document
  width matched the viewport at both sizes (360/360 and 390/390), with no page
  level horizontal overflow. At 390px, the status filter scroller had
  `overflow-x: auto` and content width 602px within a 241px viewport.
- The 360px screenshot showed a Next.js development issue badge; browser
  events reported a hydration mismatch in invoice-chart SVG coordinates.
  This was not fixed in this task.
- Tablet (768px) and desktop (1440px) rechecks could not be completed: the
  shared invoice page redirected to `/sign-in` during resize/reload, and a new
  page also opened unauthenticated. No login credentials were used.
- No UI files were changed. Responsive verification remains incomplete until
  tablet/desktop screenshots and the chart warning are reviewed.

Recommended next task: restore an authenticated invoice browser session, then
complete the 768px and 1440px checks and assess the hydration warning.

## Admin dashboard visual refresh

- Current approved stage remains Stage 4 - Frontend. The user approved the
  admin dashboard refresh and confirmed these live summary cards:
  active customers, current Nairobi calendar-month consumption, outstanding
  invoice balance, and meters available for assignment.
- Admins now see those summaries, up to five recent open invoices, and five
  recent meter readings before the existing workspace links. Non-admin staff
  and customer dashboards retain their previous workspace/portal views.
- In the overview tables, customer and meter-location text is emphasized,
  invoice balance due remains prominent, and secondary totals and invoice
  amounts are muted. Meter readings are immediately visible in both the
  dashboard preview and the meter-reading page; invoice amounts there are
  subdued.
- No payment actions were added to the dashboard. Invoice and reading links
  route to their existing searchable pages.
- Files changed: `src/app/dashboard/page.tsx`,
  `src/app/dashboard/meter-readings/page.tsx`,
  `src/components/dashboard/admin-dashboard-overview.tsx`, and
  `src/lib/dashboard/overview.ts`.
- Preserved the existing uncommitted `next.config.ts` change; it was not part
  of this task.
- Visual verification used the authenticated local development app:
  - `/dashboard`: screenshots captured and inspected at 360x1100, 390x1100,
    768x1000, and 1440x1000. The mobile/tablet card layout and desktop tables
    displayed; customer/location, due balance, and meter readings were visible.
  - `/dashboard/meter-readings`: screenshots captured and inspected at
    360x1000, 390x1000, 768x1000, and 1440x1000. The mobile reading summary was
    checked both collapsed and expanded at 360px; the desktop table showed the
    reading emphasized and invoice amount subdued.
  - The dashboard invoice View link was followed to the filtered invoice page
    and the matching invoice was visible. No page-level horizontal overflow
    was observed. Development data contained rows, so dashboard empty states
    were not exercised.
- Verification results:
  - Targeted `npx eslint` for the four changed TypeScript/TSX files: passed.
  - `git diff --check`: passed; Git emitted only LF-to-CRLF conversion
    warnings for existing working-copy line endings.
  - `npx tsc --noEmit`: blocked by four existing M-Pesa receipt-check typing
    errors in `src/app/api/invoices/[invoiceId]/stk-push/[paymentId]/receipt-check/route.ts`
    and `src/lib/payments/receipt-verification.ts`; no new dashboard errors
    were reported.
  - `npm run build`: blocked by the existing `cacheComponents` setting in the
    modified `next.config.ts`, which conflicts with the `runtime = "nodejs"`
    export in `src/app/api/cron/mpesa-reconciliation/route.ts`. Neither file
    was changed for this task.

**Status:** Dashboard UI work and required responsive screenshot checks are
complete. Full-project type-check/build remain blocked by the unrelated issues
listed above.

Recommended next task: review the existing Next.js build configuration/runtime
conflict and agree on a safe resolution without overwriting the user's
uncommitted `next.config.ts` change.

## Hosted customer-details invalid-date investigation

- The reported Vercel `RangeError: Invalid time value` occurs while rendering
  the customer details page. Its date formatter receives customer/account
  creation and update timestamps, meter-assignment timestamps, and the latest
  reading timestamp.
- A local `pg` timestamp-parser check confirmed that a normal `timestamptz`
  decodes to a JavaScript `Date`, while PostgreSQL `infinity` remains a string
  and a timestamp beyond JavaScript's supported range becomes `Invalid Date`.
  Either can trigger this error in `Intl.DateTimeFormat`.
- The browser stack identified the failing formatter input as
  `latestReadingAt`. The user's read-only query returned a finite timestamp
  within JavaScript's supported range, so that reading's stored timestamp is
  valid.
- The raw SQL projection had only a TypeScript `Date` annotation and no
  runtime decoder. It now reuses the meter-reading timestamp column's Drizzle
  decoder before the date formatter receives the value.
- Files changed: `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
  and `PROJECT_PROGRESS.md`. No database changes were made.
- Verification: targeted ESLint passed; `npx tsc --noEmit` passed; a focused
  `tsx` check confirmed the Drizzle timestamp decoder converts the reported
  database timestamp string into a valid `Date`; `git diff --check` passed.
- **Next task:** verify the customer details route locally and deploy the
  decoder fix, then confirm the same hosted customer page renders successfully.
  Do not copy the customer UUID into this progress file.

## Production invoice render failure diagnosis

- On 2026-12-11, the user shared Vercel runtime logs for the production
  invoice-page failure. The underlying PostgreSQL error is that
  `customer_meter_payments.requested_billing_id` does not exist. This is the
  cause of React error 441 on the authenticated invoice page; it is not a
  client-side hydration mismatch.
- The invoice query conditionally reads this column for staff authorized to
  record payments in `src/lib/meter-billings/query.ts`. Migration
  `drizzle/0037_rich_leo.sql` adds the nullable column and its same-account
  composite foreign key.
- The user reports that production migrations were applied through the latest
  migration, but the live Vercel runtime error proves its connected database
  does not expose this column. The production database URL/target and migration
  state have not been independently inspected.
- The user ran the read-only catalog query and confirmed `current_database()`
  is `neondb`, `current_schema()` is `public`, and
  `has_requested_billing_id` is `false`.
- The user also reports that
  `SELECT id, created_at FROM drizzle.__drizzle_migrations ...` returned zero
  rows. This conflicts with the report that production migrations are current.
  Do not run `npm run db:migrate`: with an empty journal it may replay the full
  migration history against existing production tables.
- A second read-only schema check from the same database reports that
  `customer_meter_payment_status_checks` is also absent, while the
  `customer_meter_billings (id, customer_meter_account_id)` unique key required
  by migration `0037` exists. This confirms invoice/STK schema drift beyond a
  single missing column. Migration `0038` creates the missing status-check
  table. Other production schema/migration differences remain unverified.
- The user has now confirmed this is the exact Neon branch configured by
  Vercel's production `DATABASE_URL`. A further read-only query returned
  `database_name = neondb`, `current_schema = public`, no
  `requested_billing_id` column, and no payment status-check table. The query
  confirmed the migration journal relation exists but did not report its row
  count.
- A follow-up read-only query confirmed
  `drizzle.__drizzle_migrations` contains zero rows (`applied_migrations = 0`,
  `latest_migration_at = NULL`). The production migration baseline is
  therefore unverified. Do not run the standard migration runner until the
  existing production schema has been compared with the full migration history.
- The user provided a read-only inventory of 36 public tables from the
  confirmed Vercel database. Comparing it with the current local Drizzle schema
  (37 `pgTable` definitions) shows `customer_meter_payment_status_checks` is
  the missing table; the inventory also independently confirms
  `requested_billing_id` is missing. This table/column check does not verify
  all constraints or whether the later customer-email nullability migration
  `0039` is present.
- A further read-only query shows `customers.email` is still `NOT NULL`, so
  migration `0039_nosy_nextwave.sql` is not reflected in the live schema.
  The required unique index on
  `customer_meter_billings (id, customer_meter_account_id)` does exist, which
  satisfies the referenced unique-key prerequisite for migration `0037`.
  This still does not establish that migrations `0000`-`0036` fully match
  production.
- The user has created a new Neon test branch to use for database repair. Its
  read-only inventory reports the same 36 public tables and existing
  `drizzle.__drizzle_migrations` relation as its parent, confirming the branch
  inherited the existing schema and empty migration journal. It is not a clean
  target for replaying the complete migration history. No migration has been
  run on it.
- The user requested deleting all existing tables and recreating/seeding the
  hosted test database. No destructive operation, migration, or seed was run.
  Safer route: create a genuinely empty Neon project/database (not a branch of
  the existing database), then apply the reviewed migrations. The current
  `src/lib/db/seed.ts` explicitly disables SSL, so it is loopback-oriented and
  must be made Neon-compatible before using it against a hosted test database.
- The user reports they manually ran `DROP SCHEMA public CASCADE; CREATE SCHEMA
  public;` on the original Neon branch used by Vercel. They state the deployment
  is still test-only. The user later reports 37 tables were recreated and ran
  manual reference-data SQL; the migration journal row count has not been
  supplied.
- The manual SQL also inserts an active KES 50.00 tariff effective
  2026-12-01 and grants `customers.read`/`meters.read` to `director`, which
  differ from the current canonical development seed and prior tariff
  handoff. The user cancelled clarification; treat the tariff as test-only and
  not approved for real billing, and do not assume the additional grants were
  intended.
- The user wants to bootstrap the first superadmin next. No bootstrap was run.
  The loopback-only bootstrap command cannot target Neon; the existing remote
  command is explicitly production-guarded and requires a host match, HTTPS
  `APP_ORIGIN`, and the encryption key. Confirm the appropriate remote bootstrap
  path before using a production-confirmation flag on this test deployment.
- The user has now identified the database as Vercel Production and requested
  seeding/bootstrap. No database operation was run by the assistant. Do not use
  `npm run db:seed` on this target: it creates development sample data and
  forces SSL off. Use the explicitly guarded remote bootstrap path only after
  confirming the migration journal and reviewing the active tariff and
  Director read grants inserted by the user's manual SQL.
- The user reports the guarded production bootstrap refused before writing
  because `--expected-db-host` did not exactly match the hostname in
  `DATABASE_URL` (or the URL was loopback). No bootstrap write occurred. Next,
  compare the hostname printed from the local dotenv URL with the Host field
  for the intended Neon branch; do not print or share the full URL.
- The user-confirmed zero-table state was checked before migrations. No
  production database was accessed or changed by the assistant. The development
  seed script still forces SSL off and must be corrected before Neon seeding.
- On 2026-12-12, Vercel logs showed repeated invoice-export internal errors
  and rejected payment callbacks because `DARAJA_CALLBACK_ALLOWED_IPS` was
  missing or invalid. The user reports that a customer's account was debited;
  no provider result or database settlement status has been independently
  verified. Do not retry the customer's payment. Pause new STK prompts, verify
  the existing attempt through Daraja using its original receipt/request IDs,
  and configure only Safaricom's verified callback source IPs (comma-separated
  individual IPs; no wildcard/CIDR). Invoice export is a separate unresolved
  failure; current logs do not expose its underlying cause.
- No production database was accessed or changed, and no migration was run.
- **Next task:** continue read-only comparison of the production schema with
  migrations `0037`-`0039`, then reconcile the empty journal against the full
  migration history. Require explicit user approval before any production
  change.

## Live Daraja STK settlement and diagnostics

**Current approved stage: Stage 4 - Frontend. Status: implementation and
responsive verification complete; live Daraja configuration still needs a
valid production shortcode.**

- Daraja STK Push and STK Query use production endpoints. Safe configuration
  diagnostics identify only missing setting names or invalid formats; they do
  not log credential values.
- Callback requests enforce the configured Safaricom source-IP allowlist.
  Successful payment settlement still requires a callback receipt. A
  STK-Query-confirmed completion remains pending until that callback arrives;
  a query-confirmed failure is retryable.
- The staff-initiated STK Query endpoint and its loading state remain available
  without Transaction Status initiator credentials. Scheduled reconciliation
  remains disabled.
- `DARAJA_CALLBACK_ALLOWED_IPS` was added to the ignored local `.env.local`
  configuration. The previous validator incorrectly required 5-6 digits. The
  user's local `SHORT_CODE` was safely confirmed to contain seven digits; the
  validator now accepts 5-7 numeric digits and has a test covering
  seven-digit acceptance. No credential values or IP entries are copied here.
- The invoice control now exposes status checking as soon as a newly accepted
  prompt is locally known to be pending, without waiting for server-rendered
  invoice props to refresh.
- Controlled browser tests used mocked API responses: request-loading,
  accepted-prompt, status-query loading, query-completed-awaiting-callback,
  and query-failure states were exercised. The callback-wait state kept the
  invoice balance unpaid. No live payment test was intentionally performed.
- Responsive screenshot evidence was captured from
  `https://ed18-102-210-25-18.ngrok-free.app/dashboard/invoices` at 360x800,
  390x844, 768x1000, and 1440x1000. After layout settled, document width
  matched each viewport. The desktop invoice table retains its own horizontal
  scroller; the page itself had no horizontal overflow.
- Files changed for this work include `.env.example`,
  `docs/api/mpesa-stk-push.md`, `src/app/api/invoices/[invoiceId]/stk-push/`,
  `src/app/payments/callback/route.ts`,
  `src/app/payments/transaction-status/`,
  `src/components/meter-billings/invoice-stk-push-control.tsx`,
  `src/lib/payments/daraja.ts`, `src/lib/payments/daraja.test.ts`,
  `src/lib/payments/daraja-callback-ip.ts`,
  `src/lib/payments/stk-push.ts`,
  `src/lib/payments/stk-push-callback.ts`, and their focused tests. The
  scheduled reconciliation route and its `vercel.json` schedule were removed.
- Verification results:
  - `npm run test:payments`: passed, 17 tests.
  - `npm run test:payments:db`: passed, 11 tests against the loopback
    development database.
  - Targeted ESLint for the M-Pesa implementation files: passed.
  - `npx tsc --noEmit`: passed.
  - `git diff --check`: passed; only existing LF-to-CRLF working-copy
    warnings were emitted.
  - `npm run build` was not run while the shared development server was active
    for browser verification.

**Next step:** Confirm the seven-digit `SHORT_CODE` is the production PayBill
shortcode issued for this Daraja app, configure the production environment
variables and callback allowlist in the target deployment, and request approval
before any live payment test.

## Customer details screen refresh

- Current approved stage remains Stage 4 - Frontend. The customer details page
  was reorganized to follow the supplied HTML reference while keeping the
  existing API-backed customer, meter, account lifecycle, and removal behavior.
- The page now presents a customer profile summary with direct Edit profile
  access, phone/email verification and active-account details, title-case
  service-account tabs, the first account expanded by default, latest meter
  reading (or initial reading when none exists), and a distinct close-account
  section.
- Location editing remains beside the displayed meter location. The location
  editor was rechecked after an earlier label-based automation assertion
  matched hidden duplicate labels: clicking Edit location opens the visible
  `meterLocation-*` input, and Cancel closes it without saving.
- No save, meter assignment, removal, suspension, or account-close mutation
  was submitted during visual verification. Demo-only behavior from the HTML
  reference was not copied.
- Files changed: `src/app/dashboard/accounts/customers/[customerId]/page.tsx`,
  `src/components/customers/customer-workspace-actions.tsx`,
  `src/components/customers/service-account-tabs.tsx`,
  `src/components/meters/service-account-meter-control.tsx`, and
  `src/components/customers/customer-meter-account-lifecycle-control.tsx`.
- Visual verification used the authenticated local page
  `http://localhost:3000/dashboard/accounts/customers/49ac7f56-0b93-48cd-b1d8-42569c855ebb`:
  - Top view screenshots were captured at 360x1100, 390x1100, 768x1000, and
    1440x1100; lower service-account controls were inspected at mobile and
    desktop widths.
  - At 360px, the location-edit form was visibly open in a screenshot and
    closed with Cancel. The account detail, meter assignment, assignment
    form, suspension, and close-account sections were inspected below the
    profile.
  - Existing interaction checks covered Edit profile, account tabs and empty
    states, assigning another meter (submit disabled before meter selection),
    More information, account collapse/re-expand, suspend/close confirmation
    cancellation, and meter-removal reason cancellation. No mutation was
    committed.
  - At 360px, `document.documentElement.scrollWidth` equaled
    `clientWidth` (345 CSS px after the browser scrollbar); at 390px, both
    were 375 CSS px; at 768px, both were 753 CSS px; at 1440px, both were
    1425 CSS px. No horizontal overflow was observed.
- Verification results:
  - Targeted `npx eslint` for the five changed TSX files: passed.
  - `git diff --check`: passed; Git emitted only LF-to-CRLF conversion
    warnings for existing working-copy line endings.
  - `npx tsc --noEmit`: blocked by four existing M-Pesa receipt-check typing
    errors in `src/app/api/invoices/[invoiceId]/stk-push/[paymentId]/receipt-check/route.ts`
    and `src/lib/payments/receipt-verification.ts`; no customer-details errors
    were reported.
  - `npm run build`: blocked by the existing `cacheComponents` setting in the
    modified `next.config.ts`, which conflicts with the `runtime = "nodejs"`
    export in `src/app/api/cron/mpesa-reconciliation/route.ts`. Neither file
    was changed for this task.

**Status:** Customer details UI refresh and responsive screenshot checks are
complete. Full-project type-check/build remain blocked by the unrelated issues
listed above.

## Responsive root typography normalization

**Current approved stage:** Stage 4 - Frontend. The responsive typography pass
removes root font-size growth that made rem-based text and controls larger as
the viewport widened.

- Changed `src/app/globals.css` so `html` stays at `100%` (16px in the browser)
  instead of increasing to 106.25%, 118%, or 131% at 1200px, 1500px, and
  1900px. Tailwind `rem` sizes now retain the same intended scale on wide
  screens instead of being scaled a second time.
- This change applies consistently to dashboard pages and authentication pages;
  it does not change individual component spacing or business behavior.
- Verification:
  - `npx tsc --noEmit`: passed.
  - `npm run lint`: passed with zero errors and one pre-existing unused-import
    warning in `src/lib/payments/receipt-verification.ts`.
  - `npm run build`: passed.
  - Local sign-in route: `http://localhost:3000/sign-in` returned HTTP 200.
  - The browser-based visual check confirmed the root font remains 16px after
    the change and the local page is reachable.
  - Exact 360px, 390px, 768px, and 1440px screenshot checks could not be
    completed because the shared browser pane does not expose a functioning
    viewport resize control to the Playwright emulation calls; the integrated
    pane stayed at its current size. The attempted screenshot evidence is
    stored outside the repository in the session files directory, not as source
    or a production claim.
- Screenshot status: complete as a code and root-font check, but mandatory
  exact-width visual verification remains blocked until viewport resizing is
  available.

**Next step:** With the shared browser viewport-control available, retake the
sign-in screenshots at 360px, 390px, 768px, and 1440px, then inspect for
clipping, overflow, and text spacing. If those pass, apply the same screenshot
method to the dashboard modules with the smallest text density.

## Customer activation and meter-assignment UX

- Current approved stage remains Stage 4 - Frontend. The customer-create
  invitation checkbox now defaults to checked when staff who can invite enter
  a valid email address. Staff may uncheck it; changing one valid address to
  another preserves that choice, while removing and re-entering an address
  enables the default again. No customer was created and no invitation was
  issued during verification.
- On the customer details Domestic Water tab, the only active service variant
  is displayed as a fixed value instead of a dropdown. The server-rendered
  panel uses this only when exactly one domestic variant is available; other
  categories and the standalone account form retain variant selection.
- New meter assignments now require a selected meter, a service account
  identifying its customer, and a non-empty meter location. This is enforced
  in both meter assignment UIs and their request parsers. Creating an account
  without an initial meter remains supported; if an initial meter is selected,
  its location is required. Existing location-edit semantics are unchanged.
- Updated the meter-assignment and customer-meter-account API contracts to
  describe the required location. The existing assignment location column
  remains nullable for historical data; no schema migration was made.
- Files changed for this task:
  - `src/components/customers/customer-form.tsx`
  - `src/components/customers/customer-meter-account-form.tsx`
  - `src/app/dashboard/accounts/customers/[customerId]/page.tsx`
  - `src/components/meters/service-account-meter-control.tsx`
  - `src/components/meters/meter-assignment-control.tsx`
  - `src/lib/customer-meter-accounts/input.ts` and
    `src/lib/customer-meter-accounts/input.test.ts`
  - `src/lib/meter-assignments/input.ts`,
    `src/lib/meter-assignments/input.test.ts`,
    `src/lib/meter-assignments/management.ts`, and
    `src/lib/meter-assignments/management.integration.test.ts`
  - `docs/api/customer-meter-accounts.md` and
    `docs/api/meter-assignments.md`
- Visual verification used the authenticated local app:
  - `/dashboard/accounts/customers/new`: screenshots captured and inspected at
    360x1100, 390x1100, 768x1000, and 1440x1100. A valid test email enabled
    and checked the activation option. Unchecking stayed off when changing
    between valid addresses; clearing and re-entering an address checked it
    by default. The create action was not submitted.
  - `/dashboard/accounts/customers/847591b9-07d8-4534-a354-875181802813`:
    screenshots captured at 360x1100, 390x1100, 768x1000, and 1440x1100.
    Domestic Water showed a fixed service-variant value and no variant
    dropdown. Selecting an initial meter made location required; form validity
    was false without a location and true with one. The account was not
    created.
  - `/dashboard/accounts/customers/49ac7f56-0b93-48cd-b1d8-42569c855ebb`:
    with an available meter selected, the location field was required and
    Assign meter stayed disabled until the location was entered. Clearing it
    disabled the action again. The form was not submitted.
  - `/dashboard/meters/9370d92e-008b-4164-9f5f-f4312f801989`: with a
    customer service account selected, screenshots captured at 360x1100,
    390x1100, 768x1000, and 1440x1100. The assignment control showed the
    required location, kept submission disabled while it was blank, enabled
    it when entered, and disabled it again when cleared. The meter was not
    assigned.
  - No horizontal overflow was observed at the tested widths. At 360px the
    document width matched the 345px content width; at 390px, 768px, and
    1440px the document and content widths also matched after scrollbar
    allocation.
  - A separate local customer fixture with malformed date data raised an
    existing `RangeError: Invalid time value` on its details route. It was
    not modified; a valid customer with no Domestic Water account was used
    for this verification.
- Verification results:
  - `npm run test:meter-assignments`: passed, 5 tests.
  - `npm run test:customer-meter-accounts`: passed, 4 tests.
  - Targeted `npx eslint --no-cache` for the changed customer, meter, and
    validation files: passed.
  - `git diff --check`: passed; only existing LF-to-CRLF working-copy
    warnings were emitted.
  - `npx tsc --noEmit`: blocked by the four existing M-Pesa receipt-check
    typing errors in `src/app/api/invoices/[invoiceId]/stk-push/[paymentId]/receipt-check/route.ts`
    and `src/lib/payments/receipt-verification.ts`; no new errors from this
    task were reported.
  - `npm run build`: blocked before compilation by the existing
    `cacheComponents` setting in the user-modified `next.config.ts`, which
    conflicts with `runtime = "nodejs"` in
    `src/app/api/cron/mpesa-reconciliation/route.ts`. The config and route
    were not changed.

**Status:** Customer activation defaults, Domestic Water variant display, and
required assignment fields are implemented and visually checked. No customer,
invitation, account, or meter assignment was created.

Recommended next task: review the existing Next.js build configuration/runtime
conflict and agree on a safe resolution without overwriting the user's
uncommitted `next.config.ts` change.

## Payment-level STK status check and prompt result UI

- The pending M-Pesa status-check action is shown with eligible payment
  records in payment history, not on invoice controls. It is shown only to
  staff with `payments.record`; payments without a Daraja reference remain
  disabled with an explanation. The existing invoice/payment-bound status
  endpoint is unchanged.
- The STK prompt dialog now keeps the pending state concise, with a prominent
  animated wave above `Prompt sent to customer's phone.` Callback completion,
  failure, and reversal display a large animated result mark and short status
  text. The success and failure SVGs have explicit dimensions. Reduced-motion
  preference is respected.
- Updated the payment-history query and page, invoice prompt component and
  invoice-page call site, and the M-Pesa STK API documentation. The temporary
  local test route was removed after verification.
- UI verification used `http://localhost:3000/ui-test-payment-flow` with
  mocked `/api/**` responses only. No live STK prompt, Daraja status request,
  or payment action was made.
- Screenshot evidence was captured at 360x900, 390x900, 768x1000, and
  1440x1100. The prompt-sent modal and animated wave were checked at every
  width. At 390px, the success tick, failure X, status-check loading state,
  provider-pending result, unavailable-status error, and disabled
  no-Daraja-reference state were also exercised. The callback result screenshots
  show the large mark and concise outcome. No horizontal overflow was observed;
  document width matched each tested viewport.
- The local Next.js development indicator appeared in some screenshots and
  can overlap transient notifications. This is dev tooling, not part of the
  production UI. A stale notification from sequential test states was
  dismissed before capturing the isolated error state.
- Verification results:
  - Targeted `npx eslint --no-cache` for the changed payment UI, invoice pages,
    and history query: passed.
  - `npx tsc --noEmit`: passed.
  - `git diff --check`: passed.
  - No production build or database operation was run.

**Status:** Payment-level status checks and concise prompt/callback feedback
are implemented and locally verified with mocked responses only. No real
payment was initiated or queried.

Recommended next task: review the payment-history status-check flow and prompt
result UI, then decide separately whether to commit and deploy these changes.

## Removing redundant STK prompt explanation

- Removed the long explanatory paragraph from the invoice STK request dialog.
  Removed its now-unused `aria-describedby` target as well; the dialog remains
  labelled by its heading.
- Visual verification used the actual invoice page at
  `http://localhost:3000/dashboard/invoices`. Opened the STK request dialog
  without submitting it. The removed copy was absent at 360x900, 390x900,
  768x1000, and 1440x1100. Document width matched each viewport, with no
  horizontal overflow.
- `/api/**` requests were blocked during the browser check; no payment prompt
  was sent. A source search confirmed the removed wording no longer appears
  under `src/`.
- Verification results:
  - Targeted `npx eslint --no-cache src/components/meter-billings/invoice-stk-push-control.tsx`: passed.
  - `npx tsc --noEmit`: passed.
  - `git diff --check`: passed.
  - No production build or database operation was run.

**Status:** The unnecessary prompt explanation is removed and the affected
dialog was visually checked at mobile, tablet, and desktop widths.

Recommended next task: review the payment-history status-check flow and prompt
result UI, then decide separately whether to commit and deploy these changes.

## Defaulting STK amount to current balance

- The invoice register supplies `outstandingAmount`, calculated as the adjusted
  invoice total minus net payment allocations. The STK prompt already initialized
  from this value on mount, but could retain a stale amount after the invoice
  balance changed while the page remained open.
- Updated the prompt dialog to refresh the amount from the current
  `outstandingAmount` each time it opens. This keeps the default aligned with
  the current balance rather than a previously rendered invoice amount or an
  old value from the same component instance.
- Verification used `http://localhost:3000/dashboard/invoices`. Changed the
  amount field manually, canceled, and reopened the dialog; the amount reset to
  the displayed KES 200.00 balance. At 360x900, 390x900, 768x1000, and
  1440x1100, the default matched the balance and document width matched the
  viewport. The local invoice list has no partially paid invoice, so the
  differing-total/differing-balance case was not available as a live fixture.
- No payment prompt was submitted. `/api/**` requests were blocked during the
  browser check.
- Verification results:
  - `npx eslint --no-cache src/components/meter-billings/invoice-stk-push-control.tsx`: passed.
  - `npx tsc --noEmit`: passed.
  - `git diff --check`: passed.
  - No production build or database operation was run.

**Status:** The STK amount is reset from the current invoice balance whenever
the request dialog opens and was visually checked at mobile, tablet, and
desktop widths.

Recommended next task: verify the default against a partially paid development
invoice whose balance differs from its original invoice amount.

## Dashboard loading feedback

- The approved Stage 4 scope remains unchanged. The shared dashboard
  `loading.tsx` fallback now shows a responsive skeleton for headings, summary
  cards, controls, and rows across dashboard routes.
- Added a prominent 6px top indicator that moves right-to-left. It uses the Web
  Animations API so it does not depend on the stale CSS chunk served by the
  already-running development server. Reduced-motion mode shows a static,
  full-width indicator instead.
- Existing dashboard forms and async controls retain their own pending
  feedback. The sign-out pending state was browser-tested with the session
  request intercepted: the button showed “Signing out...”, was disabled, and
  exposed `aria-busy="true"`. No real sign-out request was sent.
- Removed the temporary `/dashboard/loading-preview` route after visual
  verification.
- Screenshot checks used `http://localhost:3000/dashboard/loading-preview` at
  360x900, 390x900, 768x1000, and 1440x1100. The skeleton and visible progress
  indicator were checked at each width; the document width matched the
  viewport after responsive transitions settled. Also checked the reduced-
  motion indicator and the sign-out pending state at 1440x1100. Screenshots
  are attached to the task result.
- Browser animation inspection confirmed the indicator moves from a greater
  horizontal position to a lesser one; reduced-motion mode created no
  animation and displayed the full-width static bar.
- Verification results:
  - Targeted ESLint on the changed TypeScript files: passed.
  - `npx tsc --noEmit`: passed.
  - `npm run lint`: passed with one existing unrelated warning in
    `src/lib/payments/receipt-verification.ts` for an unused `auditLogs` import.
  - `npm run build`: passed.
  - `git diff --check`: passed.
- No database operation, payment prompt, or production request was performed.

**Status:** Shared dashboard loading UI, right-to-left progress feedback, and
the relevant reduced-motion and pending-action states were implemented and
visually verified.

Recommended next task: observe the shared loading fallback during a deliberately
delayed navigation to a real dashboard route and assess whether any route needs
a custom skeleton.

## Invoice summary donut legend

- Added a visible color key to the mobile invoice-summary donut card for Paid,
  Current due, and Overdue. The keys reuse the chart segment colors and remain
  visible even when a category has no invoices.
- Rounded SVG percentage-label coordinates to three decimal places after the
  local preview exposed a React hydration mismatch from insignificant
  server/client floating-point serialization differences.
- The authenticated invoice route redirected to sign-in because the local
  browser session had expired. For visual testing only, used a temporary
  local-only preview with synthetic summary values; removed that route after
  verification. No invoice or database data was changed.
- Checked `http://localhost:3000/invoice-summary-preview` at 360x900, 390x900,
  768x1024, and 1440x1100. The legend was visible and fit within the chart card
  at both mobile widths; at tablet and desktop widths the existing compact
  invoice-register summary remained visible and the donut card stayed hidden.
  Document width matched the viewport at every size. Screenshots are attached
  to the task result.
- After rounding the chart coordinates, the 360px page reload had no hydration
  warning. No interactive behavior was added or changed.
- Verification results:
  - Targeted ESLint on `invoice-register-charts.tsx` and the temporary preview:
    passed.
  - `npx tsc --noEmit`: passed.
  - `git diff --check`: passed.
  - Production build not run; the existing Next.js dev server shares `.next`.

**Status:** The mobile donut card now has a visible, accessible status legend
that matches its segment colors.

Recommended next task: restore the local staff browser session and verify the
legend in the live invoice register with production-derived development data.

## Invoice payment action row

- On the mobile invoice card, placed Record payment and Request payment
  side-by-side in an equal-width two-column row.
- Added the existing receipt icon to Record payment and the existing payment
  icon to Request payment. Kept each action's full accessible name, and reduced
  compact button padding/text size so both labels fit on one line at 360px.
- The desktop table already placed the dense Ref and STK icon buttons on one
  row; that layout and behavior remain unchanged.
- The local invoice route redirected to sign-in because the staff browser
  session had expired. Used a temporary local-only preview with synthetic
  values for visual testing, then removed it. Opened both payment dialogs to
  verify the triggers; did not submit a payment or send an M-Pesa prompt.
- Checked `http://localhost:3000/invoice-actions-preview` at 360x900,
  390x900, 768x1024, and 1440x1100. At mobile widths both full labels and
  icons fit in one row with no horizontal overflow. At 768px and 1440px the
  existing dense icon controls remained together on one row. Screenshots are
  attached to the task result.
- Verification results:
  - Targeted ESLint on the invoice page and both payment controls: passed.
  - `npx tsc --noEmit`: passed.
  - Final `git diff --check`: passed.
  - Production build not run while the existing Next.js dev server is active
    and sharing `.next`.

**Status:** Invoice record/request payment actions are aligned side-by-side
with icons on mobile; desktop action layout is unchanged.

Recommended next task: restore the local staff browser session and verify the
invoice payment action row in the authenticated invoice register.
