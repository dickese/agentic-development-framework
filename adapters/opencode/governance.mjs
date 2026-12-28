import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { digest, dispatchLock, ledger, readLocal, relativeFile, requireGate, taskPackage } from './artifacts.mjs';
import { attemptDeadline, selectProfile } from './allocation.mjs';
import { awaitsPlanApproval, taskPlan } from './planning.mjs';
import { provisionWorktree, resolveManagedWorktree } from './worktree.mjs';
import { validateDependencyIntegration } from './dependency-integration.mjs';
import { recordProtectedVerificationPaths, recordVerificationDefinition, validateVerificationIntegrity } from './verification-integrity.mjs';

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
  if (attempt.managedWorktree) requireGate(git(current.directory, 'branch', '--show-current') === attempt.managedWorktree.branch,
    'WORKSPACE_CONFLICT', 'Managed worktree branch changed');
  const changed = [...new Set([...git(current.directory, 'diff', '--name-only', '--no-renames', '-z', 'HEAD', '--').split('\0'),
    ...git(current.directory, 'ls-files', '--others', '--exclude-standard', '-z').split('\0')].filter(Boolean))].sort();
  const known = new Set([...(initial ? [] : current.files), ...attempt.baseline.map(({ file }) => file)]);
  requireGate(changed.every((file) => known.has(file)), 'POLICY_DENIED', 'Worktree contains unapproved changes');
  const integrated = new Set((attempt.integratedDependencies ?? []).flatMap(({ files }) => files));
  requireGate(changed.every((file) => !integrated.has(file)), 'POLICY_DENIED', 'Integrated dependency output changed');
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
    let approvedWorkspace;
    if (plan?.grant.worktree) {
      requireGate(directory === undefined, 'WORKSPACE_CONFLICT', 'Managed Plan does not accept a worktree override');
      resolveManagedWorktree(root, task, plan.grant.worktree);
      approvedWorkspace = { worktree: plan.grant.worktree };
    } else {
      const target = workspace(root, task, directory);
      requireGate(!plan || plan.grant.directory === target.directory, 'WORKSPACE_CONFLICT', 'Plan binds a different worktree');
      approvedWorkspace = { directory: target.directory };
    }
    record.approval = { revision, ...approvedWorkspace, reference, at: new Date().toISOString(),
      ...(plan ? { plan_id: plan.id } : {}) };
    record.status = 'ready';
    return record.approval;
  }));
}

function dependencyContext(root, task, directory, managed) {
  const baseline = [];
  const integrated = [];
  for (const dependency of (task.dependencies ?? []).filter(({ relation }) => relation === 'blocks')) {
    const id = dependency.task_id;
    const { acceptance: accepted, delivery, status } = ledger(root, id).read();
    requireGate(accepted, 'DEPENDENCY_BLOCKED', id);
    const upstream = taskPackage(root, id);
    requireGate(accepted.taskRevision === upstream.revision && !taskPlan(root, id)?.stale.length,
      'DEPENDENCY_BLOCKED', id);
    requireGate((dependency.required_artifacts ?? []).every((name) => accepted.output.files.some(({ file, hash }) =>
      `${task.repository}/${file}` === name && hash)), 'DEPENDENCY_BLOCKED', 'Missing required dependency output');
    if (accepted.workspace === directory && !managed) {
      baseline.push(...accepted.output.files.filter((entry) => !baseline.some(({ file }) => file === entry.file)));
      continue;
    }
    requireGate(managed, 'DEPENDENCY_BLOCKED', 'Dependency outputs must be in the same worktree');
    const files = accepted.output.files.map(({ file }) => file);
    requireGate(status === 'done' && upstream.task.repository === task.repository &&
      delivery?.outputRevision === accepted.output.revision && files.length === Object.keys(delivery?.accepted ?? {}).length &&
      accepted.output.files.every(({ file, hash }) => Object.hasOwn(delivery?.accepted ?? {}, file) &&
        delivery.accepted[file]?.type === (hash === null ? 'absent' : 'blob')),
    'DEPENDENCY_BLOCKED', `Accepted dependency ${id} requires a certified delivery`);
    const proof = validateDependencyIntegration({ dependencyId: id, upstreamWorkspace: accepted.workspace,
      upstreamRepository: managed.repository, delivery, dependentWorkspace: managed.repository, dependentBase: managed.baseCommit });
    integrated.push({ ...proof, files });
  }
  return { baseline, integrated };
}

