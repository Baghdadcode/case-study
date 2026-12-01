// Builds DATABASE_URL on AWS Lambda from the RDS-managed Secrets Manager secret.
// Only src/lambda.ts uses this; Docker and local development set DATABASE_URL directly.

/** The JSON that RDS stores in a managed database secret (fields we use). */
export interface RdsSecret {
  username: string;
  password: string;
  host?: string;
  port?: number;
  dbname?: string;
}

export interface DatabaseLocation {
  /** RDS Proxy endpoint. Overrides the secret's host, which is the database instance itself. */
  host?: string | undefined;
  dbname?: string | undefined;
}

export function toDatabaseUrl(secret: RdsSecret, location: DatabaseLocation = {}): string {
  const host = location.host ?? secret.host;
  const dbname = location.dbname ?? secret.dbname;
  if (!host || !dbname) throw new Error('Database secret: host and dbname are required (or DB_HOST / DB_NAME).');

  const url = new URL(`postgres://${host}:${secret.port ?? 5432}/${dbname}`);
  // The URL setters percent-encode, so passwords with @, : or / stay intact.
  url.username = secret.username;
  url.password = secret.password;
  // TLS with certificate and hostname checks. The Lambda Node.js runtime has the RDS CA bundle
  // at /var/runtime/ca-cert.pem; the template points NODE_EXTRA_CA_CERTS at it.
  url.searchParams.set('sslmode', 'verify-full');
  return url.toString();
}

/** Reads DB_SECRET_ARN from Secrets Manager. Runs once per Lambda instance (cold start). */
export async function loadDatabaseUrlFromSecret(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const secretId = env.DB_SECRET_ARN;
  if (!secretId) throw new Error('Set DATABASE_URL, or DB_SECRET_ARN to read it from Secrets Manager.');

  // Imported here, not at the top: only AWS needs it. The Lambda runtime ships AWS SDK v3,
  // so the bundle leaves it out (scripts/build-lambda.ts).
  const { SecretsManagerClient, GetSecretValueCommand } = await import('@aws-sdk/client-secrets-manager');
  const result = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: secretId }));
  if (!result.SecretString) throw new Error('Database secret has no SecretString.');

  return toDatabaseUrl(JSON.parse(result.SecretString) as RdsSecret, { host: env.DB_HOST, dbname: env.DB_NAME });
}
