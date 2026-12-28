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
import { accept, approveTask, authorizeRepair, deliverCommit, executorPermissions, prepare, reconcile, reviewPermissions, snapshot } from './governance.mjs';
import { approvePlan, proposePlan, inspectPlanning } from './planning.mjs';
import { runAttemptEngineering, selectAdvanceAction } from './orchestrator.mjs';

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

function managedPlan(f, options = {}, tasks = [f.taskId]) {
  const taskEntry = (id) => ({ kind: 'task', id, path: `tasks/${id}.yaml` });
  let input = { entry: taskEntry(f.taskId) };
  if (tasks.length > 1) {
    writeFileSync(path.join(f.root, 'fixture-requirement.md'), 'Verify the dependent fixture outputs');
    input = { entry: { kind: 'requirement', id: 'FR-1', path: 'fixture-requirement.md' }, context: tasks.map(taskEntry) };
  }
  const view = inspectPlanning(f.root, input);
  const plan = proposePlan(f.root, { ...input, basis: view.basis, summary: 'Managed execution', findings: [], changes: [], tasks });
  const repository = path.join(f.root, f.task.repository);
  execFileSync('git', ['branch', 'main'], { cwd: repository, stdio: 'pipe' });
  const supplied = { managedRoot: 'managed', targetBranch: 'main', taskBranchPrefix: 'task' };
  const approved = approvePlan(f.root, plan.id, { reference: 'human-plan', mode: 'per-task',
    managedWorktreeFor: () => supplied, ...options });
  return { plan, approved, repository, supplied };
}

function gitState(repository) {
  return execFileSync('git', ['worktree', 'list', '--porcelain', '-z'], { cwd: repository, encoding: 'utf8' });
}

test('managed Plan grant reserves an idempotent clean linked worktree at the task attempt path', (t) => {
  const f = fixture(t);
  const { repository, plan } = managedPlan(f);
  const approval = approveTask(f.root, f.taskId, undefined, 'human-task-approval');
  assert.equal(approval.plan_id, plan.id);
  const request = { taskId: f.taskId, key: 'managed-one', profiles: [{ id: 'test', capabilities: ['test'] }],
    directory: undefined, parentID: 'ses_parent' };
  const prepared = prepare(f.root, request);
  const expected = path.join(f.root, 'managed', f.taskId, prepared.attempt.id);
  assert.equal(prepared.duplicate, false);
  assert.equal(prepared.attempt.workspace.directory, expected);
  assert.equal(prepared.attempt.workspace.commit, execFileSync('git', ['rev-parse', 'HEAD'], { cwd: expected, encoding: 'utf8' }).trim());
  assert.ok(gitState(repository).includes(`worktree ${expected.split(path.sep).join('/')}\0`));
  assert.equal(execFileSync('git', ['branch', '--show-current'], { cwd: expected, encoding: 'utf8' }).trim(),
    `task/${f.taskId}/${prepared.attempt.id}`);
  const duplicate = prepare(f.root, request);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.attempt.id, prepared.attempt.id);
  assert.equal(duplicate.attempt.workspace.commit, prepared.attempt.workspace.commit);
});

test('managed dispatch rejects explicit override, stale and blocked Plans without Git writes', (t) => {
  const f = fixture(t);
  const { repository } = managedPlan(f);
  approveTask(f.root, f.taskId, undefined, 'human-task-approval');
  const before = gitState(repository);
  assert.throws(() => prepare(f.root, { taskId: f.taskId, key: 'override', profiles: [{ id: 'test', capabilities: ['test'] }],
    directory: f.directory, parentID: 'ses_parent' }), /override|managed|worktree/i);
  assert.equal(gitState(repository), before);
  assert.equal(existsSync(path.join(f.root, 'managed')), false);

  const g = fixture(t);
  managedPlan(g);
  approveTask(g.root, g.taskId, undefined, 'human-task-approval');
  writeFileSync(path.join(g.root, 'skills/global/minimal-implementation/SKILL.md'), 'changed context');
  const staleBefore = gitState(path.join(g.root, 'repo'));
  assert.throws(() => prepare(g.root, { taskId: g.taskId, key: 'stale', profiles: [{ id: 'test', capabilities: ['test'] }],
    directory: undefined, parentID: 'ses_parent' }), /PLAN_STALE|TASK_NOT_APPROVED/);
  assert.equal(gitState(path.join(g.root, 'repo')), staleBefore);
  assert.equal(existsSync(path.join(g.root, 'managed')), false);

  const h = fixture(t, [{ task_id: 'TASK-002', relation: 'blocks' }]);
  writeFileSync(path.join(h.root, 'tasks/TASK-002.yaml'), JSON.stringify({ schema_version: '1.0', task: { ...h.task, id: 'TASK-002', dependencies: [] } }));
  managedPlan(h);
  approveTask(h.root, h.taskId, undefined, 'human-task-approval');
  const blockedBefore = gitState(path.join(h.root, 'repo'));
  assert.throws(() => prepare(h.root, { taskId: h.taskId, key: 'blocked', profiles: [{ id: 'test', capabilities: ['test'] }],
    directory: undefined, parentID: 'ses_parent' }), /DEPENDENCY_BLOCKED/);
  assert.equal(gitState(path.join(h.root, 'repo')), blockedBefore);
  assert.equal(existsSync(path.join(h.root, 'managed')), false);
});

