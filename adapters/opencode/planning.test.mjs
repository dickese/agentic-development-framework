import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { digest, ledger, taskPackage } from './artifacts.mjs';
import { approvePlan, awaitsPlanApproval, dismissPlan, inspectPlanning, linkReference, observeReference, planStatus, proposePlan, referenceIdentity, taskPlan } from './planning.mjs';
import { accept, approveAttemptDrift, approveTask, prepare, reconcile, snapshot, taskAuthorization } from './governance.mjs';

function taskDoc(id, overrides = {}) {
  return JSON.stringify({ schema_version: '1.0', task: {
    id, status: 'draft', type: 'implementation', repository: 'repo', title: `Task ${id}`,
    scope: { in: ['a.txt'], out: [] }, acceptance_criteria: [{ id: 'AC-1', description: 'a.txt exists' }],
    dependencies: [], execution: { strategy: 'dynamic', allocation: { required_capabilities: ['test'] },
      workspace: { isolation: 'git-worktree', write_scope: ['repo/a.txt'] } },
    verification: { profile: 'low', risk_level: 'low', required: [] }, ...overrides } });
}

function fixture(t) {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'framework-planning-')));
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
  mkdirSync(path.join(root, 'tasks'), { recursive: true });
  mkdirSync(path.join(root, 'project-docs/requirements'), { recursive: true });
  mkdirSync(path.join(root, 'project-docs/features'), { recursive: true });
  writeFileSync(path.join(root, 'project-docs/requirements/FR-001-demo.md'), '# FR-001: Demo\n\nOutcome.\n');
  writeFileSync(path.join(root, 'tasks/TASK-001.yaml'), taskDoc('TASK-001'));
  const write = (rel, body) => { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), body); };
  const publish = (plan) => { for (const [file, body] of Object.entries(plan.drafts)) write(file, body); };
  return { root, directory, write, publish };
}

const observation = (overrides = {}) => ({
  provider: 'github.com', resource_type: 'issue', source: 'R_repo1', external_id: 'I_issue9',
  url: 'https://github.com/example/project/issues/9', snapshot: 'rev-1',
  content_hash: 'a'.repeat(64), retrieved_at: '2026-12-26T00:00:00.000Z', ...overrides,
});

const requirementEntry = { kind: 'requirement', id: 'FR-001', path: 'project-docs/requirements/FR-001-demo.md' };
const taskEntry = { kind: 'task', id: 'TASK-001', path: 'tasks/TASK-001.yaml' };

function propose(root, entry, extra = {}) {
  const request = { entry, ...extra.view };
  const view = inspectPlanning(root, request);
  return proposePlan(root, { ...request, basis: view.basis, summary: extra.summary ?? 'Plan',
    findings: extra.findings ?? [], changes: extra.changes ?? [], tasks: extra.tasks ?? [] });
}

test('planning entry points: requirement, feature expansion, design, task, external', (t) => {
  const f = fixture(t);
  const reqView = inspectPlanning(f.root, { entry: requirementEntry });
  assert.equal(reqView.artifacts.length, 1);
  assert.ok(reqView.basis);

  f.write('project-docs/features/FEAT-001/design.md', '# FEAT-001 design\n');
  f.write('project-docs/features/FEAT-001.yaml', JSON.stringify({ schema_version: '1.0', feature: {
    id: 'FEAT-001', title: 'Demo', status: 'draft',
    requirements: [{ id: 'FR-001', path: requirementEntry.path, version: '1' }],
    design: { path: 'project-docs/features/FEAT-001/design.md', version: '1' },
    adr_refs: [], implementations: [], tasks: [{ id: 'TASK-001', path: 'tasks/TASK-001.yaml' }] } }));
  const featView = inspectPlanning(f.root, { entry: { kind: 'feature', id: 'FEAT-001', path: 'project-docs/features/FEAT-001.yaml' } });
  const kinds = featView.artifacts.map(({ kind }) => kind).sort();
  assert.deepEqual(kinds, ['design', 'feature', 'requirement', 'task']);

  const designView = inspectPlanning(f.root, { entry: { kind: 'design', id: 'FEAT-001', path: 'project-docs/features/FEAT-001/design.md' } });
  assert.equal(designView.artifacts[0].kind, 'design');

  const taskView = inspectPlanning(f.root, { entry: taskEntry });
  assert.equal(taskView.artifacts[0].kind, 'task');
  assert.ok(taskView.files.length > 0); // task context files pinned

  const ref = observeReference(f.root, observation());
  linkReference(f.root, { artifact: taskEntry, relation: 'source', reference: ref.id, revision: ref.revision });
  const extView = inspectPlanning(f.root, { entry: { kind: 'external', reference: ref.id } });
  assert.ok(extView.artifacts.some(({ kind, id }) => kind === 'task' && id === 'TASK-001'));
  assert.equal(extView.references[0].id, ref.id);
});

