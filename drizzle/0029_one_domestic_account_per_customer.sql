DO $$
BEGIN
  IF EXISTS (
    SELECT accounts.customer_id
    FROM customer_meter_accounts AS accounts
    INNER JOIN service_variants AS variants
      ON variants.id = accounts.service_variant_id
    WHERE accounts.status <> 'CLOSED'
      AND upper(variants.variant_code) LIKE '%DOMESTIC%'
    GROUP BY accounts.customer_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Resolve existing duplicate non-closed Domestic Water accounts before applying the one-current-account-per-customer rule.';
  END IF;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION prevent_duplicate_domestic_customer_meter_account()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = 'CLOSED' THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM service_variants
    WHERE id = NEW.service_variant_id
      AND upper(variant_code) LIKE '%DOMESTIC%'
  ) THEN
    RETURN NEW;
  END IF;

  PERFORM 1
  FROM customers
  WHERE id = NEW.customer_id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1
    FROM customer_meter_accounts AS existing_accounts
    INNER JOIN service_variants AS existing_variants
      ON existing_variants.id = existing_accounts.service_variant_id
    WHERE existing_accounts.customer_id = NEW.customer_id
      AND existing_accounts.status <> 'CLOSED'
      AND upper(existing_variants.variant_code) LIKE '%DOMESTIC%'
      AND existing_accounts.id IS DISTINCT FROM NEW.id
  ) THEN
    RAISE EXCEPTION 'A customer may have only one Domestic Water account.'
      USING ERRCODE = '23505',
        CONSTRAINT = 'customer_meter_accounts_one_domestic_account_per_customer';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER customer_meter_accounts_prevent_duplicate_domestic
BEFORE INSERT OR UPDATE OF customer_id, service_variant_id, status
ON customer_meter_accounts
FOR EACH ROW
EXECUTE FUNCTION prevent_duplicate_domestic_customer_meter_account();--> statement-breakpoint
COMMENT ON FUNCTION prevent_duplicate_domestic_customer_meter_account() IS
'Serializes domestic-account changes on the customer row and prevents a customer from having more than one non-closed account whose service variant code contains DOMESTIC. Closed accounts remain as historical records. Keep this rule aligned with the application service-variant category.';