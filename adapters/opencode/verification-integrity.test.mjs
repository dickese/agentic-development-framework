import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordProtectedVerificationPaths, recordVerificationDefinition, validateVerificationIntegrity } from './verification-integrity.mjs';

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: 'ignore' });
function fixture(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'verification-integrity-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, 'init', '-q'); git(dir, 'config', 'user.email', 'test@example.invalid'); git(dir, 'config', 'user.name', 'Test');
  mkdirSync(path.join(dir, 'test'));
  writeFileSync(path.join(dir, 'test', 'existing.test.mjs'), 'assert.equal(1, 1);\n');
  writeFileSync(path.join(dir, 'package.json'), '{"scripts":{"test":"node --test"}}\n');
  git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'baseline');
  const base = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const task = { id: 'TASK-1', acceptance_criteria: [{ id: 'AC-1', description: 'feature works', verification: 'unit' }], verification: { risk_level: 'high', profile: 'project', required: ['unit'], conditional: ['visual'] } };
  const profile = { checks: { unit: { command: 'npm', args: ['test'] }, visual: { command: 'node', args: ['capture.mjs'] } }, app: { command: 'node', args: ['app.mjs'] }, capture: { script: 'capture.mjs' } };
  const verificationBindings = { check: 'unit', 'capture-ui': 'visual' };
  const approvedDefinition = recordVerificationDefinition(task, profile, verificationBindings);
  const protectedSnapshot = recordProtectedVerificationPaths(dir, base, ['test/existing.test.mjs', 'package.json']);
  return { worktree: dir, baseCommit: base, task, profile, verificationBindings, approvedDefinition, protectedSnapshot };
}
const validate = (f, overrides = {}) => validateVerificationIntegrity({ ...f, ...overrides });

test('accepts optional verification arrays and operation-bound route IDs', (t) => {
  const f = fixture(t);
  const task = structuredClone(f.task); task.verification = { risk_level: 'low', profile: 'project' };
  const profile = { app: { command: 'node', args: ['app.mjs'] }, capture: { script: 'capture.mjs' } };
  const bindings = { 'capture-ui': 'visual', start: 'launch' };
  const approved = recordVerificationDefinition(task, profile, bindings);
  assert.deepEqual(approved.definition.required, []);
  assert.doesNotThrow(() => validateVerificationIntegrity({ ...f, task, profile, verificationBindings: bindings, approvedDefinition: approved }));
  const routed = { ...f.task, verification: { ...f.task.verification, required: ['launch'], conditional: ['visual'] } };
  const definition = recordVerificationDefinition(routed, profile, bindings);
  assert.equal(definition.definition.routes.launch[0].kind, 'start');
  assert.equal(definition.definition.routes.visual[0].kind, 'capture-ui');
});

test('accepts unchanged definitions and legitimate new tests', (t) => {
  const f = fixture(t);
  writeFileSync(path.join(f.worktree, 'test', 'new.test.mjs'), 'assert.equal(2, 2);\n');
  assert.ok(validate(f).changed_paths.includes('test/new.test.mjs'));
});

test('rejects weakened acceptance criteria/check definitions and skipped checks', (t) => {
  const f = fixture(t);
  for (const mutate of [
    (task) => { task.acceptance_criteria = [{ id: 'AC-1', description: 'weaker' }]; },
    (task) => { task.verification.required = []; },
    (task) => { task.verification.conditional = []; },
  ]) {
    const task = structuredClone(f.task); mutate(task);
    assert.throws(() => validate(f, { task }), /approved Task criteria\/check definition changed/);
  }
  const profile = structuredClone(f.profile); profile.checks.unit.command = 'node'; profile.checks.unit.args = ['-e', 'process.exit(0)'];
  assert.throws(() => validate(f, { profile }), /approved Task criteria\/check definition changed/);
});

test('pins shared profile environment and bare lifecycle operation routes', (t) => {
  const f = fixture(t);
  const task = { ...f.task, verification: { risk_level: 'high', profile: 'project', required: ['start', 'capture-ui'] } };
  const profile = { ...f.profile, env: { FEATURE_FLAG: 'safe' } };
  const approved = recordVerificationDefinition(task, profile);
  assert.equal(approved.definition.routes.start[0].kind, 'start');
  assert.equal(approved.definition.routes['capture-ui'][0].kind, 'capture-ui');
  profile.env.FEATURE_FLAG = 'unsafe';
  assert.throws(() => validateVerificationIntegrity({ ...f, task, profile, approvedDefinition: approved }), /approved Task criteria\/check definition changed/);
});