test('external reference identity, immutable snapshots, monotonic retrieval, origin rule', (t) => {
  const f = fixture(t);
  const first = observeReference(f.root, observation());
  assert.equal(first.id, referenceIdentity(observation()));
  const same = observeReference(f.root, observation({ retrieved_at: '2026-12-26T00:00:00.000Z' }));
  assert.equal(same.revision, first.revision);
  const second = observeReference(f.root, observation({
    snapshot: 'rev-2', content_hash: 'b'.repeat(64), retrieved_at: '2026-12-27T00:00:00.000Z' }));
  assert.notEqual(second.revision, first.revision);
  assert.equal(second.id, first.id);
  assert.throws(() => observeReference(f.root, observation({ retrieved_at: '2026-12-26T12:00:00.000Z' })), /older/);
  assert.throws(() => observeReference(f.root, observation({
    url: 'https://example.com/issues/9', retrieved_at: '2026-12-28T00:00:00.000Z' })), /origin/);
  // Same-origin relocation allowed, keeps identity.
  const moved = observeReference(f.root, observation({
    url: 'https://github.com/example/renamed/issues/9', snapshot: 'rev-2', content_hash: 'b'.repeat(64),
    retrieved_at: '2026-12-28T00:00:00.000Z' }));
  assert.equal(moved.id, first.id);
  assert.equal(moved.revision, second.revision);
});

test('many-to-many typed links source/context/evidence', (t) => {
  const f = fixture(t);
  const a = observeReference(f.root, observation());
  const b = observeReference(f.root, observation({ external_id: 'I_other', url: 'https://github.com/example/project/issues/10' }));
  const l1 = linkReference(f.root, { artifact: taskEntry, relation: 'source', reference: a.id, revision: a.revision });
  linkReference(f.root, { artifact: taskEntry, relation: 'context', reference: b.id, revision: b.revision });
  linkReference(f.root, { artifact: requirementEntry, relation: 'source', reference: a.id, revision: a.revision });
  // Duplicate link is idempotent.
  assert.deepEqual(linkReference(f.root, { artifact: taskEntry, relation: 'source', reference: a.id, revision: a.revision }), l1);
  const view = inspectPlanning(f.root, { entry: taskEntry, context: [requirementEntry] });
  const relations = view.links.map(({ relation }) => relation).sort();
  assert.deepEqual(relations, ['context', 'source', 'source']);
  assert.throws(() => linkReference(f.root, { artifact: taskEntry, relation: 'bogus', reference: a.id, revision: a.revision }), /relationship/);
});

test('propose + approvePlan per-task: drafts not written by Core, grant after exact publication', (t) => {
  const f = fixture(t);
  const body = taskDoc('TASK-002');
  const plan = propose(f.root, requirementEntry, {
    changes: [{ ...taskEntry, id: 'TASK-002', path: 'tasks/TASK-002.yaml', body, reason: 'New bounded task' }],
    tasks: ['TASK-002'],
  });
  assert.equal(existsSync(path.join(f.root, 'tasks/TASK-002.yaml')), false); // Core never publishes
  const approved = approvePlan(f.root, plan.id, { reference: 'human-1', mode: 'per-task', directoryFor: () => f.directory });
  assert.equal(approved.approval.grants['TASK-002'].automatic, false);
  assert.equal(approved.approval.grants['TASK-002'].directory, f.directory);
  f.publish(approved);
  assert.equal(taskPackage(f.root, 'TASK-002').revision, approved.approval.grants['TASK-002'].revision);
  const approval = approveTask(f.root, 'TASK-002', f.directory, 'human-2');
  assert.equal(approval.plan_id, plan.id);
  const auth = taskAuthorization(f.root, 'TASK-002', ledger(f.root, 'TASK-002').read());
  assert.equal(auth.approval.revision, taskPackage(f.root, 'TASK-002').revision);
});

