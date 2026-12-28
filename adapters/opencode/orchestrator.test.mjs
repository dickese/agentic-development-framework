import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { digest, ledger, taskPackage } from './artifacts.mjs';
import { recordProtectedVerificationPaths, recordVerificationDefinition } from './verification-integrity.mjs';
import { accept, prepare, reconcile } from './governance.mjs';
import { selectProfile } from './allocation.mjs';
import { buildOrchestratorContext, isRegisteredOrchestrator, markOrchestratorLost,
  markOverdue, nextRetryKey, orchestrationSnapshot, overdueAttempts,
  registerOrchestratorSession, runAttemptEngineering, selectAdvanceAction } from './orchestrator.mjs';

const PROFILES = [
  { id: 'agent-build', agent: 'agent-build', model: { providerID: '9router', id: 'agent-build' }, roles: ['implementation'], capabilities: ['test', 'tools.edit'] },
  { id: 'agent-heavy', agent: 'agent-heavy', model: { providerID: '9router', id: 'agent-heavy' }, roles: ['architecture', 'implementation', 'investigation'], capabilities: ['test', 'tools.edit', 'architecture'] },
  { id: 'agent-review', agent: 'agent-review', model: { providerID: '9router', id: 'agent-review' }, roles: ['review'], capabilities: ['review'] },
  { id: 'agent-vision', agent: 'agent-vision', model: { providerID: '9router', id: 'agent-vision' }, roles: ['visual'], capabilities: ['visual'] },
  { id: 'agent-docs', agent: 'agent-docs', model: { providerID: '9router', id: 'agent-docs' }, roles: ['docs'], capabilities: ['docs'] },
  { id: 'agent-fast', agent: 'agent-fast', model: { providerID: '9router', id: 'agent-fast' }, roles: ['investigation'], capabilities: ['investigate'] },
];

function fixture(t, { role, complexity = 'low', risk_level = 'low', type = 'implementation', required = ['test'] } = {}) {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'framework-orch-test-')));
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
  const task = { id: 'TASK-001', status: 'ready', type, repository: 'repo', title: 'Fixture',
    scope: { in: ['a.txt'], out: [] }, acceptance_criteria: [{ id: 'AC-1', description: 'a.txt exists' }],
    execution: { strategy: 'dynamic', timeout_ms: 60_000,
      allocation: { required_capabilities: required, ...(role ? { role, complexity } : {}) },
      workspace: { isolation: 'git-worktree', write_scope: ['repo/a.txt'] } },
    verification: { profile: 'low', risk_level, required: ['test command'] } };
  writeFileSync(path.join(root, 'tasks/TASK-001.yaml'), JSON.stringify({ schema_version: '1.0', task }));
  const store = ledger(root, 'TASK-001');
  return { root, task, directory, store,
    approve() { store.update((r) => { r.status = 'ready'; r.approval = { revision: taskPackage(root, 'TASK-001').revision, directory }; }); },
    profiles: PROFILES,
  };
}

test('allocation: bounded implementation uses agent-build, critical/architecture escalates to agent-heavy', () => {
  const bounded = { execution: { allocation: { role: 'implementation', complexity: 'low', required_capabilities: ['test'] } },
    verification: { risk_level: 'low' }, type: 'implementation' };
  assert.equal(selectProfile(bounded, PROFILES).profile.id, 'agent-build');
  const critical = structuredClone(bounded);
  critical.execution.allocation.complexity = 'critical';
  const heavy = selectProfile(critical, PROFILES);
  assert.equal(heavy.profile.id, 'agent-heavy');
  assert.equal(heavy.allocation.fallback, false);
  assert.throws(() => selectProfile(critical, PROFILES.filter((p) => p.id !== 'agent-heavy')), /CAPABILITY_UNAVAILABLE/);
  const arch = structuredClone(bounded);
  arch.execution.allocation.role = 'architecture';
  arch.execution.allocation.required_capabilities = ['architecture'];
  assert.equal(selectProfile(arch, PROFILES).profile.id, 'agent-heavy');
});

