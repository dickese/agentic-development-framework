import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv/dist/2020.js';
import { parse } from 'yaml';
import { digest, ledger, taskPackage } from './artifacts.mjs';
import { accept, executorPermissions, prepare, reconcile, reviewPermissions, snapshot } from './governance.mjs';

function fixture(t, dependencies = []) {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'framework-test-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repository = path.join(root, 'repo');
  const directory = path.join(root, 'worktree');
  mkdirSync(repository);
  const git = (...args) => execFileSync('git', args, { cwd: repository, stdio: 'pipe' });
  git('init');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-m', 'baseline');
  git('worktree', 'add', '--detach', directory);
  cpSync(new URL('../../specifications/schemas', import.meta.url), path.join(root, 'specifications/schemas'), { recursive: true });
  cpSync(new URL('../../skills/global', import.meta.url), path.join(root, 'skills/global'), { recursive: true });
  mkdirSync(path.join(root, 'tasks'));
  const taskId = 'TASK-001';
  const task = { id: taskId, status: 'ready', type: 'implementation', repository: 'repo', title: 'Fixture',
    scope: { in: ['a.txt'], out: [] }, acceptance_criteria: [{ id: 'AC-1', description: 'a.txt exists' }],
    dependencies, execution: { strategy: 'dynamic', allocation: { required_capabilities: ['test'] },
      workspace: { isolation: 'git-worktree', write_scope: ['repo/a.txt'] } },
    verification: { profile: 'low', risk_level: 'low', required: ['test command'] } };
  writeFileSync(path.join(root, `tasks/${taskId}.yaml`), JSON.stringify({ schema_version: '1.0', task }));
  const store = ledger(root, taskId);
  const request = { taskId, key: 'one', directory, parentID: 'ses_parent', profiles: [{ id: 'test', capabilities: ['test'] }] };
  return { root, task, taskId, directory, store, request,
    approve() {
      store.update((record) => {
        record.status = 'ready';
        record.approval = { revision: taskPackage(root, taskId).revision, directory };
      });
    } };
}

test('canonical skills have valid metadata and OpenCode discovery descriptions', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const schema = JSON.parse(readFileSync(path.join(root, 'specifications/schemas/skill.schema.json')));
  const validate = new Ajv({ allErrors: true }).compile(schema);
  const skills = path.join(root, 'skills/global');
  for (const id of readdirSync(skills)) {
    const [, frontmatter] = readFileSync(path.join(skills, id, 'SKILL.md'), 'utf8').split(/^---\r?\n/m);
    const meta = parse(frontmatter);
    assert.ok(validate(meta), `${id}: ${JSON.stringify(validate.errors)}`);
    assert.equal(meta.id, id);
    assert.match(meta.description, /\S/);
  }
});

test('operator validates the same Task and context as approval without touching the ledger', (t) => {
  const f = fixture(t);
  const operator = fileURLToPath(new URL('./operator.mjs', import.meta.url));
  const validate = () => execFileSync(process.execPath, [operator, 'validate', f.taskId], { cwd: f.root, stdio: 'pipe' });
  const compiled = taskPackage(f.root, f.taskId);
  assert.deepEqual(JSON.parse(validate()), { taskId: f.taskId, revision: compiled.revision, references: compiled.references });
  const source = path.join(f.root, 'tasks', `${f.taskId}.yaml`);
  for (const change of [{ dependencies: ['TASK-002'] }, { human_approval: { required_before_execution: false } }]) {
    writeFileSync(source, JSON.stringify({ schema_version: '1.0', task: { ...f.task, ...change } }));
    assert.throws(validate, (err) => err.status === 1 && /INVALID_TASK/.test(err.stderr));
  }
  assert.equal(existsSync(path.join(f.root, 'execution-history')), false);
});