export function dependencyBaseline(root, task, directory, managed) {
  return dependencyContext(root, task, directory, managed).baseline;
}

export function prepare(root, { taskId, key, profiles, directory, parentID, engineeringProfile,
  verificationBindings, protectedVerificationPaths, expectedPlanId }) {
  requireGate(/^[a-zA-Z0-9-]{1,80}$/.test(key), 'INVALID_ATTEMPT', key);
  const store = ledger(root, taskId);
  return dispatchLock(root, () => {
    const record = store.read();
    const existing = Object.hasOwn(record.attempts, key) && record.attempts[key];
    requireGate(!existing?.managedWorktree || directory === undefined, 'WORKSPACE_CONFLICT', 'Managed Plan does not accept a worktree override');
    if (existing) return { attempt: existing, duplicate: true };
    const { task, revision, prompt, references } = taskPackage(root, taskId);
    const { approval, status, plan } = taskAuthorization(root, taskId, record);
    requireGate(!expectedPlanId || plan?.id === expectedPlanId, 'TASK_NOT_APPROVED', 'Task is not part of the requested Plan');
    requireGate(!plan?.stale.length, 'PLAN_STALE', plan?.stale.join('; '));
    requireGate(approval?.revision === revision && ['ready', 'failed', 'cancelled'].includes(status),
      'TASK_NOT_APPROVED', taskId);
    const managed = approval.worktree;
    requireGate(!managed || directory === undefined, 'WORKSPACE_CONFLICT', 'Managed Plan does not accept a worktree override');
    const repair = record.repair;
    requireGate(!managed || !record.current || repair, 'POLICY_DENIED', 'Managed retry requires operator repair authorization');
    requireGate(!repair || (repair.key === key && repair.taskRevision === revision), 'WORKSPACE_CONFLICT',
      'Use the newly authorized repair key');
    const pending = record.provisioning;
    requireGate(!pending || (managed && pending.key === key && pending.taskRevision === revision &&
      pending.planId === plan?.id), 'WORKSPACE_CONFLICT', 'Reconcile the pending worktree reservation first');
    const spec = managed ? pending?.spec ?? resolveManagedWorktree(root, task, managed) : null;
    let target = spec ? null : workspace(root, task, directory);
    requireGate(spec || approval.directory === target.directory, 'WORKSPACE_CONFLICT', 'Unapproved worktree');
    const { baseline, integrated } = dependencyContext(root, task, target?.directory, spec);
    const { profile, allocation } = selectProfile(task, profiles);
    let approvedDefinition;
    if (protectedVerificationPaths !== undefined) {
      requireGate(engineeringProfile && Array.isArray(protectedVerificationPaths) &&
        protectedVerificationPaths.every((file) => typeof file === 'string'), 'INVALID_CONFIG',
      'protectedVerificationPaths requires a trusted engineeringProfile and an array of paths');
      approvedDefinition = recordVerificationDefinition(task, JSON.parse(readLocal(root, engineeringProfile)), verificationBindings);
      requireGate(Object.values(approvedDefinition.definition.routes).every((routes) => routes.length), 'INVALID_CONFIG',
        'Every required verification check needs a configured engineering route');
    }
    const attemptId = pending?.attemptId ?? randomUUID();
    const taskBranch = spec ? `${spec.taskBranchPrefix ?? managed.taskBranchPrefix}/${taskId}/${attemptId}` : null;
    if (spec) {
      if (!pending) store.update((value) => {
        value.provisioning = { key, attemptId, taskRevision: revision, planId: plan?.id, spec };
      });
      const provisioned = provisionWorktree({ ...spec, taskId, attemptId, taskBranch });
      target = workspace(root, task, provisioned.path);
      requireGate(target.commit === spec.baseCommit, 'WORKSPACE_CONFLICT', 'Provisioned worktree base changed');
    }
    for (const file of readdirSync(path.join(root, 'execution-history', 'opencode'))) {
      if (!/^TASK-[0-9]+\.json$/.test(file) || file === `${taskId}.json`) continue;
      const other = ledger(root, file.slice(0, -5)).read();
      requireGate(!['in_progress', 'review'].includes(other.status) || other.attempts[other.current]?.workspace.directory !== target.directory,
        'WORKSPACE_CONFLICT', 'Another attempt is using this worktree');
    }
    const attempt = {
      id: attemptId, sessionID: `ses_${randomUUID().replaceAll('-', '')}`, parentID,
      key, profile: profile.id, allocation, deadline_at: attemptDeadline(task, profile),
      model: { requested: profile.model ?? null, variant: allocation.resolved_variant },
      ...(engineeringProfile ? { engineeringProfile } : {}),
      taskRevision: revision, context: references, workspace: target, baseline,
      ...(repair ? { repair } : {}),
      ...(spec ? { managedWorktree: { ...spec, branch: taskBranch },
        integratedDependencies: integrated } : {}),
      ...(plan ? { plan_id: plan.id } : {}),
      status: 'reserved', started_at: new Date().toISOString(),
    };
    snapshot(root, task, attempt, true);
    if (approvedDefinition) {
      const protectedSnapshot = recordProtectedVerificationPaths(target.directory, target.commit, protectedVerificationPaths);
      requireGate(protectedVerificationPaths.every((file) => Object.hasOwn(protectedSnapshot.files, file)),
        'INVALID_CONFIG', 'All configured protected verification paths must be tracked files in the approved base');
      attempt.verificationIntegrity = { approvedDefinition, protectedSnapshot };
      checkAttemptVerification(root, task, attempt);
    }
    return store.update((value) => {
      value.attempts[key] = attempt;
      value.current = key;
      value.status = 'in_progress';
      delete value.provisioning;
      delete value.repair;
      return { attempt, prompt: repair ? `${prompt}\n\nOperator-authorized repair after attempt ${repair.previousKey}: ${repair.reason}` : prompt,
        profile, duplicate: false };
    });
  });
}

