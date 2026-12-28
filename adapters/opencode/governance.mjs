import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { digest, dispatchLock, ledger, readLocal, relativeFile, requireGate, taskPackage } from './artifacts.mjs';
import { attemptDeadline, selectProfile } from './allocation.mjs';
import { awaitsPlanApproval, taskPlan } from './planning.mjs';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 10_000 }).trimEnd();
const denyAll = { action: '*', resource: '*', effect: 'deny' };
export const readActions = ['read', 'glob', 'grep'];
const allow = (action, resource = '*') => ({ action, resource, effect: 'allow' });
export const reviewPermissions = [denyAll, ...readActions.map((action) => allow(action))];

export function workspace(root, task, directory) {
  requireGate(task.execution.workspace?.isolation === 'git-worktree', 'CAPABILITY_UNAVAILABLE', 'Only linked Git worktrees are supported');
  const source = realpathSync.native(relativeFile(root, task.repository));
  const target = realpathSync.native(directory);
  const topLevel = realpathSync.native(git(target, 'rev-parse', '--show-toplevel'));
  const common = (cwd) => realpathSync.native(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  requireGate(path.relative(target, source) !== '' && path.relative(topLevel, target) === '' &&
    path.relative(common(source), common(target)) === '' &&
    lstatSync(path.join(target, '.git')).isFile(), 'WORKSPACE_CONFLICT', 'Expected a linked worktree of the task repository');
  const files = (task.execution.workspace.write_scope ?? []).map((name) => {
    const prefix = `${task.repository}/`;
    requireGate(name.startsWith(prefix), 'WORKSPACE_CONFLICT', `Use repository-prefixed write scope: ${name}`);
    const relative = name.slice(prefix.length);
    relativeFile(target, relative);
    let current = target;
    for (const segment of relative.split('/')) {
      current = path.join(current, segment);
      requireGate(!segment.startsWith('.') && !lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink(),
        'WORKSPACE_CONFLICT', `Unsafe write scope: ${name}`);
    }
    return relative;
  });
  requireGate(files.length && new Set(files).size === files.length, 'WORKSPACE_CONFLICT', 'Specify distinct writable file paths');
  return { directory: target, files, commit: git(target, 'rev-parse', 'HEAD') };
}

export function snapshot(root, task, attempt, initial = false) {
  const current = workspace(root, task, attempt.workspace.directory);
  requireGate(current.commit === attempt.workspace.commit, 'WORKSPACE_CONFLICT', 'Base commit changed');
  const changed = [...new Set([...git(current.directory, 'diff', '--name-only', '--no-renames', '-z', 'HEAD', '--').split('\0'),
    ...git(current.directory, 'ls-files', '--others', '--exclude-standard', '-z').split('\0')].filter(Boolean))].sort();
  const known = new Set([...(initial ? [] : current.files), ...attempt.baseline.map(({ file }) => file)]);
  requireGate(changed.every((file) => known.has(file)), 'POLICY_DENIED', 'Worktree contains unapproved changes');
  const files = changed.map((file) => {
    const absolute = relativeFile(current.directory, file);
    const stat = lstatSync(absolute, { throwIfNoEntry: false });
    requireGate(!stat || (stat.isFile() && !stat.isSymbolicLink()), 'POLICY_DENIED', `Unexpected output: ${file}`);
    const hash = stat ? digest(readLocal(current.directory, file, 2_000_000)) : null;
    return { file, hash };
  });
  for (const before of attempt.baseline) {
    requireGate(files.some(({ file, hash }) => file === before.file && hash === before.hash),
      'POLICY_DENIED', `Dependency output changed: ${before.file}`);
  }
  return { files, revision: digest(JSON.stringify([current.commit, files])) };
}

export function taskAuthorization(root, id, record) {
  const plan = taskPlan(root, id);
  const approval = plan ? (plan.grant.automatic ? plan.grant :
    record.approval?.plan_id === plan.id ? record.approval : null) : record.approval;
  const status = plan?.grant.automatic && record.status === 'draft' ? 'ready' : record.status;
  return { approval, status, plan };
}

export function approveTask(root, id, directory, reference) {
  requireGate(reference?.trim(), 'POLICY_DENIED', 'Supply the human approval reference');
  return dispatchLock(root, () => ledger(root, id).update((record) => {
    requireGate(['draft', 'ready', 'failed', 'cancelled'].includes(record.status), 'POLICY_DENIED', record.status);
    const { task, revision } = taskPackage(root, id);
    requireGate(['draft', 'ready'].includes(task.status), 'POLICY_DENIED', 'Use a draft or ready managed task');
    const plan = taskPlan(root, id);
    requireGate(!plan?.stale.length, 'PLAN_STALE', plan?.stale.join('; '));
    requireGate(plan || record.approval?.revision === revision || !awaitsPlanApproval(root, id, revision),
      'TASK_NOT_APPROVED', 'Approve the proposed plan first');
    const target = workspace(root, task, directory);
    requireGate(!plan || plan.grant.directory === target.directory, 'WORKSPACE_CONFLICT', 'Plan binds a different worktree');
    record.approval = { revision, directory: target.directory, reference, at: new Date().toISOString(),
      ...(plan ? { plan_id: plan.id } : {}) };
    record.status = 'ready';
    return record.approval;
  }));
}

export function dependencyBaseline(root, task, directory) {
  const baseline = [];
  for (const dependency of (task.dependencies ?? []).filter(({ relation }) => relation === 'blocks')) {
    const id = dependency.task_id;
    const accepted = ledger(root, id).read().acceptance;
    requireGate(accepted && accepted.taskRevision === taskPackage(root, id).revision && !taskPlan(root, id)?.stale.length,
      'DEPENDENCY_BLOCKED', id);
    requireGate((dependency.required_artifacts ?? []).every((name) => accepted.output.files.some(({ file, hash }) =>
      `${task.repository}/${file}` === name && hash)), 'DEPENDENCY_BLOCKED', 'Missing required dependency output');
    requireGate(accepted.workspace === directory, 'DEPENDENCY_BLOCKED', 'Dependency outputs must be in the same worktree');
    baseline.push(...accepted.output.files.filter((entry) => !baseline.some(({ file }) => file === entry.file)));
  }
  return baseline;
}

export function prepare(root, { taskId, key, profiles, directory, parentID, engineeringProfile }) {
  requireGate(/^[a-zA-Z0-9-]{1,80}$/.test(key), 'INVALID_ATTEMPT', key);
  const store = ledger(root, taskId);
  return dispatchLock(root, () => store.update((record) => {
    const existing = Object.hasOwn(record.attempts, key) && record.attempts[key];
    if (existing) return { attempt: existing, duplicate: true };
    const { task, revision, prompt, references } = taskPackage(root, taskId);
    const { approval, status, plan } = taskAuthorization(root, taskId, record);
    requireGate(!plan?.stale.length, 'PLAN_STALE', plan?.stale.join('; '));
    requireGate(approval?.revision === revision && ['ready', 'failed', 'cancelled'].includes(status),
      'TASK_NOT_APPROVED', taskId);
    const target = workspace(root, task, directory);
    requireGate(approval.directory === target.directory, 'WORKSPACE_CONFLICT', 'Unapproved worktree');
    const baseline = dependencyBaseline(root, task, target.directory);
    const { profile, allocation } = selectProfile(task, profiles);
    for (const file of readdirSync(path.join(root, 'execution-history', 'opencode'))) {
      if (!/^TASK-[0-9]+\.json$/.test(file) || file === `${taskId}.json`) continue;
      const other = ledger(root, file.slice(0, -5)).read();
      requireGate(!['in_progress', 'review'].includes(other.status) || other.attempts[other.current]?.workspace.directory !== target.directory,
        'WORKSPACE_CONFLICT', 'Another attempt is using this worktree');
    }
    const attempt = {
      id: randomUUID(), sessionID: `ses_${randomUUID().replaceAll('-', '')}`, parentID,
      key, profile: profile.id, allocation, deadline_at: attemptDeadline(task, profile),
      model: { requested: profile.model ?? null, variant: allocation.resolved_variant },
      ...(engineeringProfile ? { engineeringProfile } : {}),
      taskRevision: revision, context: references, workspace: target, baseline,
      ...(plan ? { plan_id: plan.id } : {}),
      status: 'reserved', started_at: new Date().toISOString(),
    };
    snapshot(root, task, attempt, true);
    record.attempts[key] = attempt;
    record.current = key;
    record.status = 'in_progress';
    return { attempt, prompt, profile, duplicate: false };
  }));
}

export function reconcile(root, taskId, key, session) {
  return ledger(root, taskId).update((record) => {
    const attempt = Object.hasOwn(record.attempts, key) && record.attempts[key];
    requireGate(attempt && attempt.sessionID === session.id, 'INVALID_ATTEMPT', key);
    if (!['reserved', 'running', 'unknown'].includes(attempt.status)) return attempt;
    if (!session.outcome || session.time?.busy != null && session.time.busy > (session.time.idle ?? 0)) return attempt;
    const expired = attempt.deadline_at && (session.time?.idle ?? Date.parse(attempt.timed_out_at)) > Date.parse(attempt.deadline_at);
    attempt.status = session.outcome === 'interrupted' ? 'cancelled' : expired ? 'failed' : session.outcome;
    if (session.model) attempt.actualModel = session.model;
    attempt.result = {
      schema_version: '1.0', task_id: taskId, attempt_id: attempt.id,
      runtime_run_id: session.id, executor_profile: attempt.profile,
      status: attempt.status, summary: `OpenCode session ${session.outcome}${expired ? ' after the attempt deadline' : ''}`,
      outputs: [], verification: { status: 'not-run' },
      context_hash: attempt.taskRevision, started_at: attempt.started_at, finished_at: new Date().toISOString(),
    };
    record.status = attempt.status === 'succeeded' ? 'review' : attempt.status;
    return attempt;
  });
}

export function approveAttemptDrift(root, taskId, token, reference) {
  requireGate(reference?.trim(), 'POLICY_DENIED', 'Supply the human drift approval reference');
  return dispatchLock(root, () => ledger(root, taskId).update((record) => {
    const plan = taskPlan(root, taskId);
    const attempt = record.attempts[record.current];
    requireGate(record.status === 'review' && attempt?.result?.status === 'succeeded' &&
      plan?.drift_token && plan.drift_token === token && attempt.plan_id === plan.id &&
      attempt.taskRevision === taskPackage(root, taskId).revision,
    'PLAN_STALE', 'Expected a successful attempt with unchanged Task scope and the current plan drift token');
    const approval = { token, reference, reasons: plan.stale, at: new Date().toISOString() };
    (attempt.drift_approvals ??= []).push(approval);
    return approval;
  }));
}

export function accept(root, taskId, packet) {
  return dispatchLock(root, () => ledger(root, taskId).update((record) => {
    const { task, revision } = taskPackage(root, taskId);
    const attempt = record.attempts[record.current];
    requireGate(record.status === 'review' && attempt?.result?.status === 'succeeded' && attempt.taskRevision === revision,
      'EVIDENCE_INCOMPLETE', 'A current successful execution result is required');
    const plan = taskPlan(root, taskId);
    requireGate(attempt.plan_id === plan?.id, 'EVIDENCE_INCOMPLETE', 'Attempt plan binding changed');
    if (plan?.stale.length) {
      requireGate(attempt.drift_approvals?.at(-1)?.token === plan.drift_token, 'PLAN_STALE',
        `Operator drift approval required (${plan.drift_token}): ${plan.stale.join('; ')}`);
    }
    const output = snapshot(root, task, attempt);
    requireGate(packet.attemptId === attempt.id && packet.outputRevision === output.revision,
      'EVIDENCE_INCOMPLETE', 'Evidence must match current attempt and output');
    const evidence = (entry, label) => {
      requireGate(entry?.passed === true && typeof entry.path === 'string' && entry.path.startsWith('execution-history/'),
        'EVIDENCE_INCOMPLETE', label);
      requireGate(digest(readLocal(root, entry.path, 2_000_000)) === entry.hash, 'EVIDENCE_INCOMPLETE', label);
      return entry.path;
    };
    const criteria = task.acceptance_criteria.map(({ id }) => evidence(packet.criteria?.[id], id));
    const checks = [...task.verification.required ?? [], ...task.verification.conditional ?? []].map((id) => {
      const entry = packet.checks?.[id];
      const file = evidence(entry, id);
      if (attempt.engineeringProfile) {
        const latest = (attempt.engineering ?? []).findLast((operation) => operation.check === id &&
          operation.output_revision === output.revision);
        requireGate(latest?.passed && latest.path === file && latest.hash === entry.hash,
          'EVIDENCE_INCOMPLETE', `Current managed operation required: ${id}`);
      }
      return file;
    });
    requireGate(attempt.review?.status === 'succeeded' && packet.review?.sessionID === attempt.review.sessionID &&
      attempt.review.outputRevision === output.revision, 'EVIDENCE_INCOMPLETE', 'Independent review required');
    const review = evidence(packet.review, 'Independent review');
    requireGate(packet.approval?.trim(), 'EVIDENCE_INCOMPLETE', 'Human acceptance approval required');
    attempt.result.verification = { status: 'passed', evidence: [...new Set([...criteria, ...checks, review])] };
    record.acceptance = { ...packet, output, taskRevision: revision, workspace: attempt.workspace.directory, at: new Date().toISOString(),
      ...(plan ? { plan_id: plan.id, plan_drift_reasons: plan.stale } : {}) };
    record.status = 'done';
    return record.acceptance;
  }));
}

const gitRun = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 30_000 }).trim();
const deliveryRecord = (root, taskId) => {
  const record = ledger(root, taskId).read();
  requireGate(record.status === 'done', 'POLICY_DENIED', 'Task must be accepted (status done) before delivery');
  const attempt = record.attempts?.[record.current];
  const worktree = attempt?.workspace?.directory;
  requireGate(typeof worktree === 'string' && worktree, 'INVALID_ATTEMPT', taskId);
  requireGate(!record.activeAttempt && !['reserved', 'running', 'unknown'].includes(attempt.status), 'POLICY_DENIED', 'An attempt is active');
  const registered = realpathSync.native(worktree);
  requireGate(realpathSync.native(gitRun(registered, 'rev-parse', '--show-toplevel')) === registered,
    'WORKSPACE_CONFLICT', 'Registered worktree path mismatch');
  gitRun(registered, 'rev-parse', '--git-dir');
  const accepted = record.acceptance?.output;
  requireGate(accepted?.revision && Array.isArray(accepted.files) && accepted.files.length > 0 &&
    accepted.revision === digest(JSON.stringify([attempt.workspace.commit, accepted.files])),
    'POLICY_DENIED', 'Accepted output revision is missing or invalid');
  const base = gitRun(registered, 'rev-parse', '--verify', `${attempt.workspace.commit}^{commit}`);
  requireGate(spawnSync('git', ['merge-base', '--is-ancestor', base, 'HEAD'], { cwd: registered }).status === 0,
    'POLICY_DENIED', 'Accepted base commit is not an ancestor of HEAD');
  const currentFiles = accepted.files.map(({ file }) => ({ file, hash: digest(readLocal(registered, file, 2_000_000)) }));
  requireGate(JSON.stringify(currentFiles) === JSON.stringify(accepted.files), 'POLICY_DENIED', 'Accepted output content changed');
  if (!record.delivery?.commit) {
    const changed = [...new Set([...gitRun(registered, 'diff', '--name-only', '--no-renames', '-z', 'HEAD', '--').split('\0'),
      ...gitRun(registered, 'ls-files', '--others', '--exclude-standard', '-z').split('\0')].filter(Boolean))].sort();
    requireGate(JSON.stringify(changed) === JSON.stringify(accepted.files.map(({ file }) => file).sort()), 'POLICY_DENIED', 'Worktree no longer matches accepted output');
  }
  return { record, attempt, worktree: registered };
};

