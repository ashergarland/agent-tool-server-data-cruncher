import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NpmArtifactMaterializationError,
  materializeNpmLocalArtifact,
  verifyNpmLocalArtifact,
} from '@agent-tool-platform/runtime';
import { runNpmLocalArtifactConformance } from '@agent-tool-platform/testkit/local-artifact';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const npmCli = process.env['npm_execpath'];
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const pack = (cwd, destination) => {
  assert(npmCli, 'Run artifact conformance through npm');
  const result = spawnSync(
    process.execPath,
    [npmCli, 'pack', '--ignore-scripts', '--json', '--pack-destination', destination],
    { cwd, encoding: 'utf8', windowsHide: true },
  );
  if (result.error) throw result.error;
  assert(result.status === 0, `npm pack failed:\n${result.stderr}`);
  const entries = JSON.parse(result.stdout);
  assert(entries.length === 1, 'Expected one packed artifact');
  return { ...entries[0], path: join(destination, entries[0].filename) };
};
const rejectsWith = async (code, operation) => {
  try {
    await operation();
  } catch (error) {
    assert(
      error instanceof NpmArtifactMaterializationError && error.code === code,
      `Expected ${code}, got ${String(error)}`,
    );
    return;
  }
  throw new Error(`Expected ${code}`);
};

const temporary = await realpath(await mkdtemp(join(tmpdir(), 'data-cruncher-artifact-')));
try {
  const outside = relative(repositoryRoot, temporary);
  assert(outside.startsWith('..') || isAbsolute(outside), 'Consumer must be outside the checkout');
  const manifest = JSON.parse(await readFile(join(repositoryRoot, 'package.json'), 'utf8'));
  const lifecycle = [
    'preinstall',
    'install',
    'postinstall',
    'preprepare',
    'prepare',
    'postprepare',
  ];
  assert(
    lifecycle.every((name) => manifest.scripts?.[name] === undefined),
    'Install lifecycle scripts are forbidden',
  );
  const bins = Object.entries(manifest.bin ?? {});
  assert(bins.length === 1, 'Expected one executable');
  const [binName, binTarget] = bins[0];
  const packed = pack(repositoryRoot, temporary);
  const integrity = `sha512-${createHash('sha512')
    .update(await readFile(packed.path))
    .digest('base64')}`;
  assert(packed.name === manifest.name && packed.version === manifest.version, 'Identity mismatch');
  assert(packed.integrity === integrity, 'Archive integrity mismatch');
  assert(
    packed.files.some((file) => file.path === binTarget),
    'Bin missing from archive',
  );
  assert(!packed.files.some((file) => file.path === 'binding.gyp'), 'Native install is forbidden');
  const spec = {
    packageName: manifest.name,
    version: manifest.version,
    binName,
    integrity,
    lifecycleScripts: 'forbidden',
  };
  const options = (root, path = packed.path) => ({
    root,
    source: { kind: 'archive', path },
    npmCliPath: npmCli,
  });
  const root = async (name) => {
    const path = join(temporary, name);
    await mkdir(path);
    return path;
  };
  const preparedRoot = await root('prepared');
  const prepared = await materializeNpmLocalArtifact(spec, options(preparedRoot));
  const installed = join(
    preparedRoot,
    ...prepared.layout.split('/'),
    'node_modules',
    manifest.name,
  );
  assert(prepared.launch.entrypointPath === join(installed, binTarget), 'Prepared bin mismatch');
  const installedManifest = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'));
  assert(
    installedManifest.name === manifest.name &&
      installedManifest.version === manifest.version &&
      installedManifest.bin?.[binName] === binTarget &&
      lifecycle.every((name) => installedManifest.scripts?.[name] === undefined),
    'Prepared package identity or lifecycle mismatch',
  );
  const result = await runNpmLocalArtifactConformance({
    spec,
    materialization: options(await root('conformance')),
    expectedOutput: '',
  });
  const empty = await root('empty');
  await rejectsWith('not-materialized', () => verifyNpmLocalArtifact(spec, options(empty)));
  await rejectsWith('integrity-mismatch', () =>
    materializeNpmLocalArtifact(
      { ...spec, integrity: `sha512-${createHash('sha512').update('wrong').digest('base64')}` },
      options(empty),
    ),
  );
  await rejectsWith('invalid-input', () =>
    materializeNpmLocalArtifact({ ...spec, lifecycleScripts: 'allowed' }, options(empty)),
  );
  await rejectsWith('invalid-input', () => materializeNpmLocalArtifact(spec, options('relative')));

  const probe = await root('probe');
  const marker = 'lifecycle-ran';
  const script = `node -e "require('node:fs').writeFileSync('${marker}', '')"`;
  await writeFile(
    join(probe, 'package.json'),
    JSON.stringify({
      name: 'data-cruncher-lifecycle-probe',
      version: '1.0.0',
      bin: { 'data-cruncher-lifecycle-probe': 'cli.js' },
      scripts: { preinstall: script, install: script, postinstall: script },
    }),
  );
  await writeFile(join(probe, 'cli.js'), "process.stdout.write('probe');\n");
  const probePacked = pack(probe, temporary);
  const probeResult = await runNpmLocalArtifactConformance({
    spec: {
      packageName: probePacked.name,
      version: probePacked.version,
      binName: 'data-cruncher-lifecycle-probe',
      integrity: probePacked.integrity,
      lifecycleScripts: 'forbidden',
    },
    materialization: options(await root('probe-consumer'), probePacked.path),
    expectedOutput: 'probe',
    lifecycleMarkerName: marker,
  });
  process.stdout.write(
    `Artifact conformance passed: ${result.checks.length} artifact checks, ` +
      `${probeResult.checks.length} lifecycle checks, 4 negative checks.\n`,
  );
} finally {
  await rm(temporary, { recursive: true, force: true, maxRetries: 3 });
}