test('allocation: review/visual independence is a hard constraint; variants resolve only when declared', () => {
  const review = { execution: { allocation: { role: 'review', required_capabilities: ['review'] } },
    verification: { risk_level: 'low' }, type: 'implementation' };
  assert.equal(selectProfile(review, PROFILES).profile.id, 'agent-review');
  assert.throws(() => selectProfile(review, PROFILES.filter((p) => p.id !== 'agent-review')), /CAPABILITY_UNAVAILABLE/);
  const declared = PROFILES.map((p) => p.id === 'agent-build'
    ? { ...p, variant: 'high', variants: ['low', 'medium', 'high'] } : p);
  const bounded = { execution: { allocation: { role: 'implementation', complexity: 'low', required_capabilities: ['test'] } },
    verification: { risk_level: 'low' }, type: 'implementation' };
  assert.equal(selectProfile(bounded, declared).allocation.resolved_variant, 'high');
  // Default medium requested but agent-build model declares no variants in global config.
  const unresolved = selectProfile(bounded, PROFILES).allocation;
  assert.equal(unresolved.requested_variant, 'medium');
  assert.equal(unresolved.resolved_variant, null);
  assert.equal(unresolved.variant_resolution, 'not-declared-by-model-config');
});

test('prepare records allocation, model and deadline on the attempt', (t) => {
  const f = fixture(t);
  f.approve();
  const { attempt } = prepare(f.root, { taskId: 'TASK-001', key: 'one', directory: f.directory, parentID: 'ses_p', profiles: f.profiles });
  assert.equal(attempt.profile, 'agent-build');
  assert.equal(attempt.allocation.profile_id, 'agent-build');
  assert.equal(attempt.model.requested.id, 'agent-build');
  assert.ok(new Date(attempt.deadline_at) > new Date(attempt.started_at));
});

test('scheduling snapshot, retry keys, and overdue reconciliation never infer success', (t) => {
  const f = fixture(t);
  f.approve();
  assert.deepEqual(orchestrationSnapshot(f.root).ready, ['TASK-001']);
  const { attempt } = prepare(f.root, { taskId: 'TASK-001', key: 'one', directory: f.directory, parentID: 'ses_p', profiles: f.profiles });
  f.store.update((r) => { r.attempts.one.status = 'running'; });
  const future = new Date(Date.now() + 120_000);
  assert.deepEqual(overdueAttempts(f.root, new Date()), []);
  assert.equal(overdueAttempts(f.root, future).length, 1);
  assert.deepEqual(markOverdue(f.root, future), [{ task_id: 'TASK-001', key: 'one' }]);
  const after = f.store.read();
  assert.equal(after.attempts.one.status, 'unknown');
  assert.equal(after.status, 'in_progress');
  assert.equal(nextRetryKey(after), 'retry-1');
  assert.throws(() => prepare(f.root, { taskId: 'TASK-001', key: 'retry-1', directory: f.directory,
    parentID: 'ses_p', profiles: f.profiles }), /TASK_NOT_APPROVED/);
  const late = reconcile(f.root, 'TASK-001', 'one', { id: attempt.sessionID, outcome: 'succeeded', time: { idle: future.getTime() } });
  assert.equal(late.status, 'failed');
  assert.notEqual(prepare(f.root, { taskId: 'TASK-001', key: 'retry-1', directory: f.directory,
    parentID: 'ses_p', profiles: f.profiles }).attempt.id, attempt.id);
});

test('snapshot derives managed next actions from persisted dependency and attempt state', (t) => {
  const f = fixture(t);
  f.approve();
  assert.equal(orchestrationSnapshot(f.root).tasks[0].next_action, 'dispatch');
  f.task.dependencies = [{ task_id: 'TASK-999', relation: 'blocks' }];
  writeFileSync(path.join(f.root, 'tasks/TASK-001.yaml'), JSON.stringify({ schema_version: '1.0', task: f.task }));
  const blocked = orchestrationSnapshot(f.root).tasks[0];
  assert.equal(blocked.dispatchable, false);
  assert.equal(blocked.next_action, 'blocked');

  f.task.dependencies = [];
  writeFileSync(path.join(f.root, 'tasks/TASK-001.yaml'), JSON.stringify({ schema_version: '1.0', task: f.task }));
  f.approve();
  const { attempt } = prepare(f.root, { taskId: 'TASK-001', key: 'one', directory: f.directory, parentID: 'ses_p', profiles: f.profiles });
  f.store.update((r) => { r.attempts.one.status = 'unknown'; });
  const unknown = orchestrationSnapshot(f.root).tasks[0];
  assert.equal(unknown.next_action, 'reconcile-unknown');
  assert.equal(unknown.dispatchable, false);
  f.store.update((r) => { r.attempts.one.status = 'running'; r.status = 'in_progress'; });
  reconcile(f.root, 'TASK-001', 'one', { id: attempt.sessionID, outcome: 'succeeded' });
  const rebuilt = buildOrchestratorContext(f.root);
  assert.equal(rebuilt.snapshot.tasks[0].next_action, 'verify-review');
  assert.equal(rebuilt.context.tasks[0].next_action, 'verify-review');
  assert.equal(rebuilt.snapshot.tasks[0].dispatchable, false);
  assert.deepEqual(rebuilt.snapshot.automatic_ready, []);
});

