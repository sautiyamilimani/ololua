import "dotenv/config";
import { assertSecretPayloadEncryptionConfigured } from "@/lib/email/secret-payload";
import { bootstrapSuperadmin } from "@/lib/auth/bootstrap-superadmin";
import { getApplicationOrigin } from "@/lib/auth/csrf";
import {
  assertProductionApplicationOrigin,
  assertProductionDatabaseTarget,
  parseProductionBootstrapArguments,
  ProductionBootstrapConfigurationError,
} from "@/lib/auth/superadmin-production-bootstrap-config";
import { db } from "@/lib/db";
import { seedAuthenticationReferenceData } from "@/lib/db/auth-seed";

class ProductionBootstrapError extends Error {}

async function main(): Promise<void> {
  const input = parseProductionBootstrapArguments(process.argv.slice(2));
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new ProductionBootstrapConfigurationError("DATABASE_URL is required.");
  }

  assertProductionDatabaseTarget(databaseUrl, input.expectedDatabaseHost);

  let origin: string;
  try {
    origin = getApplicationOrigin();
  } catch (error) {
    if (error instanceof Error) {
      throw new ProductionBootstrapConfigurationError(error.message);
    }
    throw error;
  }
  assertProductionApplicationOrigin(origin);

  try {
    assertSecretPayloadEncryptionConfigured();
  } catch (error) {
    if (error instanceof Error) {
      throw new ProductionBootstrapConfigurationError(error.message);
    }
    throw error;
  }

  await db.transaction(seedAuthenticationReferenceData);
  const result = await bootstrapSuperadmin({
    email: input.email,
    fullName: input.name,
  });

  if (result.kind === "already-exists") {
    throw new ProductionBootstrapError(
      "A superadmin account is already assigned. No additional account was created.",
    );
  }
  if (result.kind === "email-in-use") {
    throw new ProductionBootstrapError(
      "That email address already belongs to an account. No account was created.",
    );
  }
  if (result.kind === "role-not-found") {
    throw new ProductionBootstrapError(
      "The superadmin role is missing after reference-data seeding.",
    );
  }

  console.log(
    `Production superadmin setup invitation ${result.kind}; invitationId=${result.invitationId}; expiresAt=${result.expiresAt.toISOString()}.`,
  );
  console.log(
    "The invitation email is queued, not sent. No email outbox worker was run.",
  );
}

main().catch((error: unknown) => {
  if (
    error instanceof ProductionBootstrapConfigurationError ||
    error instanceof ProductionBootstrapError
  ) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  const errorType = error instanceof Error ? error.name : "UnknownError";
  const errorCode =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
      ? ` (${error.code})`
      : "";
  console.error(`Production superadmin bootstrap failed: ${errorType}${errorCode}.`);
  process.exitCode = 1;
});
