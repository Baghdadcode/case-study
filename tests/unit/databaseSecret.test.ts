import { describe, expect, it, vi } from 'vitest';
import { loadDatabaseUrlFromSecret, toDatabaseUrl } from '../../src/shared/config/databaseSecret.js';

// How src/preload.ts builds DATABASE_URL on AWS. The SDK is replaced, so no AWS account is needed.

const send = vi.fn();
vi.mock('@aws-sdk/client-secrets-manager', () => ({
  SecretsManagerClient: class {
    send = send;
  },
  GetSecretValueCommand: class {
    constructor(readonly input: unknown) {}
  },
}));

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
