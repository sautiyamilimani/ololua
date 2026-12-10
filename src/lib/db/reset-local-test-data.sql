-- Local development data reset. This intentionally does not touch Drizzle's
-- migration history, settings, roles, permissions, role grants, or superadmin.
-- It preserves seed.ts rows, including DEV-0001 / DEV-ACC-001 / DEV-METER-001.
-- The guard requires the database name "ololua" and a TCP loopback connection.
-- The verified seed tariff timestamp is midnight Africa/Nairobi time (+03).
--
-- Review the summary at the end. To apply the deletion, replace the final
-- ROLLBACK with COMMIT only after reviewing the dry-run results.

DO $guard$
DECLARE
  server_address inet := inet_server_addr();
  seed_assignment_count bigint;
BEGIN
  IF current_database() <> 'ololua' THEN
    RAISE EXCEPTION 'Reset refused: expected database "ololua".';
  END IF;

  IF server_address IS NULL OR NOT (
    server_address <<= inet '127.0.0.0/8'
    OR server_address <<= inet '::1/128'
  ) THEN
    RAISE EXCEPTION 'Reset refused: connect to the database over TCP loopback.';
  END IF;

  IF (
    SELECT count(*)
    FROM public.superadmin_assignments
  ) <> 1 OR NOT EXISTS (
    SELECT 1
    FROM public.superadmin_assignments sa
    JOIN public.roles r ON r.id = sa.role_id
    JOIN public.user_roles ur
      ON ur.user_id = sa.user_id
     AND ur.role_id = sa.role_id
    WHERE r.role_key = 'superadmin'
  ) THEN
    RAISE EXCEPTION 'Reset refused: the existing superadmin assignment is missing or inconsistent.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.zones WHERE zone_name = 'Ololua Central'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.service_types WHERE service_code = 'WATER'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.units_of_measure WHERE unit_code = 'M3'
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.service_variants sv
    JOIN public.service_types st ON st.id = sv.service_type_id
    JOIN public.units_of_measure u ON u.id = sv.unit_id
    WHERE sv.variant_code = 'DOMESTIC_WATER'
      AND st.service_code = 'WATER'
      AND u.unit_code = 'M3'
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.service_tariffs t
    JOIN public.service_variants sv ON sv.id = t.service_variant_id
    WHERE sv.variant_code = 'DOMESTIC_WATER'
      AND t.rate = 50.00
      AND t.effective_from = TIMESTAMPTZ '2026-01-01 00:00:00+03'
      AND t.effective_to IS NULL
      AND t.status = 'ACTIVE'
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.customers c
    JOIN public.customer_meter_accounts a ON a.customer_id = c.id
    JOIN public.service_variants sv ON sv.id = a.service_variant_id
    JOIN public.zones z ON z.id = a.zone_id
    WHERE c.customer_number = 'DEV-0001'
      AND a.account_number = 'DEV-ACC-001'
      AND sv.variant_code = 'DOMESTIC_WATER'
      AND z.zone_name = 'Ololua Central'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.meters WHERE serial_number = 'DEV-METER-001'
  ) THEN
    RAISE EXCEPTION 'Reset refused: one or more expected development seed rows are missing or inconsistent.';
  END IF;

  SELECT count(*) INTO seed_assignment_count
  FROM public.meter_assignments ma
  JOIN public.meters m ON m.id = ma.meter_id
  JOIN public.customer_meter_accounts a
    ON a.id = ma.customer_meter_account_id
  WHERE m.serial_number = 'DEV-METER-001'
    AND a.account_number = 'DEV-ACC-001'
    AND ma.removed_at IS NULL;

  IF seed_assignment_count <> 1 THEN
    RAISE EXCEPTION 'Reset refused: expected exactly one active assignment for the development meter.';
  END IF;
END;
$guard$;

BEGIN;

DELETE FROM public.payment_allocation_reversals;
DELETE FROM public.customer_account_credit_entries;
DELETE FROM public.customer_account_credit_transfers;
DELETE FROM public.customer_meter_payment_status_checks;
DELETE FROM public.payment_reversals;
DELETE FROM public.customer_meter_payment_allocations;
DELETE FROM public.customer_meter_payments;
DELETE FROM public.customer_meter_billings;
DELETE FROM public.customer_notifications;
DELETE FROM public.meter_readings;

DELETE FROM public.customer_email_verification_tokens;
DELETE FROM public.customer_user_access;
DELETE FROM public.staff_customer_access;
DELETE FROM public.invitations;
DELETE FROM public.email_verification_tokens;
DELETE FROM public.password_reset_tokens;
DELETE FROM public.sessions;
DELETE FROM public.email_outbox;
DELETE FROM public.audit_logs;
DELETE FROM public.account_security_events;
DELETE FROM public.rate_limits;

DELETE FROM public.meter_assignments ma
WHERE NOT EXISTS (
  SELECT 1
  FROM public.meters m
  JOIN public.customer_meter_accounts a
    ON a.account_number = 'DEV-ACC-001'
   AND a.id = ma.customer_meter_account_id
  JOIN public.customers c
    ON c.customer_number = 'DEV-0001'
   AND c.id = a.customer_id
  WHERE m.serial_number = 'DEV-METER-001'
    AND m.id = ma.meter_id
    AND ma.removed_at IS NULL
);

DELETE FROM public.customer_meter_accounts
WHERE account_number <> 'DEV-ACC-001';

DELETE FROM public.meters
WHERE serial_number <> 'DEV-METER-001';