export function authorizeRepair(root, taskId, { reference, reason } = {}) {
  requireGate(typeof reference === 'string' && reference.trim() && typeof reason === 'string' && reason.trim() &&
    reason.length <= 2_000, 'POLICY_DENIED', 'Supply a human repair approval reference and a bounded reason');
  return dispatchLock(root, () => ledger(root, taskId).update((record) => {
    const { task, revision } = taskPackage(root, taskId);
    const { approval, plan } = taskAuthorization(root, taskId, record);
    const previous = record.attempts[record.current];
    requireGate(approval?.worktree && approval.revision === revision && !plan?.stale.length &&
      previous?.taskRevision === revision && previous.plan_id === plan?.id && !record.provisioning && !record.repair,
    'POLICY_DENIED', 'Repair requires the same currently approved managed Task and Plan');
    let failed = ['failed', 'cancelled'].includes(record.status);
    if (record.status === 'review' && previous.status === 'succeeded' && previous.review?.status !== 'pending') {
      const output = snapshot(root, task, previous);
      const checks = new Set([...task.verification.required ?? [], ...task.verification.conditional ?? []]);
      failed = ['failed', 'cancelled', 'interrupted'].includes(previous.review?.status) || [...checks].some((check) =>
        previous.engineering?.findLast((run) => run.check === check && run.output_revision === output.revision)?.passed === false);
    }
    requireGate(failed, 'POLICY_DENIED', 'Repair requires a reconciled failure, cancellation or failed verification');
    const repair = { key: `repair-${randomUUID()}`, previousKey: record.current, taskRevision: revision,
      reference, reason, at: new Date().toISOString() };
    record.repair = repair;
    record.status = 'ready';
    return repair;
  }));
}