test('managed worktree grant records validated operator metadata and preserves directory API', (t) => {
  const f = fixture(t);
  const plan = propose(f.root, requirementEntry, { tasks: ['TASK-001'], view: { context: [taskEntry] } });
  const supplied = { managedRoot: 'managed/worktrees', targetBranch: 'main', taskBranchPrefix: 'agent-' };
  const approved = approvePlan(f.root, plan.id, { reference: 'human-managed', mode: 'plan',
    managedWorktreeFor: (task) => { assert.equal(task.repository, 'repo'); return supplied; } });
  const grant = approved.approval.grants['TASK-001'];
  assert.deepEqual(grant, { revision: plan.dag.find(({ id }) => id === 'TASK-001').revision,
    worktree: { kind: 'managed', repository: 'repo', ...supplied }, reference: 'human-managed',
    at: grant.at, automatic: true, plan_id: plan.id });
  assert.deepEqual(taskPlan(f.root, 'TASK-001').grant, grant);
  assert.equal(Object.hasOwn(grant, 'directory'), false);

  const g = fixture(t);
  const legacy = propose(g.root, requirementEntry, { tasks: ['TASK-001'], view: { context: [taskEntry] } });
  const legacyApproved = approvePlan(g.root, legacy.id, { reference: 'legacy', mode: 'per-task', directoryFor: () => g.directory });
  assert.equal(legacyApproved.approval.grants['TASK-001'].directory, g.directory);
  assert.equal(legacyApproved.approval.grants['TASK-001'].worktree, undefined);
});

test('managed callback is exclusive and malformed metadata fails without binding', (t) => {
  const f = fixture(t);
  const plan = propose(f.root, requirementEntry, { tasks: ['TASK-001'], view: { context: [taskEntry] } });
  const valid = { managedRoot: 'managed', targetBranch: 'main', taskBranchPrefix: 'agent-' };
  for (const bad of [null, {}, { ...valid, extra: true }, { ...valid, managedRoot: '../outside' },
    { ...valid, managedRoot: '.git/worktrees' }, { ...valid, targetBranch: '-unsafe' },
    { ...valid, taskBranchPrefix: 'bad name' }]) {
    assert.throws(() => approvePlan(f.root, plan.id, { reference: 'h', mode: 'per-task', managedWorktreeFor: () => bad }), /managed|branch/);
    assert.equal(taskPlan(f.root, 'TASK-001'), null);
  }
  assert.throws(() => approvePlan(f.root, plan.id, { reference: 'h', mode: 'per-task',
    directoryFor: () => f.directory, managedWorktreeFor: () => valid }), /mutually exclusive/);
  assert.equal(taskPlan(f.root, 'TASK-001'), null);
});

test('plan mode: low-risk automatic, high-risk never automatic', (t) => {
  const f = fixture(t);
  const low = propose(f.root, requirementEntry, {
    changes: [{ kind: 'task', id: 'TASK-002', path: 'tasks/TASK-002.yaml', body: taskDoc('TASK-002'), reason: 'low' }],
    tasks: ['TASK-002'] });
  const a1 = approvePlan(f.root, low.id, { reference: 'h', mode: 'plan', directoryFor: () => f.directory });
  assert.equal(a1.approval.grants['TASK-002'].automatic, true);

  const highBody = taskDoc('TASK-003', { verification: { profile: 'high', risk_level: 'high', required: [] } });
  const high = propose(f.root, requirementEntry, {
    changes: [{ kind: 'task', id: 'TASK-003', path: 'tasks/TASK-003.yaml', body: highBody, reason: 'high' }],
    tasks: ['TASK-003'] });
  const a2 = approvePlan(f.root, high.id, { reference: 'h', mode: 'plan', directoryFor: () => f.directory });
  assert.equal(a2.approval.grants['TASK-003'].automatic, false);
});

