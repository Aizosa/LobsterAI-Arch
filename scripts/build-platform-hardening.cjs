'use strict';

// Build the platform hardening addon for the Electron main process.
//
// Linux only: compiles resources/platform-hardening/platform-hardening.c into
// resources/platform-hardening.node with -march=x86-64-v3.

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = path.join(root, 'resources', 'platform-hardening', 'platform-hardening.c');
const out = path.join(root, 'resources', 'platform-hardening.node');

if (process.platform !== 'linux') {
  console.log('[platform-hardening] skipped: linux-only');
  process.exit(0);
}
if (!fs.existsSync(src)) {
  console.error('[platform-hardening] missing source:', src);
  process.exit(1);
}

const includeCandidates = [
  '/usr/include/node',
  path.resolve(process.execPath, '..', '..', 'include', 'node'),
  path.resolve(process.execPath, '..', '..', '..', 'include', 'node'),
];
const include = includeCandidates.find((dir) => fs.existsSync(path.join(dir, 'node_api.h')));
if (!include) {
  console.error('[platform-hardening] node_api.h not found in:', includeCandidates.join(', '));
  process.exit(1);
}

const args = ['-shared', '-fPIC', '-O2', '-march=x86-64-v3', '-I', include, '-o', out, src];
const result = spawnSync(process.env.CC || 'cc', args, { stdio: 'inherit' });
if (result.status !== 0) {
  console.error('[platform-hardening] compile failed');
  process.exit(1);
}
console.log('[platform-hardening] built', path.relative(root, out), 'with', include);
