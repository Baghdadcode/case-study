import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import type { Response } from 'supertest';
import { parse } from 'yaml';

// Contract checking against docs/openapi.yaml. For a real HTTP response it checks that:
//  - the operation exists in the spec and documents this status code,
//  - the response's content type is documented for that status,
//  - the body validates against the documented schema (additionalProperties: false
//    everywhere, so an extra field in the response is a failure),
//  - every header the spec documents for that response is present.
// It also records which (operation, status) pairs were checked, so the contract test can
// assert that every documented response was exercised at least once.

type Method = 'get' | 'post';

interface ResponseObject {
  $ref?: string;
  headers?: Record<string, unknown>;
  content?: Record<string, { schema: unknown }>;
}
interface Spec {
  paths: Record<string, Partial<Record<Method, { operationId: string; responses: Record<string, ResponseObject> }>>>;
  components: { responses: Record<string, ResponseObject> };
}

const spec = parse(readFileSync('docs/openapi.yaml', 'utf8')) as Spec;

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats.default(ajv); // CommonJS package: the plugin is on .default under ESM types
ajv.addSchema(spec, 'spec');

const pointerSegment = (s: string): string => encodeURIComponent(s.replace(/~/g, '~0').replace(/\//g, '~1'));
const toPointer = (...segments: string[]): string => `/${segments.map(pointerSegment).join('/')}`;

const covered = new Set<string>();
const key = (method: Method, path: string, status: string): string => `${method.toUpperCase()} ${path} ${status}`;

export function documentedResponses(): string[] {
  const all: string[] = [];
  for (const [path, ops] of Object.entries(spec.paths)) {
    for (const method of ['get', 'post'] as const) {
      const op = ops[method];
      if (op) for (const status of Object.keys(op.responses)) all.push(key(method, path, status));
    }
  }
  return all;
}

export function coveredResponses(): string[] {
  return [...covered];
}

// Throws (fails the test) with a readable message if the response breaks the contract.
export function assertMatchesSpec(method: Method, path: string, res: Response): void {
  const status = String(res.status);
  const op = spec.paths[path]?.[method];
  if (!op) throw new Error(`${method.toUpperCase()} ${path} is not in openapi.yaml`);

  let response = op.responses[status];
  let pointer = toPointer('paths', path, method, 'responses', status);
  if (!response) {
    throw new Error(`${op.operationId} returned ${status}, which openapi.yaml doesn't document: ${res.text}`);
  }
  if (response.$ref) {
    const name = response.$ref.replace('#/components/responses/', '');
    response = spec.components.responses[name];
    pointer = toPointer('components', 'responses', name);
    if (!response) throw new Error(`Unresolved ${String(op.responses[status]?.$ref)}`);
  }

  const contentType =
    String(res.headers['content-type'] ?? '')
      .split(';')[0]
      ?.trim() ?? '';
  if (!response.content?.[contentType]) {
    throw new Error(`${op.operationId} ${status}: content type "${contentType}" is not documented`);
  }

  const validate = ajv.getSchema(`spec#${pointer}${toPointer('content', contentType, 'schema')}`);
  if (!validate) throw new Error(`No schema at ${pointer}`);
  if (!validate(res.body)) {
    throw new Error(
      `${op.operationId} ${status} body doesn't match openapi.yaml:\n` +
        `${ajv.errorsText(validate.errors, { separator: '\n' })}\nbody: ${JSON.stringify(res.body)}`,
    );
  }

  for (const header of Object.keys(response.headers ?? {})) {
    if (res.headers[header.toLowerCase()] === undefined) {
      throw new Error(`${op.operationId} ${status}: documented header ${header} is missing`);
    }
  }

  covered.add(key(method, path, status));
}