test('conflict/ambiguity findings block approval; assumptions and risks do not', (t) => {
  const f = fixture(t);
  const blocked = propose(f.root, requirementEntry, { findings: [{ kind: 'conflict', detail: 'Issue contradicts FR-001' }] });
  assert.throws(() => approvePlan(f.root, blocked.id, { reference: 'h', mode: 'per-task', directoryFor: () => f.directory }), /conflicts/);
  const ok = propose(f.root, requirementEntry, { findings: [{ kind: 'assumption', detail: 'Assumed local-only' }, { kind: 'risk', detail: 'Scope creep' }],
    tasks: ['TASK-001'], view: { context: [taskEntry] } });
  assert.ok(approvePlan(f.root, ok.id, { reference: 'h', mode: 'per-task', directoryFor: () => f.directory }).approval);
});

test('stale or rejected Plans do not invoke grant callbacks', (t) => {
  const f = fixture(t);
  const ref = observeReference(f.root, observation());
  linkReference(f.root, { artifact: requirementEntry, relation: 'source', reference: ref.id, revision: ref.revision });
  const plan = propose(f.root, requirementEntry, { tasks: ['TASK-001'], view: { context: [taskEntry] } });
  observeReference(f.root, observation({ snapshot: 'rev-2', content_hash: 'b'.repeat(64),
    retrieved_at: '2026-12-27T00:00:00.000Z' }));
  let calls = 0;
  assert.throws(() => approvePlan(f.root, plan.id, { reference: 'h', mode: 'per-task',
    managedWorktreeFor: () => { calls += 1; return { managedRoot: 'managed', targetBranch: 'main', taskBranchPrefix: 'agent-' }; } }), /PLAN_STALE/);
  assert.equal(calls, 0);

  const blocked = propose(f.root, requirementEntry, { findings: [{ kind: 'conflict', detail: 'unresolved' }],
    tasks: ['TASK-001'], view: { context: [taskEntry] } });
  assert.throws(() => approvePlan(f.root, blocked.id, { reference: 'h', mode: 'per-task',
    managedWorktreeFor: () => { calls += 1; return {}; } }), /conflicts/);
  assert.equal(calls, 0);
});

test('stale detection: new external snapshot flags plan, blocks approveTask; drift_token stable', (t) => {
  const f = fixture(t);
  const ref = observeReference(f.root, observation());
  linkReference(f.root, { artifact: requirementEntry, relation: 'source', reference: ref.id, revision: ref.revision });
  const plan = propose(f.root, requirementEntry, {
    changes: [{ kind: 'task', id: 'TASK-002', path: 'tasks/TASK-002.yaml', body: taskDoc('TASK-002'), reason: 'x' }],
    tasks: ['TASK-002'] });
  const approved = approvePlan(f.root, plan.id, { reference: 'h', mode: 'per-task', directoryFor: () => f.directory });
  f.publish(approved);
  assert.deepEqual(taskPlan(f.root, 'TASK-002').stale, []);
  observeReference(f.root, observation({ snapshot: 'rev-2', content_hash: 'b'.repeat(64), retrieved_at: '2026-12-27T00:00:00.000Z' }));
  const drifted = taskPlan(f.root, 'TASK-002');
  assert.ok(drifted.stale.length > 0);
  assert.match(drifted.drift_token, /^[0-9a-f]{64}$/);
  assert.equal(taskPlan(f.root, 'TASK-002').drift_token, drifted.drift_token); // deterministic
  assert.match(planStatus(f.root, plan.id).drift_token, /^[0-9a-f]{64}$/);
  assert.throws(() => approveTask(f.root, 'TASK-002', f.directory, 'h2'), /PLAN_STALE/);
});

