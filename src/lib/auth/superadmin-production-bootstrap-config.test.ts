import assert from "node:assert/strict";
import test from "node:test";
import {
  assertProductionApplicationOrigin,
  assertProductionDatabaseTarget,
  parseProductionBootstrapArguments,
  ProductionBootstrapConfigurationError,
} from "./superadmin-production-bootstrap-config";

test("production bootstrap requires explicit confirmation and a database host", () => {
  assert.throws(
    () =>
      parseProductionBootstrapArguments([
        "--expected-db-host",
        "db.example.com",
        "--name",
        "Admin",
        "--email",
        "admin@example.com",
      ]),
    ProductionBootstrapConfigurationError,
  );

  assert.deepEqual(
    parseProductionBootstrapArguments([
      "--confirm-production",
      "--expected-db-host",
      "ep-example.neon.tech",
      "--name",
      "Initial Admin",
      "--email",
      "admin@example.com",
    ]),
    {
      expectedDatabaseHost: "ep-example.neon.tech",
      name: "Initial Admin",
      email: "admin@example.com",
    },
  );
});

test("production bootstrap accepts only the explicitly confirmed remote database host", () => {
  assert.doesNotThrow(() =>
    assertProductionDatabaseTarget(
      "postgresql://ep-example.neon.tech/db?sslmode=require",
      "ep-example.neon.tech",
    ),
  );
  assert.throws(
    () =>
      assertProductionDatabaseTarget(
        "postgresql://other.neon.tech/db",
        "ep-example.neon.tech",
      ),
    ProductionBootstrapConfigurationError,
  );
  assert.throws(
    () =>
      assertProductionDatabaseTarget(
        "postgresql://localhost/db",
        "localhost",
      ),
    ProductionBootstrapConfigurationError,
  );
});

test("production bootstrap requires a non-loopback HTTPS application origin", () => {
  assert.doesNotThrow(() =>
    assertProductionApplicationOrigin("https://ololua.example.com"),
  );
  assert.throws(
    () => assertProductionApplicationOrigin("http://ololua.example.com"),
    ProductionBootstrapConfigurationError,
  );
  assert.throws(
    () => assertProductionApplicationOrigin("https://localhost:3000"),
    ProductionBootstrapConfigurationError,
  );
});
