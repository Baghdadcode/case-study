import { z } from 'zod';

// All configuration comes from environment variables, validated once at startup.
// If anything is missing or malformed the process refuses to start (fail fast),
// instead of failing later on the first request.
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // Number of reverse proxies in front of the API (e.g. 1 behind an ALB / API Gateway).
  // 0 = trust none, so the client IP used for rate limiting can't be spoofed via X-Forwarded-For.
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  // Requests per minute per client IP on /api/v1.
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(100),
  // Max database connections per process. 10 for a long-running server; 1 on Lambda, where an
  // instance handles one request at a time and RDS Proxy shares connections between instances.
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    // Print only which variables are wrong, never their values (DATABASE_URL holds a password).
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n  ${problems.join('\n  ')}`);
  }
  return result.data;
}

// The validated configuration, loaded once when this module is first imported. On a bad
// value the process prints which variables are wrong (never their values) and exits.
export const env: Env = loadEnvOrExit();

function loadEnvOrExit(): Env {
  try {
    return loadEnv();
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }
}