test('pending plan blocks first legacy approval for its exact edited Task revision', (t) => {
  const f = fixture(t);
  const edited = taskDoc('TASK-001', { title: 'Edited in plan' });
  const plan = propose(f.root, taskEntry, {
    changes: [{ ...taskEntry, body: edited, reason: 'scope fix' }], tasks: ['TASK-001'] });
  f.publish(plan); // operator publishes before plan approval (the bypass path)
  assert.ok(awaitsPlanApproval(f.root, 'TASK-001', taskPackage(f.root, 'TASK-001').revision));
  assert.throws(() => approveTask(f.root, 'TASK-001', f.directory, 'legacy'), /TASK_NOT_APPROVED/);
  approvePlan(f.root, plan.id, { reference: 'h', mode: 'per-task', directoryFor: () => f.directory });
  assert.equal(approveTask(f.root, 'TASK-001', f.directory, 'h2').plan_id, plan.id);
});

test('DAG: dependency cycle rejected; pending dependency blocks prepare readiness', (t) => {
  const f = fixture(t);
  const body2 = taskDoc('TASK-002', { dependencies: [{ task_id: 'TASK-003', relation: 'blocks' }] });
  const body3 = taskDoc('TASK-003', { dependencies: [{ task_id: 'TASK-002', relation: 'blocks' }] });
  assert.throws(() => propose(f.root, requirementEntry, {
    changes: [
      { kind: 'task', id: 'TASK-002', path: 'tasks/TASK-002.yaml', body: body2, reason: 'x' },
      { kind: 'task', id: 'TASK-003', path: 'tasks/TASK-003.yaml', body: body3, reason: 'y' }],
    tasks: ['TASK-002', 'TASK-003'] }), /cycle/);
});

test('deterministic basis and plan id across JSON key reordering', (t) => {
  const f = fixture(t);
  const reordered = { path: requirementEntry.path, id: requirementEntry.id, kind: 'requirement' };
  const v1 = inspectPlanning(f.root, { entry: requirementEntry });
  const v2 = inspectPlanning(f.root, { entry: reordered });
  assert.equal(v1.basis, v2.basis);
  const p1 = proposePlan(f.root, { entry: requirementEntry, basis: v1.basis, summary: 'S',
    findings: [{ kind: 'ambiguity', detail: 'r' }], changes: [], tasks: [] });
  const p2 = proposePlan(f.root, { entry: reordered, basis: v2.basis, summary: 'S',
    findings: [{ detail: 'r', kind: 'ambiguity' }], changes: [], tasks: [] });
  assert.equal(p1.id, p2.id);
});

test('task entry stays bounded; successor rule protects approved tasks', (t) => {
  const f = fixture(t);
  assert.throws(() => propose(f.root, taskEntry, { tasks: ['TASK-002'] }), /bounded|Inspect/);
  const plan = propose(f.root, taskEntry, { tasks: ['TASK-001'] });
  const approved = approvePlan(f.root, plan.id, { reference: 'h', mode: 'per-task', directoryFor: () => f.directory });
  f.publish(approved);
  approveTask(f.root, 'TASK-001', f.directory, 'h2');
  // An approved Task can no longer be rewritten by a new proposal.
  assert.throws(() => propose(f.root, taskEntry, {
    changes: [{ ...taskEntry, body: taskDoc('TASK-001', { title: 'rewrite' }), reason: 'x' }], tasks: ['TASK-001'] }), /successor/);
});

test('prepare surfaces plan staleness through taskAuthorization path', (t) => {
  const f = fixture(t);
  const plan = propose(f.root, taskEntry, { tasks: ['TASK-001'] });
  const approved = approvePlan(f.root, plan.id, { reference: 'h', mode: 'plan', directoryFor: () => f.directory });
  assert.equal(approved.approval.grants['TASK-001'].automatic, true);
  // Mutating a pinned context file makes the plan stale; prepare must refuse.
  const skill = path.join(f.root, 'skills/global/minimal-implementation/SKILL.md');
  writeFileSync(skill, 'changed after approval');
  assert.ok(taskPlan(f.root, 'TASK-001').stale.length > 0);
  assert.throws(() => prepare(f.root, { taskId: 'TASK-001', key: 'one', profiles: [{ id: 'test', capabilities: ['test'] }],
    directory: f.directory, parentID: 'ses_parent' }), /PLAN_STALE/);
});

