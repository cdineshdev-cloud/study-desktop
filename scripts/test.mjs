import { spawnSync } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
const qa = resolve(process.env.STUDY_QA_DEPS || 'qa/node_modules');
if (!existsSync(qa)) throw new Error('Install test-only dependencies first: npm ci --prefix qa');
const tests = readdirSync('tests').filter(n => n.endsWith('.qa.mjs')).sort();
let failed = 0;
for (const test of tests) {
  console.log('\n==', test, '==');
  const r = spawnSync(process.execPath, [resolve('tests',test), qa], {stdio:'inherit', env:process.env});
  if (r.status !== 0) failed++;
}
console.log(`Suites: ${tests.length-failed}/${tests.length} passed`);
if (failed) process.exitCode=1;
