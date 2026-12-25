import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { digest, ledger, readLocal, relativeFile, requireGate, taskPackage, withLock } from './artifacts.mjs';
import { attemptDeadline, selectProfile } from './allocation.mjs';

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

export function prepare(root, { taskId, key, profiles, directory, parentID, engineeringProfile }) {
  requireGate(/^[a-zA-Z0-9-]{1,80}$/.test(key), 'INVALID_ATTEMPT', key);
  const store = ledger(root, taskId);
  return withLock(path.join(root, 'execution-history', 'opencode', 'dispatch.lock'), () => store.update((record) => {
    const existing = Object.hasOwn(record.attempts, key) && record.attempts[key];
    if (existing) return { attempt: existing, duplicate: true };
    const { task, revision, prompt, references } = taskPackage(root, taskId);
    requireGate(record.approval?.revision === revision && ['ready', 'failed', 'cancelled'].includes(record.status),
      'TASK_NOT_APPROVED', taskId);
    const blocking = (task.dependencies ?? []).filter(({ relation }) => relation === 'blocks');
    const baseline = [];
    for (const dependency of blocking) {
      const accepted = ledger(root, dependency.task_id).read().acceptance;
      requireGate(accepted && accepted.taskRevision === taskPackage(root, dependency.task_id).revision,
        'DEPENDENCY_BLOCKED', dependency.task_id);
      const required = dependency.required_artifacts ?? [];
      requireGate(required.every((name) => accepted.output.files.some(({ file, hash }) =>
        `${task.repository}/${file}` === name && hash)), 'DEPENDENCY_BLOCKED', 'Missing required dependency output');
      requireGate(accepted.workspace === directory, 'DEPENDENCY_BLOCKED', 'Dependency outputs must be in the same worktree');
      baseline.push(...accepted.output.files.filter((entry) => !baseline.some(({ file }) => file === entry.file)));
    }
    const { profile, allocation } = selectProfile(task, profiles);
    const target = workspace(root, task, directory);
    requireGate(record.approval.directory === target.directory, 'WORKSPACE_CONFLICT', 'Unapproved worktree');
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

export function accept(root, taskId, packet) {
  return ledger(root, taskId).update((record) => {
    const { task, revision } = taskPackage(root, taskId);
    const attempt = record.attempts[record.current];
    requireGate(record.status === 'review' && attempt?.result?.status === 'succeeded' && attempt.taskRevision === revision,
      'EVIDENCE_INCOMPLETE', 'A current successful execution result is required');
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
    record.acceptance = { ...packet, output, taskRevision: revision, workspace: attempt.workspace.directory, at: new Date().toISOString() };
    record.status = 'done';
    return record.acceptance;
  });
}

export function executorPermissions(files) {
  return [...reviewPermissions, ...files.map((file) => allow('edit', file))];
}