function checkAttemptVerification(root, task, attempt) {
  const { approvedDefinition, protectedSnapshot } = attempt.verificationIntegrity;
  return validateVerificationIntegrity({ task, profile: JSON.parse(readLocal(root, attempt.engineeringProfile)),
    verificationBindings: approvedDefinition.definition.verification_bindings, approvedDefinition, protectedSnapshot,
    worktree: attempt.workspace.directory, baseCommit: attempt.workspace.commit });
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
    const integrity = attempt.verificationIntegrity && checkAttemptVerification(root, task, attempt);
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
        if (integrity) requireGate(latest.attempt_id === attempt.id && latest.task_revision === revision &&
          latest.workspace === attempt.workspace.directory && latest.source_commit === attempt.workspace.commit &&
          latest.verification_integrity?.definition_digest === integrity.definition_digest &&
          latest.verification_integrity?.protected_digest === integrity.protected_digest,
        'EVIDENCE_INCOMPLETE', `Verification contract mismatch: ${id}`);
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
const gitBytes = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'buffer', timeout: 30_000 });
const gitNul = (cwd, ...args) => gitBytes(cwd, ...args).toString('utf8').split('\0').filter(Boolean);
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
  if (!record.delivery?.commit) requireGate(gitRun(registered, 'rev-parse', 'HEAD') === attempt.workspace.commit,
    'POLICY_DENIED', 'HEAD must exactly match the accepted attempt workspace commit before delivery');
  else requireGate(gitRun(registered, 'rev-parse', 'HEAD') === record.delivery.commit,
    'POLICY_DENIED', 'HEAD differs from delivered commit');
  const currentFiles = accepted.files.map(({ file, hash }) => {
    const absolute = relativeFile(registered, file);
    const stat = lstatSync(absolute, { throwIfNoEntry: false });
    requireGate(hash === null ? !stat : !!stat && stat.isFile() && !stat.isSymbolicLink(), 'POLICY_DENIED', `Accepted output representation changed: ${file}`);
    return { file, hash: hash === null ? null : digest(readLocal(registered, file, 2_000_000)) };
  });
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
const remoteRefSha = (cwd, url, ref) => {
  const rows = gitRun(cwd, 'ls-remote', '--', url, ref).split(/\r?\n/).filter(Boolean).map((line) => line.split(/\s+/));
  const exact = rows.filter((row) => row[1] === ref);
  return exact.length === 1 && /^[0-9a-f]{40,64}$/i.test(exact[0][0]) ? exact[0][0] : null;
};