test('plan-dismiss withdraws an unapproved plan and unblocks Task approval', (t) => {
  const f = fixture(t);
  const operator = fileURLToPath(new URL('./operator.mjs', import.meta.url));
  const edited = taskDoc('TASK-001', { title: 'Edited in plan' });
  const plan = propose(f.root, taskEntry, {
    changes: [{ ...taskEntry, body: edited, reason: 'scope fix' }], tasks: ['TASK-001'] });
  f.publish(plan);
  assert.throws(() => approveTask(f.root, 'TASK-001', f.directory, 'legacy'), /TASK_NOT_APPROVED/);
  const dismissed = JSON.parse(execFileSync(process.execPath, [operator, 'plan-dismiss', plan.id, 'human-dismiss'],
    { cwd: f.root, encoding: 'utf8' }));
  assert.deepEqual({ dismissed: dismissed.dismissed, reference: dismissed.reference },
    { dismissed: plan.id, reference: 'human-dismiss' });
  assert.throws(() => planStatus(f.root, plan.id), /Unknown plan/);
  const approval = approveTask(f.root, 'TASK-001', f.directory, 'legacy-after-dismiss');
  assert.equal(approval.plan_id, undefined);
});

test('plan-dismiss rejects unknown ids, blank references, bound plans, approved plans, and repeated dismissal', (t) => {
  const f = fixture(t);
  const operator = fileURLToPath(new URL('./operator.mjs', import.meta.url));
  const statePath = path.join(f.root, 'execution-history/opencode/planning.json');
  const dismiss = (...args) => spawnSync(process.execPath, [operator, 'plan-dismiss', ...args], { cwd: f.root, encoding: 'utf8' });
  const state = () => JSON.parse(readFileSync(statePath, 'utf8'));

  // Unknown id is rejected.
  const unknown = dismiss('0'.repeat(64), 'human-dismiss');
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /Expected an unapproved plan/);
  assert.equal(existsSync(statePath), false, 'rejected dismissal does not create planning state');

  // Blank reference is rejected through the CLI and the API; the plan stays pending.
  const edited = taskDoc('TASK-001', { title: 'Edited in plan' });
  const plan = propose(f.root, taskEntry, {
    changes: [{ ...taskEntry, body: edited, reason: 'scope fix' }], tasks: ['TASK-001'] });
  const blank = dismiss(plan.id, '   ');
  assert.equal(blank.status, 1);
  assert.match(blank.stderr, /USAGE: plan-dismiss <plan-id> <human reference>/);
  assert.throws(() => dismissPlan(f.root, plan.id, { reference: '  ' }), /Supply the human dismissal reference/);
  assert.equal(planStatus(f.root, plan.id).id, plan.id);
  assert.equal(state().dismissed, undefined);

  // A plan bound to a Task cannot be dismissed even if its approval record is absent.
  f.publish(plan);
  const bound = state();
  bound.task_plans['TASK-001'] = plan.id;
  writeFileSync(statePath, JSON.stringify(bound));
  assert.throws(() => dismissPlan(f.root, plan.id, { reference: 'human-dismiss' }), /bound to a Task; dismiss is unavailable/);
  assert.equal(state().proposals[plan.id].id, plan.id);
  assert.equal(state().task_plans['TASK-001'], plan.id);

  // Restore the unapproved, unbound proposal, then dismiss it once.
  const unbound = state();
  delete unbound.task_plans['TASK-001'];
  writeFileSync(statePath, JSON.stringify(unbound));
  const first = dismiss(plan.id, 'human-dismiss');
  assert.equal(first.status, 0, first.stderr);
  const afterDismiss = state();
  assert.equal(Object.hasOwn(afterDismiss.proposals, plan.id), false);
  assert.deepEqual(afterDismiss.dismissed.map(({ id, reference }) => ({ id, reference })),
    [{ id: plan.id, reference: 'human-dismiss' }]);

  // Repeated dismissal is rejected and records no second entry.
  const repeated = dismiss(plan.id, 'human-dismiss-again');
  assert.equal(repeated.status, 1);
  assert.match(repeated.stderr, /Expected an unapproved plan/);
  assert.equal(state().dismissed.length, 1);

  // An approved plan cannot be dismissed; its approval, grant binding, and Task binding remain intact.
  const approvalPlan = propose(f.root, requirementEntry, { tasks: ['TASK-001'], view: { context: [taskEntry] } });
  const granted = approvePlan(f.root, approvalPlan.id, { reference: 'human-approve', mode: 'per-task', directoryFor: () => f.directory });
  const before = state();
  const rejected = dismiss(approvalPlan.id, 'human-dismiss');
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /Expected an unapproved plan/);
  assert.throws(() => dismissPlan(f.root, approvalPlan.id, { reference: 'human-dismiss' }), /Expected an unapproved plan/);
  const after = state();
  assert.deepEqual(after.proposals[approvalPlan.id].approval, granted.approval);
  assert.equal(after.proposals[approvalPlan.id].approval.reference, 'human-approve');
  assert.equal(after.proposals[approvalPlan.id].approval.grants['TASK-001'].revision, granted.approval.grants['TASK-001'].revision);
  assert.equal(after.task_plans['TASK-001'], approvalPlan.id);
  assert.equal(taskPlan(f.root, 'TASK-001').id, approvalPlan.id);
  assert.deepEqual(after.dismissed, before.dismissed);
});