test('advance selector persists deterministic dispatch key across rediscovery and restart', (t) => {
  const f = fixture(t);
  f.approve();
  const first = selectAdvanceAction(f.root);
  assert.equal(first.action, 'dispatch');
  assert.deepEqual(selectAdvanceAction(f.root), first);
  const { attempt } = prepare(f.root, { taskId: first.taskId, key: first.key, directory: f.directory, parentID: 'ses_p', profiles: f.profiles });
  f.store.update((r) => { r.attempts[first.key].status = 'running'; r.status = 'in_progress'; });
  // A fresh selection after the dispatch boundary follows the persisted attempt, not a new key.
  const resumed = selectAdvanceAction(f.root);
  assert.equal(resumed.key, attempt.key);
  assert.equal(resumed.action, 'wait-for-attempt');
});

test('review hints require current approval and failures preserve legacy manual readiness', (t) => {
  const f = fixture(t);
  f.approve();
  const { attempt } = prepare(f.root, { taskId: 'TASK-001', key: 'one', directory: f.directory, parentID: 'ses_p', profiles: f.profiles });
  reconcile(f.root, 'TASK-001', 'one', { id: attempt.sessionID, outcome: 'succeeded' });
  f.task.title = 'Changed after execution';
  writeFileSync(path.join(f.root, 'tasks/TASK-001.yaml'), JSON.stringify({ schema_version: '1.0', task: f.task }));
  const staleReview = orchestrationSnapshot(f.root).tasks[0];
  assert.equal(staleReview.next_action, 'review-stale-or-unapproved');
  assert.equal(staleReview.dispatchable, false);

  const failed = fixture(t);
  failed.approve();
  const prepared = prepare(failed.root, { taskId: 'TASK-001', key: 'one', directory: failed.directory, parentID: 'ses_p', profiles: failed.profiles });
  reconcile(failed.root, 'TASK-001', 'one', { id: prepared.attempt.sessionID, outcome: 'failed' });
  const failedTask = orchestrationSnapshot(failed.root).tasks[0];
  assert.equal(failedTask.dispatchable, true);
  assert.equal(failedTask.next_action, 'awaiting-disposition');
  assert.deepEqual(orchestrationSnapshot(failed.root).automatic_ready, []);
});

test('orchestrator context reconstruction is identical after simulated session loss', (t) => {
  const f = fixture(t);
  f.approve();
  registerOrchestratorSession(f.root, { sessionID: 'ses_orch1', agent: 'framework-orchestrator', context_hash: 'x' });
  assert.equal(isRegisteredOrchestrator(f.root, 'ses_orch1'), true);
  const before = buildOrchestratorContext(f.root);
  markOrchestratorLost(f.root, 'chat closed');
  assert.equal(isRegisteredOrchestrator(f.root, 'ses_orch1'), false);
  const after = buildOrchestratorContext(f.root);
  assert.equal(after.context_hash, before.context_hash);
  registerOrchestratorSession(f.root, { sessionID: 'ses_orch2', agent: 'framework-orchestrator', context_hash: after.context_hash });
  assert.equal(isRegisteredOrchestrator(f.root, 'ses_orch2'), true);
});