test('a failed protected check requires operator-authorized repair in a fresh managed worktree', async (t) => {
  const f = fixture(t);
  const { plan } = managedPlan(f, { mode: 'plan' });
  const profileRef = 'engineering.json';
  writeFileSync(path.join(f.root, profileRef), JSON.stringify({ checks: { 'test command': {
    command: process.execPath, args: ['-e', "if(require('node:fs').readFileSync('a.txt','utf8') !== 'correct') process.exit(1)"],
  } } }));
  const request = { ...f.request, directory: undefined, engineeringProfile: profileRef, protectedVerificationPaths: [] };
  const execute = async (key, output) => {
    const { attempt } = prepare(f.root, { ...request, key });
    writeFileSync(path.join(attempt.workspace.directory, 'a.txt'), output);
    reconcile(f.root, f.taskId, key, { id: attempt.sessionID, outcome: 'succeeded' });
    const { binding } = await runAttemptEngineering(f.root, { taskId: f.taskId, key, profileRef,
      operation: 'check', checkId: 'test command' });
    return { attempt, binding };
  };
  const failed = await execute('one', 'wrong');
  assert.equal(failed.binding.passed, false);
  assert.throws(() => prepare(f.root, { ...request, key: 'unapproved-repair' }), /TASK_NOT_APPROVED/);
  assert.throws(() => authorizeRepair(f.root, f.taskId, { reason: 'Correct the value' }), /human repair approval/);
  const repair = authorizeRepair(f.root, f.taskId, { reference: 'fixture operator', reason: 'Correct the value' });
  assert.equal(selectAdvanceAction(f.root, plan.id).key, repair.key);
  assert.throws(() => prepare(f.root, { ...request, key: 'wrong-key' }), /repair key/);
  const fixed = await execute(repair.key, 'correct');
  assert.equal(fixed.binding.passed, true);
  assert.notEqual(fixed.attempt.workspace.directory, failed.attempt.workspace.directory);
  assert.equal(readFileSync(path.join(failed.attempt.workspace.directory, 'a.txt'), 'utf8'), 'wrong');
  assert.equal(f.store.read().attempts.one.engineering[0].passed, false);
  assert.equal(f.store.read().acceptance, undefined);
});

test('managed dependent dispatch waits for certified accepted delivery in the target base', (t) => {
  const upstreamId = 'TASK-002';
  const f = fixture(t, [{ task_id: upstreamId, relation: 'blocks', required_artifacts: ['repo/upstream.txt'] }]);
  const upstreamTask = { ...f.task, id: upstreamId, dependencies: [], scope: { in: ['upstream.txt'], out: [] },
    execution: { ...f.task.execution, workspace: { isolation: 'git-worktree', write_scope: ['repo/upstream.txt'] } } };
  writeFileSync(path.join(f.root, `tasks/${upstreamId}.yaml`), JSON.stringify({ schema_version: '1.0', task: upstreamTask }));
  const { repository } = managedPlan(f, { mode: 'plan' }, [f.taskId, upstreamId]);
  const request = { ...f.request, directory: undefined };
  const { attempt } = prepare(f.root, { ...request, taskId: upstreamId });
  writeFileSync(path.join(attempt.workspace.directory, 'upstream.txt'), 'approved fixture artifact');
  reconcile(f.root, upstreamId, request.key, { id: attempt.sessionID, outcome: 'succeeded' });
  const output = snapshot(f.root, upstreamTask, attempt);
  const evidence = { passed: true, path: 'execution-history/test-evidence.txt', hash: digest('unit fixture evidence') };
  writeFileSync(path.join(f.root, evidence.path), 'unit fixture evidence');
  ledger(f.root, upstreamId).update((record) => {
    record.attempts[request.key].review = { status: 'succeeded', outputRevision: output.revision, sessionID: 'ses_fixture_review' };
  });
  accept(f.root, upstreamId, { attemptId: attempt.id, outputRevision: output.revision, approval: 'unit fixture acceptance',
    criteria: { 'AC-1': evidence }, checks: { 'test command': evidence }, review: { ...evidence, sessionID: 'ses_fixture_review' } });
  assert.throws(() => prepare(f.root, request), /requires a certified delivery/);
  const delivery = deliverCommit(f.root, upstreamId, { message: 'Deliver upstream fixture artifact' });
  assert.throws(() => prepare(f.root, request), /not an ancestor/);
  const git = (...args) => execFileSync('git', args, { cwd: repository, stdio: 'pipe' });
  git('update-ref', 'refs/heads/main', delivery.commit, attempt.workspace.commit);
  const { attempt: dependent } = prepare(f.root, request);
  assert.equal(dependent.workspace.commit, delivery.commit);
  assert.equal(dependent.integratedDependencies[0].commit, delivery.commit);
  assert.deepEqual(snapshot(f.root, f.task, dependent).files, []);
  writeFileSync(path.join(dependent.workspace.directory, 'upstream.txt'), 'unapproved');
  assert.throws(() => snapshot(f.root, f.task, dependent), /POLICY_DENIED/);
});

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
