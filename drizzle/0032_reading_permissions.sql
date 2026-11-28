INSERT INTO permissions (permission_key, display_name, module)
VALUES
  ('readings.submit', 'Submit Meter Readings', 'meter_readings'),
  ('readings.correct', 'Correct Meter Readings', 'meter_readings')
ON CONFLICT (permission_key) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE
  (
    p.permission_key = 'readings.submit'
    AND r.role_key IN ('admin', 'superadmin', 'billing_officer', 'meter_reader')
  )
  OR (
    p.permission_key = 'readings.correct'
    AND r.role_key IN ('admin', 'superadmin')
  )
ON CONFLICT (role_id, permission_id) DO NOTHING;