const safeRef = (value) => typeof value === 'string' && /^[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(value) &&
  !value.includes('..') && !value.endsWith('/') && !value.startsWith('/') && !value.includes('//') && !value.endsWith('.lock') && !value.endsWith('.') && !value.split('/').some((part) => part.startsWith('.'));
const validRef = (cwd, value) => safeRef(value) && spawnSync('git', ['check-ref-format', `refs/heads/${value}`], { cwd, encoding: 'utf8' }).status === 0;

export function deliverCommit(root, taskId, { message, paths } = {}) {
  const { worktree } = deliveryRecord(root, taskId);
  requireGate(typeof message === 'string' && message.trim() && !/[\r\n\0]/.test(message), 'INVALID_PACKET', 'Commit message must be nonblank single-line text');
  if (paths !== undefined) requireGate(Array.isArray(paths) && paths.length > 0 && paths.every((file) => typeof file === 'string' && file.trim() && !/^(?:[a-zA-Z]:|[\\/])/.test(file) && !file.includes('\\\\') && !file.split('/').includes('..') && !/[\\0\\r\\n*?\\[\\]]/.test(file) && !file.startsWith(':')), 'INVALID_PACKET', 'Commit paths must be literal relative paths');
  const selected = paths === undefined ? null : new Set(paths);
  const stagedBefore = new Set(gitRun(worktree, 'diff', '--cached', '--name-only').split(/\\r?\\n/).filter(Boolean));
  requireGate(!selected || [...stagedBefore].every((file) => selected.has(file)), 'POLICY_DENIED', 'Unexpected pre-staged files outside paths');
  const dirty = new Set([...gitRun(worktree, 'status', '--porcelain', '-uall').split(/\\r?\\n/).filter(Boolean).map((line) => line.slice(3).replace(/^.* -> /, ''))]);
  gitRun(worktree, 'add', ...(selected ? ['--', ...selected] : ['-A']));
  const staged = new Set(gitRun(worktree, 'diff', '--cached', '--name-only').split(/\\r?\\n/).filter(Boolean));
  requireGate(staged.size > 0, 'POLICY_DENIED', 'no changes to commit');
  requireGate([...staged].every((file) => !selected || selected.has(file)) && (selected || JSON.stringify([...staged].sort()) === JSON.stringify([...dirty].sort())), 'POLICY_DENIED', 'Staged files differ from expected delivery set');
  gitRun(worktree, '-c', 'user.name=Framework Operator', '-c', 'user.email=framework@localhost', 'commit', '-m', message);
  const commit = gitRun(worktree, 'rev-parse', 'HEAD'); const branch = gitRun(worktree, 'branch', '--show-current');
  ledger(root, taskId).update((record) => { record.delivery = { commit, branch: null, remote: null, state: 'committed' }; return record.delivery; });
  return { taskId, commit, branch, files: [...staged] };
}

export function deliverPush(root, taskId, { branch, remote = 'origin' } = {}) {
  const { worktree, record } = deliveryRecord(root, taskId);
  requireGate(validRef(worktree, branch), 'INVALID_PACKET', 'Unsafe branch');
  requireGate(typeof remote === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(remote) && gitRun(worktree, 'remote').split(/\\r?\\n/).includes(remote), 'INVALID_PACKET', 'Unsafe or unknown remote');
  requireGate(record.delivery?.commit && gitRun(worktree, 'rev-parse', 'HEAD') === record.delivery.commit, 'POLICY_DENIED', 'HEAD differs from delivered commit');
  requireGate(!gitRun(worktree, 'status', '--porcelain').length, 'POLICY_DENIED', 'Worktree must be clean before push');
  const commit = record.delivery.commit;
  gitRun(worktree, 'push', remote, `HEAD:refs/heads/${branch}`);
  ledger(root, taskId).update((r) => { r.delivery = { ...r.delivery, branch, remote, state: 'pushed' }; return r.delivery; });
  return { taskId, branch, remote, commit };
}

export function buildPrArgs({ branch, base, title, body, draft } = {}) {
  requireGate(safeRef(branch), 'INVALID_PACKET', 'Unsafe branch');
  requireGate(safeRef(base), 'INVALID_PACKET', 'Unsafe base ref');
  requireGate(typeof title === 'string' && title.trim() && !/[\r\n\0]/.test(title), 'INVALID_PACKET', 'PR title must be nonblank single-line text');
  requireGate(body === undefined || typeof body === 'string', 'INVALID_PACKET', 'PR body must be text');
  requireGate(draft === undefined || typeof draft === 'boolean', 'INVALID_PACKET', 'draft must be boolean');
  return ['pr', 'create', '--head', branch, '--base', base, '--title', title, '--body', body ?? '', ...(draft ? ['--draft'] : [])];
}

export function deliverPr(root, taskId, packet, opts = {}) {
  const { worktree } = deliveryRecord(root, taskId);
  const args = buildPrArgs(packet);
  const delivery = ledger(root, taskId).read().delivery;
  requireGate(delivery?.commit, 'POLICY_DENIED', 'A committed delivery is required');
  if (opts.dryRun) return { taskId, args, dryRun: true };
  requireGate(delivery.branch === packet.branch && delivery.remote, 'POLICY_DENIED', 'A pushed delivery is required');
  requireGate(gitRun(worktree, 'rev-parse', 'HEAD') === delivery.commit, 'POLICY_DENIED', 'HEAD differs from delivered commit');
  const refs = gitRun(worktree, 'ls-remote', delivery.remote, `refs/heads/${packet.branch}`);
  requireGate(refs.split(/\s+/)[0] === delivery.commit, 'POLICY_DENIED', 'Remote branch does not match delivered commit');
  const output = (opts.runner ?? ((argv) => execFileSync('gh', argv, { cwd: worktree, encoding: 'utf8', timeout: 30_000 })))(args);
  const url = String(output).trim();
  return { taskId, ...(url ? { url } : {}), args };
}

export function completionReport(root) {
  let files = [];
  try { files = readdirSync(path.join(root, 'execution-history', 'opencode')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const tasks = files.filter((file) => /^TASK-[0-9]+\.json$/.test(file)).sort().map((file) => {
    const id = file.slice(0, -5); const record = ledger(root, id).read();
    return { id, status: record.status, ...(record.attempts ? { attempts: Object.keys(record.attempts).length } : {}),
      ...(record.acceptance?.output?.revision ? { outputRevision: record.acceptance.output.revision } : {}) };
  });
  const counts = {}; for (const task of tasks) counts[task.status] = (counts[task.status] ?? 0) + 1;
  return { generated_from: 'ledger', counts, tasks };
}

export function executorPermissions(files) {
  return [...reviewPermissions, ...files.map((file) => allow('edit', file))];
}
