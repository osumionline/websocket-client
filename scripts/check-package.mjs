import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const npmCli = process.env.npm_execpath;

assert.ok(npmCli, 'Run this check through npm run test:package.');

function runNode(args, cwd, capture = false) {
  const result = spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
    timeout: 120_000,
  });

  if (result.error) {
    throw result.error;
  }

  assert.equal(result.status, 0, 'A package consumer command failed.');

  return result.stdout;
}

const directory = mkdtempSync(join(tmpdir(), 'osumi-websocket-client-'));

try {
  const output = runNode(
    [npmCli, 'pack', '--json', '--ignore-scripts', '--pack-destination', directory],
    root,
    true,
  );

  const result = JSON.parse(output);

  assert.ok(typeof result === 'object' && result !== null, 'Unexpected npm pack JSON output.');

  const packages = Array.isArray(result) ? result : Object.values(result);

  assert.equal(packages.length, 1);

  const packed = packages[0];

  assert.ok(
    typeof packed === 'object' &&
      packed !== null &&
      typeof packed.filename === 'string' &&
      Array.isArray(packed.files),
    'Unexpected npm pack JSON output:\n' + output,
  );

  assert.equal(packed.name, '@osumi/websocket-client');

  const files = packed.files.map((file) => file.path);

  for (const required of [
    'package.json',
    'README.md',
    'LICENSE',
    'dist/index.js',
    'dist/index.d.ts',
  ]) {
    assert.ok(files.includes(required), 'Missing package file: ' + required);
  }

  for (const file of files) {
    assert.ok(
      file.startsWith('dist/') || ['package.json', 'README.md', 'LICENSE'].includes(file),
      'Unexpected package file: ' + file,
    );
  }

  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({ name: 'osumi-package-consumer', private: true, type: 'module' }),
  );

  runNode(
    [
      npmCli,
      'install',
      '--offline',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--package-lock=false',
      join(directory, packed.filename),
    ],
    directory,
  );

  copyFileSync(join(root, 'tests/package/public-api.mts'), join(directory, 'public-api.mts'));

  writeFileSync(
    join(directory, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        lib: ['ES2022', 'DOM', 'DOM.Iterable'],
        types: [],
        strict: true,
        exactOptionalPropertyTypes: true,
        noUncheckedIndexedAccess: true,
        noUnusedLocals: true,
        noUnusedParameters: true,
        verbatimModuleSyntax: true,
        skipLibCheck: false,
        noEmitOnError: true,
      },
      files: ['public-api.mts'],
    }),
  );

  runNode([join(root, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json'], directory);
  runNode(['public-api.mjs'], directory);

  console.log('Package consumer check passed.');
} finally {
  rmSync(directory, { recursive: true, force: true, maxRetries: 3 });
}