test('dispatch rejects unapproved, blocked, and unavailable tasks', (t) => {
  const f = fixture(t, [{ task_id: 'TASK-002', relation: 'blocks' }]);
  assert.throws(() => prepare(f.root, f.request), /TASK_NOT_APPROVED/);
  f.approve();
  assert.throws(() => prepare(f.root, f.request), /DEPENDENCY_BLOCKED/);
  const g = fixture(t);
  g.approve();
  assert.throws(() => prepare(g.root, { ...g.request, profiles: [] }), /CAPABILITY_UNAVAILABLE/);
});

test('ready dispatch reserves one attempt and reconciles cancellation or failure', (t) => {
  const f = fixture(t);
  f.approve();
  const first = prepare(f.root, f.request);
  assert.equal(first.duplicate, false);
  assert.equal(prepare(f.root, f.request).attempt.id, first.attempt.id);
  assert.throws(() => prepare(f.root, { ...f.request, key: 'another' }), /TASK_NOT_APPROVED/);
  reconcile(f.root, f.taskId, 'one', { id: first.attempt.sessionID, outcome: 'interrupted' });
  assert.equal(f.store.read().status, 'cancelled');
  const retry = prepare(f.root, { ...f.request, key: 'retry' }).attempt;
  reconcile(f.root, f.taskId, 'retry', { id: retry.sessionID, outcome: 'failed' });
  assert.equal(f.store.read().status, 'failed');
});

test('approval is invalidated by changed context and concurrent writes fail closed', (t) => {
  const f = fixture(t);
  f.approve();
  const skill = path.join(f.root, 'skills/global/minimal-implementation/SKILL.md');
  writeFileSync(skill, 'Updated instruction');
  assert.throws(() => prepare(f.root, f.request), /TASK_NOT_APPROVED/);
  f.approve();
  f.store.update(() => {
    assert.throws(() => prepare(f.root, f.request), /DISPATCH_CONFLICT/);
  });
  assert.equal(f.store.read().status, 'ready');
});

test('acceptance rejects missing execution, review, and failed verification before allowing complete evidence', (t) => {
  const f = fixture(t);
  f.approve();
  const { attempt } = prepare(f.root, f.request);
  assert.throws(() => accept(f.root, f.taskId, {}), /execution result/);
  writeFileSync(path.join(f.directory, 'a.txt'), 'output');
  reconcile(f.root, f.taskId, 'one', { id: attempt.sessionID, outcome: 'succeeded' });
  const output = snapshot(f.root, f.task, attempt);
  const evidence = { passed: true, path: 'execution-history/evidence.txt', hash: digest('verified') };
  writeFileSync(path.join(f.root, evidence.path), 'verified');
  const packet = { attemptId: attempt.id, outputRevision: output.revision, approval: 'Owner accepted fixture',
    criteria: { 'AC-1': evidence }, checks: { 'test command': evidence }, review: { ...evidence, sessionID: 'ses_reviewer' } };
  assert.throws(() => accept(f.root, f.taskId, packet), /Independent review required/);
  f.store.update((record) => {
    record.attempts.one.review = { status: 'succeeded', outputRevision: output.revision, sessionID: 'ses_reviewer' };
  });
  assert.throws(() => accept(f.root, f.taskId, { ...packet, checks: { 'test command': { ...evidence, passed: false } } }), /test command/);
  assert.equal(f.store.read().status, 'review');
  accept(f.root, f.taskId, packet);
  assert.equal(f.store.read().status, 'done');
});

test('review and executor policies deny shell, delegation, and extension actions by default', () => {
  const effect = (rules, action, resource = '*') => rules.findLast((rule) =>
    ['*', action].includes(rule.action) && ['*', resource].includes(rule.resource)).effect;
  for (const action of ['edit', 'shell', 'execute', 'subagent', 'unknown_extension', 'framework_dispatch']) {
    assert.equal(effect(reviewPermissions, action), 'deny');
  }
  const executor = executorPermissions(['src/a.ts']);
  assert.equal(effect(executor, 'edit', 'src/a.ts'), 'allow');
  assert.equal(effect(executor, 'edit', 'src/b.ts'), 'deny');
});