function deliverCommitLocked(root, taskId, { message, paths } = {}) {
  if (paths !== undefined) requireGate(Array.isArray(paths) && paths.length > 0 && paths.every((file) => typeof file === 'string' && file.trim() && !/^(?:[a-zA-Z]:|[\\/])/.test(file) && !file.includes('\\') && !file.split('/').includes('..') && !/[\0\r\n*?\[\]]/.test(file) && !file.startsWith(':')), 'INVALID_PACKET', 'Commit paths must be literal relative paths');
  const { worktree, record } = deliveryRecord(root, taskId);
  if (record.delivery?.commit) {
    requireGate(gitRun(worktree, 'rev-parse', 'HEAD') === record.delivery.commit &&
      !gitRun(worktree, 'status', '--porcelain').length, 'POLICY_DENIED', 'Existing delivery is not in a safe verified state');
    return { taskId, commit: record.delivery.commit, branch: record.delivery.branchName ?? gitRun(worktree, 'branch', '--show-current'), files: record.delivery.files ?? record.acceptance.output.files.map(({ file }) => file) };
  }
  requireGate(typeof message === 'string' && message.trim() && !/[\r\n\0]/.test(message), 'INVALID_PACKET', 'Commit message must be nonblank single-line text');
  const expected = record.acceptance.output.files.map(({ file }) => file).sort();
  requireGate(!paths || JSON.stringify([...new Set(paths)].sort()) === JSON.stringify(expected), 'POLICY_DENIED', 'Commit paths must be exactly the accepted output set');
  requireGate(!gitRun(worktree, 'diff', '--cached', '--name-only'), 'POLICY_DENIED', 'Unexpected pre-staged files');
  const acceptedObjects = new Map();
  for (const { file, hash } of record.acceptance.output.files) {
    if (hash === null) continue;
    const [attributePath, attribute, filter] = gitNul(worktree, 'check-attr', '-z', 'filter', '--', file);
    requireGate(attributePath === file && attribute === 'filter' && ['unspecified', 'set', 'unset'].includes(filter),
      'POLICY_DENIED', `Custom Git clean filter is not allowed for accepted output: ${file}`);
    acceptedObjects.set(file, gitRun(worktree, 'hash-object', `--path=${file}`, '--', file));
  }
  gitRun(worktree, '--literal-pathspecs', 'add', '-A', '--', ...expected);
  const staged = gitNul(worktree, 'diff', '--cached', '--name-only', '--no-renames', '-z').sort();
  requireGate(JSON.stringify(staged) === JSON.stringify(expected), 'POLICY_DENIED', 'Staged files differ from exact accepted delivery set');
  const stagedTree = gitRun(worktree, 'write-tree');
  const acceptedTree = Object.create(null);
  for (const file of expected) {
    const row = gitNul(worktree, '--literal-pathspecs', 'ls-tree', '-z', stagedTree, '--', file)[0];
    if (!acceptedObjects.has(file)) {
      requireGate(!row, 'POLICY_DENIED', `Deleted path unexpectedly exists in staged tree: ${file}`);
      acceptedTree[file] = { type: 'absent' };
    } else {
      requireGate(!!row, 'POLICY_DENIED', `Missing path in staged tree: ${file}`);
      const meta = row.slice(0, row.indexOf('\t')).split(' ');
      requireGate(meta[1] === 'blob' && ['100644', '100755'].includes(meta[0]) && meta[2] === acceptedObjects.get(file),
        'POLICY_DENIED', `Staged content or representation differs from accepted output: ${file}`);
      acceptedTree[file] = { type: 'blob', mode: meta[0], object: meta[2] };
    }
  }
  deliveryRecord(root, taskId);
  const parent = gitRun(worktree, 'rev-parse', 'HEAD');
  const intent = { state: 'commit-intent', expected, message, parent, tree: stagedTree };
  ledger(root, taskId).update((r) => { requireGate(!r.delivery, 'POLICY_DENIED', 'Delivery already exists'); r.delivery = intent; return intent; });
  try { gitRun(worktree, '-c', 'user.name=Framework Operator', '-c', 'user.email=framework@localhost', 'commit', '-m', message); }
  catch (error) { throw new Error(`Commit outcome is ambiguous; delivery intent retained: ${error.message}`); }
  const commit = gitRun(worktree, 'rev-parse', 'HEAD'); const branchName = gitRun(worktree, 'branch', '--show-current');
  const parentsAfter = gitRun(worktree, 'rev-list', '--parents', '-n', '1', commit);
  const treeAfter = gitRun(worktree, 'rev-parse', `${commit}^{tree}`);
  requireGate(parentsAfter === `${commit} ${parent}` && treeAfter === stagedTree && gitRun(worktree, 'rev-parse', 'HEAD') === commit,
    'POLICY_DENIED', 'Commit does not match frozen staged parent and tree');
  ledger(root, taskId).update((r) => { requireGate(r.delivery?.state === 'commit-intent' && r.delivery.message === message && JSON.stringify(r.delivery.expected) === JSON.stringify(expected), 'POLICY_DENIED', 'Delivery intent changed'); r.delivery = { commit, tree: treeAfter, accepted: acceptedTree, outputRevision: r.acceptance.output.revision, branch: null, branchName, remote: null, state: 'committed', files: expected }; return r.delivery; });
  return { taskId, commit, branch: branchName, files: expected };
}

export function deliverCommit(root, taskId, packet) {
  return dispatchLock(root, () => deliverCommitLocked(root, taskId, packet));
}

