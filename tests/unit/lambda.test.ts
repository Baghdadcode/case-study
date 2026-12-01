import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2, Context } from 'aws-lambda';
import { describe, expect, it, vi } from 'vitest';
import { loadDatabaseUrlFromSecret, toDatabaseUrl } from '../../src/shared/config/databaseSecret.js';
import { pool } from '../../src/shared/db/db.js';
import { handler } from '../../src/lambda.js';

// The Lambda entry point: API Gateway HTTP API events go through the adapter into the same
// Express app. DATABASE_URL is set for unit tests, so lambda.ts skips Secrets Manager.

const send = vi.fn();
vi.mock('@aws-sdk/client-secrets-manager', () => ({
  SecretsManagerClient: class {
    send = send;
  },
  GetSecretValueCommand: class {
    constructor(readonly input: unknown) {}
  },
}));

function event(method: string, path: string, headers: Record<string, string> = {}): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: '',
    headers: { host: 'abc.execute-api.eu-north-1.amazonaws.com', ...headers },
    requestContext: {
      accountId: '123456789012',
      apiId: 'abc',
      domainName: 'abc.execute-api.eu-north-1.amazonaws.com',
      domainPrefix: 'abc',
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '203.0.113.7', userAgent: 'vitest' },
      requestId: 'apigw-request-1',
      routeKey: '$default',
      stage: '$default',
      time: '01/Dec/2026:12:00:00 +0000',
      timeEpoch: 0,
    },
    isBase64Encoded: false,
  };
}

async function invoke(ev: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const context = { awsRequestId: 'lambda-request-1' } as Context;
  return (await handler(ev, context, () => undefined)) as APIGatewayProxyStructuredResultV2;
}

describe('Lambda handler', () => {
  it('serves /health through the adapter', async () => {
    vi.spyOn(pool, 'query').mockResolvedValue({ rows: [] } as never);
    const res = await invoke(event('GET', '/health'));
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body!)).toEqual({ status: 'ok' });
  });

  it('runs the same middleware: 401 problem+json with a traceId, no-store, request ID echoed', async () => {
    const res = await invoke(event('GET', '/api/v1/cards', { 'x-request-id': 'trace-123' }));
    expect(res.statusCode).toBe(401);
    expect(res.headers?.['content-type']).toContain('application/problem+json');
    expect(res.headers?.['cache-control']).toBe('no-store');
    expect(res.headers?.['x-request-id']).toBe('trace-123');
    expect(JSON.parse(res.body!)).toMatchObject({ status: 401, traceId: 'trace-123' });
  });
});

describe('toDatabaseUrl', () => {
  const secret = {
    username: 'card_api',
    password: 'p@ss:w/rd#1',
    host: 'db-instance.rds',
    port: 5432,
    dbname: 'cards',
  };

  it('uses the RDS Proxy endpoint instead of the instance host, and requires verified TLS', () => {
    const url = new URL(toDatabaseUrl(secret, { host: 'proxy.rds' }));
    expect(url.hostname).toBe('proxy.rds');
    expect(url.pathname).toBe('/cards');
    expect(url.searchParams.get('sslmode')).toBe('verify-full');
  });

  it('percent-encodes the password so special characters survive', () => {
    const url = new URL(toDatabaseUrl(secret));
    expect(decodeURIComponent(url.password)).toBe('p@ss:w/rd#1');
    expect(url.hostname).toBe('db-instance.rds');
  });

  it('fails clearly without a host or database name', () => {
    expect(() => toDatabaseUrl({ username: 'u', password: 'p' })).toThrow(/host and dbname/);
  });
});

describe('loadDatabaseUrlFromSecret', () => {
  it('reads DB_SECRET_ARN and applies DB_HOST / DB_NAME', async () => {
    send.mockResolvedValue({ SecretString: JSON.stringify({ username: 'u', password: 'p', host: 'instance' }) });
    const url = await loadDatabaseUrlFromSecret({ DB_SECRET_ARN: 'arn:secret', DB_HOST: 'proxy', DB_NAME: 'cards' });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ input: { SecretId: 'arn:secret' } }));
    expect(new URL(url).host).toBe('proxy:5432');
  });

  it('needs DB_SECRET_ARN when DATABASE_URL is not set', async () => {
    await expect(loadDatabaseUrlFromSecret({})).rejects.toThrow(/DB_SECRET_ARN/);
  });
});
