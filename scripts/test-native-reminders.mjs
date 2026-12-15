import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = path.join(os.tmpdir(), `realm-native-reminders-${process.pid}`);
fs.mkdirSync(temp, { recursive: true });
const output = path.join(temp, 'tests');
const main = path.join(temp, 'main.swift');
const moduleCache = path.join(temp, 'module-cache');
fs.mkdirSync(moduleCache, { recursive: true });
fs.copyFileSync(path.join(root, 'tests/native-reminders.swift'), main);
const sources = [
  path.join(root, 'ios/App/App/RealmReminderCore.swift'),
  main,
];
const compile = spawnSync('swiftc', ['-module-cache-path', moduleCache, ...sources, '-o', output], { stdio: 'inherit' });
if (compile.status !== 0) process.exit(compile.status ?? 1);
const run = spawnSync(output, [], { stdio: 'inherit' });
fs.rmSync(temp, { recursive: true, force: true });
process.exit(run.status ?? 1);