function deliverPushLocked(root, taskId, { branch, remote = 'origin' } = {}) {
  const { worktree, record, attempt } = deliveryRecord(root, taskId);
  requireGate(validRef(worktree, branch), 'INVALID_PACKET', 'Unsafe branch');
  requireGate(typeof remote === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(remote) && gitRun(worktree, 'remote').split(/\r?\n/).includes(remote), 'INVALID_PACKET', 'Unsafe or unknown remote');
  requireGate(!attempt.managedWorktree || branch === attempt.managedWorktree.branch, 'POLICY_DENIED', 'Only the approved managed Task branch may be pushed');
  requireGate(!record.delivery?.branch || record.delivery.branch === branch, 'POLICY_DENIED', 'Push branch is already bound by the recorded delivery');
  requireGate(!record.delivery?.remote || record.delivery.remote === remote, 'POLICY_DENIED', 'Push remote is already bound by the recorded delivery');
  requireGate(record.delivery?.commit && gitRun(worktree, 'rev-parse', 'HEAD') === record.delivery.commit, 'POLICY_DENIED', 'HEAD differs from delivered commit');
  requireGate(!gitRun(worktree, 'status', '--porcelain').length, 'POLICY_DENIED', 'Worktree must be clean before push');
  const commit = record.delivery.commit;
  const url = pushRemoteUrl(worktree, remote);
  const destination = digest(url);
  requireGate(!record.delivery.destination || record.delivery.destination === destination, 'POLICY_DENIED', 'Push remote URL changed');
  const ref = `refs/heads/${branch}`;
  let observed = remoteRefSha(worktree, url, ref);
  requireGate(observed === null || observed === commit, 'POLICY_DENIED', 'Remote branch already points to another commit');
  if (!record.delivery.destination) ledger(root, taskId).update((r) => {
    r.delivery = { ...r.delivery, branch, remote, destination, state: 'push-intent' };
  });
  if (observed !== commit) {
    requireGate(!record.delivery.remoteSha, 'POLICY_DENIED', 'Previously observed remote branch changed');
    // An empty expected value is create-only: an existing ref cannot be updated.
    gitRun(worktree, 'push', '--no-follow-tags', `--force-with-lease=${ref}:`, '--', url, `${commit}:${ref}`);
    observed = remoteRefSha(worktree, url, ref);
  }
  requireGate(observed === commit, 'POLICY_DENIED', 'Remote ref SHA does not match delivered commit');
  ledger(root, taskId).update((r) => { r.delivery = { ...r.delivery, remoteSha: observed, state: 'pushed' }; });
  return { taskId, branch, remote, commit, remoteSha: observed };
}

export function deliverPush(root, taskId, packet) {
  return dispatchLock(root, () => deliverPushLocked(root, taskId, packet));
}

export function buildPrArgs({ branch, base, title, body, draft } = {}) {
  requireGate(safeRef(branch), 'INVALID_PACKET', 'Unsafe branch');
  requireGate(safeRef(base), 'INVALID_PACKET', 'Unsafe base ref');
  requireGate(typeof title === 'string' && title.trim() && !/[\r\n\0]/.test(title), 'INVALID_PACKET', 'PR title must be nonblank single-line text');
  requireGate(body === undefined || typeof body === 'string', 'INVALID_PACKET', 'PR body must be text');
  requireGate(draft === undefined || typeof draft === 'boolean', 'INVALID_PACKET', 'draft must be boolean');
  return ['pr', 'create', '--head', branch, '--base', base, '--title', title, '--body', body ?? '', ...(draft ? ['--draft'] : [])];
}

function pushRemoteUrl(worktree, remote) {
  const urls = gitRun(worktree, 'remote', 'get-url', '--push', '--all', remote).split(/\r?\n/).filter(Boolean);
  requireGate(urls.length === 1, 'POLICY_DENIED', 'Push remote must resolve to exactly one URL');
  return urls[0];
}

function githubRepository(url) {
  const match = url.match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i);
  requireGate(match && !match[1].includes('..') && !match[2].includes('..'), 'POLICY_DENIED', 'Push remote must be a supported github.com repository URL');
  return `${match[1]}/${match[2]}`;
}

function prIdentity(url, repo, number) {
  const match = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/pull\/([1-9][0-9]*)$/i.exec(url);
  if (!match || match[1].toLowerCase() !== repo.toLowerCase()) return null;
  const parsed = Number(match[2]);
  return Number.isSafeInteger(parsed) && (number === undefined || number === parsed) ? parsed : null;
}

