// Sanity check for the hand-written docs/openapi.yaml:
//   1. The YAML parses (duplicate keys are an error).
//   2. Every local $ref points at something that exists.
//   3. Every schema compiles as JSON Schema 2020-12 (the dialect of OpenAPI 3.1).
//   4. Every `example` is valid against the schema it belongs to.
//   5. Every /api/v1 operation documents 401 and 500 and has a unique operationId.
// Run: npm run check:openapi
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { parse } from 'yaml';

// Optional path argument (used to test the checker itself); defaults to the real spec.
const SPEC_PATH = process.argv[2] ?? new URL('../docs/openapi.yaml', import.meta.url);
const spec: unknown = parse(readFileSync(SPEC_PATH, 'utf8'), { uniqueKeys: true });

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const escape = (segment: string) => segment.replace(/~/g, '~0').replace(/\//g, '~1');
const toFragment = (pointer: string) => pointer.split('/').map(encodeURIComponent).join('/');

const errors: string[] = [];

function resolvePointer(root: unknown, pointer: string): unknown {
  let node = root;
  for (const raw of pointer.split('/').slice(1)) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!isObject(node) || !(key in node)) return undefined;
    node = node[key];
  }
  return node;
}

// Walk the whole document once, collecting $refs and (schema, example) pairs.
const refs: Array<{ at: string; ref: string }> = [];
const examples: Array<{ at: string; schemaPointer: string; value: unknown }> = [];
const looksLikeSchema = (n: Json) => 'type' in n || '$ref' in n || 'oneOf' in n || 'enum' in n;

function walk(node: unknown, pointer: string): void {
  if (Array.isArray(node)) {
    node.forEach((child, i) => walk(child, `${pointer}/${i}`));
    return;
  }
  if (!isObject(node)) return;
  if (typeof node.$ref === 'string') refs.push({ at: pointer, ref: node.$ref });
  if ('example' in node) {
    if (isObject(node.schema)) examples.push({ at: pointer, schemaPointer: `${pointer}/schema`, value: node.example });
    else if (looksLikeSchema(node)) examples.push({ at: pointer, schemaPointer: pointer, value: node.example });
  }
  for (const [key, child] of Object.entries(node)) {
    if (key !== 'example') walk(child, `${pointer}/${escape(key)}`);
  }
}
walk(spec, '');

// 2. $refs
for (const { at, ref } of refs) {
  if (!ref.startsWith('#/')) errors.push(`${at}: only local $refs are allowed, got ${ref}`);
  else if (resolvePointer(spec, ref.slice(1)) === undefined) errors.push(`${at}: $ref ${ref} does not resolve`);
}

// 3 + 4. Compile schemas and validate examples. The whole spec is registered as one
// schema document so "#/components/schemas/..." refs resolve. strict: false lets Ajv
// skip OpenAPI-only keywords such as `example` and `description` on non-schema nodes.
const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats.default(ajv);
ajv.addSchema(spec as Json, 'spec');

for (const { at, schemaPointer, value } of examples) {
  try {
    const validate = ajv.getSchema(`spec#${toFragment(schemaPointer)}`);
    if (!validate) {
      errors.push(`${at}: could not compile schema`);
      continue;
    }
    if (!validate(value)) {
      for (const e of validate.errors ?? [])
        errors.push(`${at}: example invalid at ${e.instancePath || '/'}: ${e.message}`);
    }
  } catch (err) {
    errors.push(`${at}: ${(err as Error).message}`);
  }
}

// 5. Operation conventions
const operationIds = new Set<string>();
const paths = isObject(spec) && isObject(spec.paths) ? spec.paths : {};
for (const [path, item] of Object.entries(paths)) {
  if (!isObject(item)) continue;
  for (const [method, op] of Object.entries(item)) {
    if (!isObject(op)) continue;
    const where = `${method.toUpperCase()} ${path}`;
    const id = op.operationId;
    if (typeof id !== 'string') errors.push(`${where}: missing operationId`);
    else if (operationIds.has(id)) errors.push(`${where}: duplicate operationId ${id}`);
    else operationIds.add(id);
    if (path.startsWith('/api/v1/')) {
      const responses = isObject(op.responses) ? op.responses : {};
      for (const status of ['401', '500']) {
        if (!(status in responses)) errors.push(`${where}: does not document ${status}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`docs/openapi.yaml has ${errors.length} problem(s):\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(
  `docs/openapi.yaml OK: ${refs.length} $refs, ${examples.length} examples, ${operationIds.size} operations checked.`,
);