test('engineering integrity rejects profile/protected tampering and records trusted digests', async (t) => {
  const f = fixture(t);
  f.task.verification.required = ['probe'];
  writeFileSync(path.join(f.root, 'tasks/TASK-001.yaml'), JSON.stringify({ schema_version: '1.0', task: f.task }));
  f.approve();
  writeFileSync(path.join(f.directory, 'verification.test.js'), 'baseline\\n');
  execFileSync('git', ['-C', f.directory, 'add', 'verification.test.js']);
  execFileSync('git', ['-C', f.directory, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'protected baseline']);
  const baseCommit = execFileSync('git', ['-C', f.directory, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const profileRef = 'cap.profile.json';
  const profile = { checks: { probe: { command: process.execPath, args: ['-e', 'process.exit(0)'], timeout_ms: 30_000 } } };
  writeFileSync(path.join(f.root, profileRef), JSON.stringify(profile));
  const { attempt } = prepare(f.root, { taskId: 'TASK-001', key: 'one', directory: f.directory, parentID: 'ses_p', profiles: f.profiles,
    engineeringProfile: profileRef });
  f.store.update((r) => { r.attempts.one.workspace.commit = baseCommit; });
  reconcile(f.root, 'TASK-001', 'one', { id: attempt.sessionID, outcome: 'succeeded' });
  const approvedDefinition = recordVerificationDefinition(f.task, profile);
  const protectedSnapshot = recordProtectedVerificationPaths(f.directory, baseCommit, ['verification.test.js']);
  f.store.update((r) => { r.attempts.one.verificationIntegrity = { approvedDefinition, protectedSnapshot }; });
  const input = { taskId: 'TASK-001', key: 'one', operation: 'check', checkId: 'probe', profileRef };
  const evidenceDir = path.join(f.root, 'execution-history/opencode/TASK-001/operations');
  const before = () => {
    try { return readdirSync(evidenceDir).length; } catch { return 0; }
  };
  const evidenceBefore = before();
  writeFileSync(path.join(f.root, profileRef), JSON.stringify({ ...profile,
    checks: { probe: { ...profile.checks.probe, args: ['-e', 'process.exit(7)'] } } }));
  await assert.rejects(runAttemptEngineering(f.root, input), /VERIFICATION_INTEGRITY/);
  assert.equal(before(), evidenceBefore, 'tampered configured command must not create operation evidence');
  writeFileSync(path.join(f.root, profileRef), JSON.stringify(profile));
  writeFileSync(path.join(f.directory, 'verification.test.js'), 'tampered\\n');
  await assert.rejects(runAttemptEngineering(f.root, input), /VERIFICATION_INTEGRITY.*verification\.test\.js/);
  assert.equal(before(), evidenceBefore, 'tampered protected file must not create operation evidence');
  writeFileSync(path.join(f.directory, 'verification.test.js'), 'baseline\\n');
  const { binding, operation } = await runAttemptEngineering(f.root, input);
  assert.equal(operation.status, 'succeeded');
  assert.equal(operation.domain_ok, true);
  assert.equal(binding.verification_integrity.definition_digest, approvedDefinition.digest);
  assert.equal(binding.verification_integrity.protected_digest, protectedSnapshot.digest);
  assert.equal(readdirSync(evidenceDir).filter((name) => name.endsWith('.json')).length, 1);
});

test('engineering runs bound to the current attempt with ledger provenance', async (t) => {
  const f = fixture(t);
  f.approve();
  const { attempt } = prepare(f.root, { taskId: 'TASK-001', key: 'one', directory: f.directory, parentID: 'ses_p', profiles: f.profiles,
    engineeringProfile: 'cap.profile.json' });
  writeFileSync(path.join(f.root, 'cap.profile.json'), JSON.stringify({
    worktree: f.directory,
    checks: { probe: { command: process.execPath, args: ['-e', 'process.exit(3)'], timeout_ms: 30_000 } },
  }));
  const input = { taskId: 'TASK-001', key: 'one', operation: 'check', checkId: 'probe', profileRef: 'cap.profile.json' };
  await assert.rejects(runAttemptEngineering(f.root, input), /completed executor/);
  reconcile(f.root, 'TASK-001', 'one', { id: attempt.sessionID, outcome: 'succeeded' });
  const { binding, operation } = await runAttemptEngineering(f.root,
    input);
  assert.equal(binding.attempt_id, attempt.id);
  assert.equal(binding.task_revision, attempt.taskRevision);
  assert.equal(binding.workspace, attempt.workspace.directory);
  assert.equal(operation.status, 'succeeded'); // transport ok…
  assert.equal(operation.domain_ok, false);    // …domain check failed (exit 3)
  assert.equal(operation.attempt_id, attempt.id);
  assert.deepEqual(f.store.read().attempts.one.engineering, [binding]);
  const stale = { passed: true, path: 'execution-history/stale.json', hash: digest('{}') };
  writeFileSync(path.join(f.root, stale.path), '{}');
  assert.throws(() => accept(f.root, 'TASK-001', {
    attemptId: attempt.id, outputRevision: binding.output_revision,
    criteria: { 'AC-1': stale }, checks: { 'test command': stale },
  }), /Current managed operation required/);
});