function deliverPrLocked(root, taskId, packet, opts = {}) {
  const { worktree, attempt } = deliveryRecord(root, taskId);
  const args = buildPrArgs(packet);
  const delivery = ledger(root, taskId).read().delivery;
  requireGate(delivery?.commit, 'POLICY_DENIED', 'A committed delivery is required');
  if (opts.dryRun) return { taskId, args, dryRun: true };
  requireGate(!attempt.managedWorktree || packet.base === attempt.managedWorktree.targetBranch,
    'POLICY_DENIED', 'PR base must match the approved managed target branch');
  requireGate(delivery.branch === packet.branch && delivery.remote, 'POLICY_DENIED', 'A pushed delivery is required');
  requireGate(gitRun(worktree, 'rev-parse', 'HEAD') === delivery.commit, 'POLICY_DENIED', 'HEAD differs from delivered commit');
  const url = pushRemoteUrl(worktree, delivery.remote);
  requireGate(delivery.destination === digest(url), 'POLICY_DENIED', 'Push remote URL changed or was not certified');
  const refs = remoteRefSha(worktree, url, `refs/heads/${packet.branch}`);
  requireGate(refs === delivery.commit && delivery.remoteSha === refs, 'POLICY_DENIED', 'Remote branch does not match persisted pushed SHA');
  const injected = typeof opts.runner === 'function' && typeof opts.findExisting === 'function';
  const repo = injected && opts.repo ? opts.repo : githubRepository(url);
  requireGate(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) && !repo.includes('..'), 'POLICY_DENIED', 'Invalid GitHub repository identity');
  const repoArgs = ['--repo', repo];
  if (delivery.pr) {
    requireGate(delivery.pr.head === packet.branch && delivery.pr.base === packet.base && delivery.pr.remoteSha === refs && delivery.pr.repo === repo,
      'POLICY_DENIED', 'Persisted PR identity is immutable and does not match this request');
    return { taskId, url: delivery.pr.url, args, existing: true };
  }
  const identity = { head: packet.branch, base: packet.base, repo, remoteSha: refs };
  requireGate(!delivery.prIntent || JSON.stringify(delivery.prIntent) === JSON.stringify(identity),
    'POLICY_DENIED', 'Unresolved PR creation is bound to a different destination');
  const scopedArgs = [...args, ...repoArgs];
  const fields = 'number,url,headRefName,headRefOid,baseRefName,headRepository,headRepositoryOwner,state';
  const runner = opts.runner ?? ((argv) => execFileSync('gh', argv, { cwd: worktree, encoding: 'utf8', timeout: 30_000 }));
  const findExisting = opts.findExisting ?? (() => {
    const rows = JSON.parse(execFileSync('gh', ['pr', 'list', ...repoArgs, '--head', packet.branch, '--base', packet.base,
      '--state', 'all', '--json', fields], { cwd: worktree, encoding: 'utf8', timeout: 30_000 }));
    const repositoryOf = (row) => `${row.headRepositoryOwner?.login}/${row.headRepository?.name}`.toLowerCase();
    return rows.filter((row) => row.headRefName === packet.branch && row.baseRefName === packet.base &&
      repositoryOf(row) === repo.toLowerCase()).map((row) => ({ ...row, headRepositoryNameWithOwner: repositoryOf(row) }));
  });
  const matching = (row) => row && prIdentity(row.url, repo, row.number) && row.headRefName === packet.branch &&
    row.baseRefName === packet.base && row.headRefOid === refs &&
    row.headRepositoryNameWithOwner?.toLowerCase() === repo.toLowerCase() && row.state === 'OPEN';
  const save = (row, existing) => {
    ledger(root, taskId).update((r) => {
      r.delivery.pr = { ...identity, url: row.url, number: prIdentity(row.url, repo, row.number) };
      delete r.delivery.prIntent;
    });
    return { taskId, url: row.url, args, ...(existing ? { existing: true } : {}) };
  };
  const existing = findExisting();
  requireGate(Array.isArray(existing), 'POLICY_DENIED', 'Ambiguous PR lookup outcome');
  if (existing.length) {
    requireGate(existing.length === 1 && matching(existing[0]), 'POLICY_DENIED', 'Ambiguous or unrelated matching PR');
    return save(existing[0], true);
  }
  requireGate(!delivery.prIntent, 'POLICY_DENIED', 'Previous PR outcome is unresolved; inspect the configured repository');
  ledger(root, taskId).update((r) => { r.delivery.prIntent = identity; });
  let output;
  try { output = String(runner(scopedArgs)).trim(); }
  catch (error) {
    const after = findExisting();
    if (!Array.isArray(after) || after.length !== 1 || !matching(after[0]))
      throw new Error(`PR outcome ambiguous; no safe reconciliation: ${error.message}`);
    return save(after[0], true);
  }
  requireGate(prIdentity(output, repo), 'POLICY_DENIED', 'PR creation did not return a URL in the configured repository');
  const after = findExisting();
  requireGate(Array.isArray(after) && after.length === 1 && after[0].url === output && matching(after[0]),
    'POLICY_DENIED', 'PR create returned a URL but its exact identity could not be verified');
  return save(after[0], false);
}

export function deliverPr(root, taskId, packet, opts = {}) {
  return dispatchLock(root, () => deliverPrLocked(root, taskId, packet, opts));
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
