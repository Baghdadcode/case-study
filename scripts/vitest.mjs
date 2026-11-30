// Starts Vitest with a normalised working directory.
//
// Why: on Windows a shell can start in "c:\..." (lower-case drive letter; VS Code's terminal
// often does). Vitest then loads its own modules from "c:/..." but the test files' import of
// 'vitest' from "C:/...", so there are two copies and every test fails with
// "Cannot read properties of undefined (reading 'config')". Upper-casing the drive letter
// before Vitest loads avoids that. On macOS/Linux this is a no-op.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

process.chdir(process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase()));
await import(pathToFileURL(resolve('node_modules/vitest/vitest.mjs')).href);
