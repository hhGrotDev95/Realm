import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inboxSource = path.join(repoRoot, 'ios/App/App/RealmAppLinkInbox.swift');
const testSource = path.join(repoRoot, 'tests/native-invitations.swift');
const buildDir = mkdtempSync(path.join(tmpdir(), 'realm-native-links-'));
const executable = path.join(buildDir, 'native-invitations');
const moduleCache = path.join(buildDir, 'modules');
mkdirSync(moduleCache);

try {
  const compile = spawnSync('swiftc', ['-module-cache-path', moduleCache, '-o', executable, inboxSource, testSource], { encoding: 'utf8' });
  if (compile.stdout) process.stdout.write(compile.stdout);
  if (compile.stderr) process.stderr.write(compile.stderr);
  if (compile.status !== 0) process.exit(compile.status ?? 1);

  const run = spawnSync(executable, [], { encoding: 'utf8' });
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  if (run.status !== 0) process.exit(run.status ?? 1);
} finally {
  rmSync(buildDir, { recursive: true, force: true });
}
