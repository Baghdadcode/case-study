import { build } from 'esbuild';

// Bundles src/lambda.ts and its dependencies into one ESM file for AWS Lambda:
// dist-lambda/lambda.mjs (handler "lambda.handler" in infra/template.yaml).
await build({
  entryPoints: ['src/lambda.ts'],
  outfile: 'dist-lambda/lambda.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true, // stack traces point at the TypeScript (NODE_OPTIONS=--enable-source-maps)
  external: [
    '@aws-sdk/*', // provided by the Lambda Node.js runtime
    'pg-native', // optional native driver that pg only loads if asked to
  ],
  // Express and pg are CommonJS and call require() for Node built-ins. In an ESM bundle
  // that needs a real require function.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'info',
});