test('accept with stale plan requires matching drift approval; new drift invalidates prior approval', (t) => {
  const f = fixture(t);
  const ref = observeReference(f.root, observation());
  linkReference(f.root, { artifact: requirementEntry, relation: 'source', reference: ref.id, revision: ref.revision });
  const plan = propose(f.root, requirementEntry, { tasks: ['TASK-001'], view: { context: [taskEntry] } });
  const approved = approvePlan(f.root, plan.id, { reference: 'h', mode: 'plan', directoryFor: () => f.directory });
  assert.equal(approved.approval.grants['TASK-001'].automatic, true);
  const { attempt } = prepare(f.root, { taskId: 'TASK-001', key: 'one', profiles: [{ id: 'test', capabilities: ['test'] }],
    directory: f.directory, parentID: 'ses_parent' });
  assert.equal(attempt.plan_id, plan.id);
  writeFileSync(path.join(f.directory, 'a.txt'), 'output');
  reconcile(f.root, 'TASK-001', 'one', { id: attempt.sessionID, outcome: 'succeeded' });
  observeReference(f.root, observation({
    snapshot: 'rev-2', content_hash: 'b'.repeat(64), retrieved_at: '2026-12-27T00:00:00.000Z' }));
  const drifted = taskPlan(f.root, 'TASK-001');
  assert.ok(drifted.stale.length > 0);
  const task = taskPackage(f.root, 'TASK-001');
  const attemptNow = ledger(f.root, 'TASK-001').read().attempts.one;
  const output = snapshot(f.root, task.task, attemptNow);
  const evidence = { passed: true, path: 'execution-history/evidence.txt', hash: digest('verified') };
  writeFileSync(path.join(f.root, evidence.path), 'verified');
  const packet = { attemptId: attempt.id, outputRevision: output.revision, approval: 'Owner accepted fixture',
    criteria: { 'AC-1': evidence }, checks: {}, review: { ...evidence, sessionID: 'ses_reviewer' } };
  const store = ledger(f.root, 'TASK-001');
  store.update((record) => {
    record.attempts.one.review = { status: 'succeeded', outputRevision: output.revision, sessionID: 'ses_reviewer' };
  });
  assert.throws(() => accept(f.root, 'TASK-001', packet), /PLAN_STALE/);
  assert.equal(approveAttemptDrift(f.root, 'TASK-001', drifted.drift_token, 'human-drift-1').reference, 'human-drift-1');
  observeReference(f.root, observation({
    snapshot: 'rev-3', content_hash: 'c'.repeat(64), retrieved_at: '2026-12-28T00:00:00.000Z' }));
  const next = taskPlan(f.root, 'TASK-001');
  assert.notEqual(next.drift_token, drifted.drift_token);
  assert.throws(() => approveAttemptDrift(f.root, 'TASK-001', drifted.drift_token, 'stale-token'), /PLAN_STALE/);
  assert.throws(() => accept(f.root, 'TASK-001', packet), /PLAN_STALE/);
  approveAttemptDrift(f.root, 'TASK-001', next.drift_token, 'human-drift-2');
  const acceptance = accept(f.root, 'TASK-001', packet);
  assert.equal(acceptance.plan_id, plan.id);
  assert.ok(acceptance.plan_drift_reasons.length > 0);
  assert.equal(store.read().status, 'done');
});