test('rejects replacing a check definition or removing a required profile check', (t) => {
  const f = fixture(t);
  const profile = structuredClone(f.profile); profile.checks.unit = { command: 'true', args: [] };
  assert.throws(() => validate(f, { profile }), /approved Task criteria\/check definition changed/);
  const missing = structuredClone(f.profile); delete missing.checks.unit;
  assert.throws(() => validate(f, { profile: missing }), /approved Task criteria\/check definition changed/);
});

test('rejects modifications to existing tests and verification config in worktree or index', (t) => {
  for (const staged of [false, true]) {
    const f = fixture(t);
    writeFileSync(path.join(f.worktree, staged ? 'package.json' : 'test/existing.test.mjs'), staged ? '{"scripts":{"test":"echo skipped"}}\n' : 'assert.ok(true);\n');
    if (staged) git(f.worktree, 'add', 'package.json');
    assert.throws(() => validate(f), /existing protected verification asset changed/);
  }
});

test('accepts Git EOL checkout conversion under trusted built-in text rules', (t) => {
  const f = fixture(t);
  writeFileSync(path.join(f.worktree, '.gitattributes'), 'test/*.mjs text eol=crlf\\n');
  git(f.worktree, 'add', '.gitattributes'); git(f.worktree, 'commit', '-qm', 'declare text checkout');
  const base = execFileSync('git', ['-C', f.worktree, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  git(f.worktree, 'config', 'core.autocrlf', 'true');
  git(f.worktree, 'checkout-index', '--force', '--all');
  const snapshot = recordProtectedVerificationPaths(f.worktree, base, ['test/existing.test.mjs']);
  assert.doesNotThrow(() => validateVerificationIntegrity({ ...f, baseCommit: base, protectedSnapshot: snapshot }));
});

test('rejects Git EOL/config baseline drift and detects assume-unchanged tampering', (t) => {
  const f = fixture(t);
  git(f.worktree, 'config', 'core.autocrlf', 'true');
  assert.throws(() => validate(f), /trusted Git EOL\/config baseline changed/);
  const g = fixture(t);
  git(g.worktree, 'update-index', '--assume-unchanged', 'test/existing.test.mjs');
  writeFileSync(path.join(g.worktree, 'test/existing.test.mjs'), 'tampered while assume-unchanged\\n');
  assert.throws(() => validate(g), /existing protected verification asset changed/);
});

test('captures immutable commit bytes even when worktree was already modified and rejects symlink parents', (t) => {
  const f = fixture(t);
  writeFileSync(path.join(f.worktree, 'test/existing.test.mjs'), 'modified before snapshot\\n');
  const snapshot = recordProtectedVerificationPaths(f.worktree, f.baseCommit, ['test/existing.test.mjs']);
  assert.notEqual(snapshot.files['test/existing.test.mjs'].hash, undefined);
  assert.throws(() => validateVerificationIntegrity({ ...f, protectedSnapshot: snapshot }), /existing protected verification asset changed/);
  const link = path.join(f.worktree, 'linked');
  try {
    symlinkSync(path.join(f.worktree, 'test'), link, 'dir');
  } catch { return; }
  assert.throws(() => recordProtectedVerificationPaths(f.worktree, f.baseCommit, ['linked/existing.test.mjs']), /symlink|baseline/);
});

test('rejects committed changes relative to the recorded base', (t) => {
  const f = fixture(t);
  writeFileSync(path.join(f.worktree, 'test/existing.test.mjs'), 'assert.ok(true);\n');
  git(f.worktree, 'add', '.'); git(f.worktree, 'commit', '-qm', 'tamper');
  assert.throws(() => validate(f), /existing protected verification asset changed/);
});

test('fails closed without current trusted authorization shape', (t) => {
  const f = fixture(t);
  writeFileSync(path.join(f.worktree, 'test/existing.test.mjs'), 'changed\n');
  assert.throws(() => validate(f, { authorization: { approved: true } }), /trusted authorization is not wired/);
});
