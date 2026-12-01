import { configure } from '@codegenie/serverless-express';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { loadDatabaseUrlFromSecret } from './shared/config/databaseSecret.js';

// AWS Lambda entry point, behind an API Gateway HTTP API (payload format 2.0).
// server.ts is the entry point for Docker/ECS. Both run the same createApp(); only what is
// different about Lambda lives here. Infrastructure: infra/template.yaml. Docs:
// docs/architecture.md#running-on-aws.
//
// The top level runs once per Lambda instance, in the init phase (cold start):
//  1. In AWS, DATABASE_URL is not set. It is built from the Secrets Manager secret plus the
//     RDS Proxy endpoint, so the password never appears in the function's configuration.
//  2. Only then is the app imported: config/env.ts validates process.env when first imported.
// Warm invocations reuse the app and its database pool.
process.env.DATABASE_URL ??= await loadDatabaseUrlFromSecret();

const { createApp } = await import('./app.js');

export const handler = configure<APIGatewayProxyEventV2, APIGatewayProxyResultV2>({ app: createApp() });