DELETE FROM public.customers
WHERE customer_number <> 'DEV-0001';

DELETE FROM public.service_tariffs t
WHERE NOT (
  t.service_variant_id = (
    SELECT sv.id
    FROM public.service_variants sv
    WHERE sv.variant_code = 'DOMESTIC_WATER'
  )
  AND t.rate = 50.00
  AND t.effective_from = TIMESTAMPTZ '2026-01-01 00:00:00+03'
  AND t.effective_to IS NULL
  AND t.status = 'ACTIVE'
);

DELETE FROM public.service_variants
WHERE variant_code <> 'DOMESTIC_WATER';

DELETE FROM public.service_types
WHERE service_code <> 'WATER';

DELETE FROM public.units_of_measure
WHERE unit_code <> 'M3';

DELETE FROM public.zones
WHERE zone_name <> 'Ololua Central';

DELETE FROM public.users u
WHERE NOT EXISTS (
  SELECT 1
  FROM public.superadmin_assignments sa
  WHERE sa.user_id = u.id
);

SELECT
  (SELECT count(*) FROM public.users u
   WHERE NOT EXISTS (
     SELECT 1 FROM public.superadmin_assignments sa WHERE sa.user_id = u.id
   )) AS non_superadmin_users,
  (SELECT count(*) FROM public.invitations) AS invitations,
  (SELECT count(*) FROM public.sessions) AS sessions,
  (SELECT count(*) FROM public.password_reset_tokens) AS password_reset_tokens,
  (SELECT count(*) FROM public.email_verification_tokens) AS email_verification_tokens,
  (SELECT count(*) FROM public.rate_limits) AS rate_limits,
  (SELECT count(*) FROM public.audit_logs) AS audit_logs,
  (SELECT count(*) FROM public.account_security_events) AS account_security_events,
  (SELECT count(*) FROM public.email_outbox) AS outbox_messages,
  (SELECT count(*) FROM public.customers
   WHERE customer_number <> 'DEV-0001') AS non_seed_customers,
  (SELECT count(*) FROM public.customer_email_verification_tokens)
    AS customer_email_verification_tokens,
  (SELECT count(*) FROM public.customer_user_access) AS customer_user_access,
  (SELECT count(*) FROM public.staff_customer_access) AS staff_customer_access,
  (SELECT count(*) FROM public.zones
   WHERE zone_name <> 'Ololua Central') AS non_seed_zones,
  (SELECT count(*) FROM public.service_types
   WHERE service_code <> 'WATER') AS non_seed_service_types,
  (SELECT count(*) FROM public.units_of_measure
   WHERE unit_code <> 'M3') AS non_seed_units,
  (SELECT count(*) FROM public.service_variants
   WHERE variant_code <> 'DOMESTIC_WATER') AS non_seed_variants,
  (SELECT count(*) FROM public.service_tariffs t
   WHERE NOT (
     t.service_variant_id = (
       SELECT sv.id FROM public.service_variants sv
       WHERE sv.variant_code = 'DOMESTIC_WATER'
     )
     AND t.rate = 50.00
     AND t.effective_from = TIMESTAMPTZ '2026-01-01 00:00:00+03'
     AND t.effective_to IS NULL
     AND t.status = 'ACTIVE'
   )) AS non_seed_tariffs,
  (SELECT count(*) FROM public.meters
   WHERE serial_number <> 'DEV-METER-001') AS non_seed_meters,
  (SELECT count(*) FROM public.customer_meter_accounts
   WHERE account_number <> 'DEV-ACC-001') AS non_seed_accounts,
  (SELECT count(*) FROM public.meter_assignments ma
   WHERE NOT EXISTS (
     SELECT 1
     FROM public.meters m
     JOIN public.customer_meter_accounts a
       ON a.account_number = 'DEV-ACC-001'
      AND a.id = ma.customer_meter_account_id
     JOIN public.customers c
       ON c.customer_number = 'DEV-0001'
      AND c.id = a.customer_id
     WHERE m.serial_number = 'DEV-METER-001'
       AND m.id = ma.meter_id
       AND ma.removed_at IS NULL
   )) AS non_seed_assignments,
  (SELECT count(*) FROM public.meter_readings) AS meter_readings,
  (SELECT count(*) FROM public.customer_meter_billings) AS billings,
  (SELECT count(*) FROM public.customer_meter_payments) AS payments,
  (SELECT count(*) FROM public.customer_meter_payment_status_checks)
    AS payment_status_checks,
  (SELECT count(*) FROM public.customer_meter_payment_allocations)
    AS payment_allocations,
  (SELECT count(*) FROM public.customer_account_credit_entries) AS credit_entries,
  (SELECT count(*) FROM public.customer_notifications) AS customer_notifications,
  (SELECT count(*) FROM public.customer_account_credit_transfers) AS credit_transfers,
  (SELECT count(*) FROM public.payment_reversals) AS payment_reversals,
  (SELECT count(*) FROM public.payment_allocation_reversals) AS allocation_reversals,
  (SELECT count(*) FROM public.superadmin_assignments) AS superadmin_assignments,
  (SELECT count(*) FROM public.settings) AS preserved_settings,
  (SELECT count(*) FROM public.roles) AS preserved_roles,
  (SELECT count(*) FROM public.permissions) AS preserved_permissions,
  (SELECT count(*) FROM public.role_permissions) AS preserved_role_permissions;

ROLLBACK;
