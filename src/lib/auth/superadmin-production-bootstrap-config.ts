export class ProductionBootstrapConfigurationError extends Error {}

export type ProductionBootstrapArguments = {
  name: string;
  email: string;
  expectedDatabaseHost: string;
};

const USAGE =
  "Usage: npm run auth:bootstrap-superadmin:production -- --confirm-production --expected-db-host <host> --name \"Full Name\" --email user@example.com";

export function parseProductionBootstrapArguments(
  args: string[],
): ProductionBootstrapArguments {
  const options = new Map<string, string>();
  let confirmedProduction = false;

  for (let index = 0; index < args.length; index += 1) {
    const option = args[index];

    if (option === "--confirm-production") {
      if (confirmedProduction) {
        throw new ProductionBootstrapConfigurationError(USAGE);
      }
      confirmedProduction = true;
      continue;
    }

    const value = args[index + 1];
    if (
      !["--expected-db-host", "--name", "--email"].includes(option) ||
      !value ||
      value.startsWith("--") ||
      options.has(option)
    ) {
      throw new ProductionBootstrapConfigurationError(USAGE);
    }

    options.set(option, value);
    index += 1;
  }

  const expectedDatabaseHost = options.get("--expected-db-host");
  const name = options.get("--name");
  const email = options.get("--email");

  if (!confirmedProduction || !expectedDatabaseHost || !name || !email) {
    throw new ProductionBootstrapConfigurationError(USAGE);
  }

  return { expectedDatabaseHost, name, email };
}

export function assertProductionDatabaseTarget(
  databaseUrl: string,
  expectedDatabaseHost: string,
): void {
  let database: URL;
  let expectedHost: URL;

  try {
    database = new URL(databaseUrl);
    expectedHost = new URL(`https://${expectedDatabaseHost}`);
  } catch {
    throw new ProductionBootstrapConfigurationError(
      "DATABASE_URL and --expected-db-host must contain valid PostgreSQL and host values.",
    );
  }

  if (database.protocol !== "postgres:" && database.protocol !== "postgresql:") {
    throw new ProductionBootstrapConfigurationError(
      "DATABASE_URL must use the PostgreSQL protocol.",
    );
  }

  const actualHostname = database.hostname.toLowerCase();
  const targetHostname = expectedHost.hostname.toLowerCase();
  const isLoopback = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(
    actualHostname,
  );
  const expectedHostIsHostnameOnly =
    expectedHost.username === "" &&
    expectedHost.password === "" &&
    expectedHost.pathname === "/" &&
    expectedHost.search === "" &&
    expectedHost.hash === "" &&
    expectedHost.host === expectedHost.hostname;

  if (!expectedHostIsHostnameOnly || targetHostname.length === 0) {
    throw new ProductionBootstrapConfigurationError(
      "--expected-db-host must be a hostname only, without credentials, port, or path.",
    );
  }

  if (isLoopback || actualHostname !== targetHostname) {
    throw new ProductionBootstrapConfigurationError(
      "Production bootstrap refused: DATABASE_URL host does not exactly match --expected-db-host, or is loopback.",
    );
  }
}

export function assertProductionApplicationOrigin(origin: string): void {
  const parsedOrigin = new URL(origin);
  const hostname = parsedOrigin.hostname.toLowerCase();
  const isLoopback = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(
    hostname,
  );

  if (parsedOrigin.protocol !== "https:" || isLoopback) {
    throw new ProductionBootstrapConfigurationError(
      "APP_ORIGIN must be a non-loopback HTTPS origin for production bootstrap.",
    );
  }
}