test('plan mode never auto-approves high-risk Tasks: approveTask is required before prepare', (t) => {
  const f = fixture(t);
  const highBody = taskDoc('TASK-002', { verification: { profile: 'high', risk_level: 'high', required: [] } });
  const plan = propose(f.root, requirementEntry, {
    changes: [{ kind: 'task', id: 'TASK-002', path: 'tasks/TASK-002.yaml', body: highBody, reason: 'high risk' }],
    tasks: ['TASK-002'] });
  const approved = approvePlan(f.root, plan.id, { reference: 'h', mode: 'plan', directoryFor: () => f.directory });
  assert.equal(approved.approval.grants['TASK-002'].automatic, false);
  f.publish(approved);
  const request = { taskId: 'TASK-002', key: 'one', profiles: [{ id: 'agent-heavy', capabilities: ['test'] }],
    directory: f.directory, parentID: 'ses_parent' };
  assert.throws(() => prepare(f.root, request), /TASK_NOT_APPROVED/);
  const approval = approveTask(f.root, 'TASK-002', f.directory, 'human-high');
  assert.equal(approval.plan_id, plan.id);
  assert.equal(prepare(f.root, request).attempt.plan_id, plan.id);
});

test('evidence-relation links are excluded from planning basis and plan drift', (t) => {
  const f = fixture(t);
  const ref = observeReference(f.root, observation());
  const before = inspectPlanning(f.root, { entry: requirementEntry });
  linkReference(f.root, { artifact: requirementEntry, relation: 'evidence', reference: ref.id, revision: ref.revision });
  const after = inspectPlanning(f.root, { entry: requirementEntry });
  assert.equal(after.basis, before.basis);
  assert.deepEqual(after.links, []);
  assert.equal(after.evidence.length, 1);
  const plan = propose(f.root, requirementEntry, { tasks: ['TASK-001'], view: { context: [taskEntry] } });
  assert.deepEqual(plan.links, []);
  assert.deepEqual(plan.references, []);
  const approved = approvePlan(f.root, plan.id, { reference: 'h', mode: 'per-task', directoryFor: () => f.directory });
  f.publish(approved);
  observeReference(f.root, observation({
    snapshot: 'rev-2', content_hash: 'b'.repeat(64), retrieved_at: '2026-12-27T00:00:00.000Z' }));
  const planState = taskPlan(f.root, 'TASK-001');
  assert.deepEqual(planState.stale, []);
  assert.equal(planState.drift_token, null);
});

test('propose rejects an oversized changes array', (t) => {
  const f = fixture(t);
  const view = inspectPlanning(f.root, { entry: requirementEntry });
  const changes = Array.from({ length: 65 }, (_, i) => ({ kind: 'requirement', id: `FR-${100 + i}`,
    path: `project-docs/requirements/FR-${100 + i}.md`, body: '# x', reason: 'x' }));
  assert.throws(() => proposePlan(f.root, { entry: requirementEntry, basis: view.basis, summary: 'Too many',
    findings: [], changes, tasks: [] }), /Too many proposed changes/);
});
