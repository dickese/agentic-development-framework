// Framework Orchestrator: scheduling view, retry keys, deadlines, dedicated
// Orchestrator session registry, and context reconstruction from persisted
// state. Orchestrator state lives in execution-history/opencode/ ledgers —
// never in any chat/session history (spec: architecture-baseline.md §2/§5).
import { mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { digest, ledger, readLocal, requireGate, taskPackage, withLock } from './artifacts.mjs';
import { captureUi, runCheck, startApp, stopApp, waitReady } from './engineering.mjs';
import { dependencyBaseline, snapshot, taskAuthorization } from './governance.mjs';
import { planningSummary, taskPlan } from './planning.mjs';
import { validateVerificationIntegrity } from './verification-integrity.mjs';
import { resolveManagedWorktree } from './worktree.mjs';

const TASK_FILE = /^TASK-[0-9]+\.yaml$/;
const LEDGER_FILE = /^TASK-[0-9]+\.json$/;

export function listTaskIds(root) {
  try {
    return readdirSync(path.join(root, 'tasks')).filter((f) => TASK_FILE.test(f))
      .map((f) => f.slice(0, -5)).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function taskView(root, taskId) {
  const record = ledger(root, taskId).read();
  const { status, approval, plan } = taskAuthorization(root, taskId, record);
  const current = record.current ? record.attempts[record.current] : null;
  let revision = null; let error = null; let blocking = []; let depsAccepted = false;
  try {
    const pkg = taskPackage(root, taskId);
    revision = pkg.revision;
    blocking = (pkg.task.dependencies ?? []).filter(({ relation }) => relation === 'blocks')
      .map(({ task_id }) => task_id);
    const managed = approval?.worktree ? record.provisioning?.spec ??
      (['in_progress', 'review', 'done'].includes(status) ? current?.managedWorktree : null) ??
      resolveManagedWorktree(root, pkg.task, approval.worktree) : null;
    dependencyBaseline(root, pkg.task, approval?.directory, managed);
    depsAccepted = true;
  } catch (e) { error = e.message; }
  const approved = approval?.revision === revision && revision !== null && !plan?.stale.length;
  const activeAttempt = current && ['reserved', 'running', 'unknown'].includes(current.status);
  const legacyDispatchable = approved && depsAccepted && ['ready', 'failed', 'cancelled'].includes(status) && !error && !record.provisioning;
  let next_action = 'blocked';
  if (status === 'done') next_action = 'complete';
  else if (status === 'review') {
    next_action = !approved ? 'review-stale-or-unapproved' : !depsAccepted || error ? 'review-blocked' : 'verify-review';
  } else if (record.provisioning) next_action = 'reconcile-worktree';
  else if (activeAttempt) next_action = current.status === 'unknown' ? 'reconcile-unknown' : 'wait-for-attempt';
  else if (approved && depsAccepted && !error && status === 'ready') next_action = 'dispatch';
  else if (['failed', 'cancelled'].includes(status)) next_action = 'awaiting-disposition';
  return {
    task_id: taskId, ledger_status: record.status, task_revision: revision, effective_status: status,
    ...(plan ? { plan_id: plan.id, plan_stale: plan.stale } : {}),
    approval_current: approved, blocking_dependencies: blocking, dependencies_accepted: depsAccepted,
    dispatchable: legacyDispatchable, next_action,
    ...(record.provisioning ? { provisioning_key: record.provisioning.key } : {}),
    current_attempt: current ? {
      key: current.key, id: current.id, profile: current.profile, status: current.status,
      allocation: current.allocation ?? null, deadline_at: current.deadline_at ?? null,
      sessionID: current.sessionID,
    } : null,
    error,
  };
}

/** Dependency-aware scheduling snapshot over all persisted ledgers. */
export function orchestrationSnapshot(root) {
  const tasks = listTaskIds(root).map((id) => taskView(root, id));
  return {
    tasks,
    ready: tasks.filter((t) => t.dispatchable).map((t) => t.task_id),
    automatic_ready: tasks.filter((t) => t.next_action === 'dispatch').map((t) => t.task_id),
    in_review: tasks.filter((t) => t.ledger_status === 'review').map((t) => t.task_id),
    done: tasks.filter((t) => t.ledger_status === 'done').map((t) => t.task_id),
  };
}

/** Next unused retry key for a task (retries are always distinct attempts). */
export function nextRetryKey(record) {
  let n = 1;
  while (Object.hasOwn(record.attempts, `retry-${n}`)) n += 1;
  return `retry-${n}`;
}

function eachAttempt(root, visit) {
  const dir = path.join(root, 'execution-history', 'opencode');
  let files;
  try { files = readdirSync(dir); } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  for (const file of files.filter((f) => LEDGER_FILE.test(f)).sort()) {
    const taskId = file.slice(0, -5);
    const record = ledger(root, taskId).read();
    for (const attempt of Object.values(record.attempts)) visit(taskId, record, attempt);
  }
}

/** Attempts past their deadline that have not reconciled to a terminal state. */
export function overdueAttempts(root, now = new Date()) {
  const overdue = [];
  eachAttempt(root, (taskId, record, attempt) => {
    if (['reserved', 'running'].includes(attempt.status) && attempt.deadline_at &&
        new Date(attempt.deadline_at).getTime() <= now.getTime()) {
      overdue.push({ task_id: taskId, key: attempt.key, attempt_id: attempt.id, deadline_at: attempt.deadline_at });
    }
  });
  return overdue;
}

/** Mark overdue running attempts `unknown`: never infer success/failure from a timeout. */
export function markOverdue(root, now = new Date()) {
  const changed = [];
  for (const { task_id, key } of overdueAttempts(root, now)) {
    ledger(root, task_id).update((record) => {
      const attempt = record.attempts[key];
      if (attempt && ['reserved', 'running'].includes(attempt.status) &&
          new Date(attempt.deadline_at).getTime() <= now.getTime()) {
        attempt.status = 'unknown';
        attempt.timed_out_at = now.toISOString();
        changed.push({ task_id, key });
      }
    });
  }
  return changed;
}

// --- Dedicated Orchestrator session registry (persisted, session-loss safe) ---

export function orchestratorRegistry(root) {
  const file = path.join(root, 'execution-history', 'opencode', 'orchestrator.json');
  const read = () => {
    try { return JSON.parse(readFileSync(file, 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return { current: null, history: [] };
    }
  };
  return {
    read,
    update(operation) {
      return withLock(`${file}.lock`, () => {
        const temp = `${file}.${randomUUID()}.tmp`;
        try {
          const record = read();
          const result = operation(record);
          writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx', flush: true });
          renameSync(temp, file);
          return result;
        } finally {
          try { unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
      });
    },
  };
}

export function registerOrchestratorSession(root, entry) {
  requireGate(entry.sessionID, 'INVALID_ATTEMPT', 'sessionID required');
  return orchestratorRegistry(root).update((record) => {
    requireGate(!record.current, 'DISPATCH_CONFLICT', 'An orchestrator session is already registered');
    record.current = { ...entry, status: 'active', registered_at: new Date().toISOString() };
    return record.current;
  });
}

export function markOrchestratorLost(root, reason = 'session lost', expectedSessionID) {
  return orchestratorRegistry(root).update((record) => {
    requireGate(record.current?.status === 'active', 'INVALID_ATTEMPT', 'No active orchestrator session');
    requireGate(!expectedSessionID || record.current.sessionID === expectedSessionID,
      'DISPATCH_CONFLICT', 'Orchestrator session changed');
    record.history.push({ ...record.current, status: 'lost', lost_reason: reason, lost_at: new Date().toISOString() });
    const lost = record.current;
    record.current = null;
    return lost;
  });
}

export function isRegisteredOrchestrator(root, sessionID) {
  const { current } = orchestratorRegistry(root).read();
  return Boolean(current && current.status === 'active' && current.sessionID === sessionID);
}

/**
 * Rebuild Orchestrator context purely from persisted framework state.
 * Deterministic for unchanged state, so session-loss recovery can prove the
 * rebuilt context matches the pre-loss hash.
 */
export function buildOrchestratorContext(root) {
  const snapshot = orchestrationSnapshot(root);
  const selected = [...snapshot.tasks.filter((task) => task.dispatchable || ['in_progress', 'review'].includes(task.ledger_status)),
    ...snapshot.tasks.filter((task) => !task.dispatchable && !['in_progress', 'review'].includes(task.ledger_status))].slice(0, 24);
  const overdue = overdueAttempts(root);
  const plans = planningSummary(root);
  const body = {
    tasks: selected.map((t) => ({
      task_id: t.task_id, ledger_status: t.ledger_status, task_revision: t.task_revision,
      approval_current: t.approval_current, dispatchable: t.dispatchable,
      next_action: t.next_action, ...(t.retry_key ? { retry_key: t.retry_key } : {}),
      ...(t.plan_id ? { plan_id: t.plan_id, plan_stale: t.plan_stale } : {}),
      blocking_dependencies: t.blocking_dependencies, dependencies_accepted: t.dependencies_accepted,
      current_attempt: t.current_attempt ? {
        key: t.current_attempt.key, profile: t.current_attempt.profile,
        status: t.current_attempt.status,
        deadline_at: t.current_attempt.deadline_at,
      } : null,
    })),
    ready: selected.filter((task) => task.dispatchable).map((task) => task.task_id),
    automatic_ready: selected.filter((task) => task.next_action === 'dispatch').map((task) => task.task_id),
    overdue: overdue.slice(0, 24),
    omitted_tasks: snapshot.tasks.length - selected.length,
    omitted_overdue: Math.max(0, overdue.length - 24),
    ...(plans.length ? { plans } : {}),
  };
  return { context: body, context_hash: digest(JSON.stringify(body)), snapshot };
}

export function selectAdvanceAction(root, planId) {
  const snapshot = orchestrationSnapshot(root);
  const tasks = snapshot.tasks.filter((task) => planId === undefined || task.plan_id === planId);
  const active = tasks.find((task) => ['wait-for-attempt', 'reconcile-unknown', 'verify-review'].includes(task.next_action));
  if (active) return { taskId: active.task_id, key: active.current_attempt?.key, action: active.next_action };
  const ready = tasks.find((task) => task.next_action === 'dispatch');
  if (!ready) return { action: 'yield', reason: tasks.some((task) => task.next_action === 'awaiting-disposition')
    ? 'repair disposition required; failed attempts are never retried automatically' : 'no authorized automatic action' };
  const revisionKey = digest(`${ready.task_id}:${ready.task_revision}`).slice(0, 16);
  const key = ledger(root, ready.task_id).read().repair?.key ?? `advance-${revisionKey}`;
  return { taskId: ready.task_id, key, action: 'dispatch' };
}

export const orchestratorPrompt = ({ context_hash, context }) =>
  `You are the dedicated Framework Orchestrator session. Your authoritative state is the persisted framework ledger, rebuilt below from disk (context_hash=${context_hash}); this chat is not state. On initialization/recovery, summarize readiness and await an explicit operator execution request; then use framework_advance for one bounded persisted transition at a time. Never dispatch or run operations on startup/inspection, and never synthesize human acceptance. Coordinate only approved, dependency-ready tasks. Runtime success is never Task acceptance; only the Core acceptance gate (operator) closes a task.\n\nPersisted state:\n${JSON.stringify(context, null, 2)}`;

// --- Managed Engineering Capability invocation inside an Attempt ---

const ENGINEERING_OPS = {
  check: (args) => runCheck(args),
  start: (args) => startApp(args),
  'wait-ready': (args) => waitReady(args),
  'capture-ui': (args) => captureUi(args),
  stop: (args) => stopApp(args),
};

/**
 * Run an existing engineering provider bound to the current attempt:
 * task revision, attempt id, workspace/environment and tested source commit
 * are taken from the ledger attempt, never from caller-supplied strings.
 */
export async function runAttemptEngineering(root, { taskId, key, operation, checkId, profileRef, verificationBindings = {} }) {
  requireGate(Object.hasOwn(ENGINEERING_OPS, operation), 'CAPABILITY_UNAVAILABLE', `Unknown engineering operation: ${operation}`);
  requireGate(profileRef, 'CAPABILITY_UNAVAILABLE', 'Configure a trusted engineeringProfile in framework.json');
  const record = ledger(root, taskId).read();
  const attempt = Object.hasOwn(record.attempts, key) && record.attempts[key];
  requireGate(attempt && record.current === key, 'INVALID_ATTEMPT', key);
  requireGate(attempt.engineeringProfile === profileRef, 'CAPABILITY_UNAVAILABLE', 'Attempt was not reserved with this engineering profile');
  requireGate(record.status === 'review' && attempt.status === 'succeeded' && !attempt.review,
    'INVALID_ATTEMPT', 'Engineering requires a completed executor and must precede independent review');
  const { task, revision } = taskPackage(root, taskId);
  const { approval, plan } = taskAuthorization(root, taskId, record);
  requireGate(revision === attempt.taskRevision && revision === approval?.revision,
    'TASK_NOT_APPROVED', 'Task or approval changed');
  requireGate(!plan || attempt.plan_id === plan.id, 'INVALID_ATTEMPT', 'Attempt plan binding changed');
  const profile = {
    ...JSON.parse(readLocal(root, profileRef)),
    task_id: taskId,
    task_revision: attempt.taskRevision,
    attempt_id: attempt.id,
    environment_id: attempt.workspace.directory,
    worktree: attempt.workspace.directory,
  };
  requireGate(operation !== 'check' || Object.hasOwn(profile.checks ?? {}, checkId),
    'CAPABILITY_UNAVAILABLE', `Unknown configured check: ${checkId}`);
  const lock = path.join(root, 'execution-history', 'opencode', `${taskId}.engineering.lock`);
  try { mkdirSync(lock); } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error('DISPATCH_CONFLICT: engineering operation already in progress');
  }
  try {
    const current = ledger(root, taskId).read();
    requireGate(current.current === key && current.status === 'review' && !current.attempts[key].review,
      'DISPATCH_CONFLICT', 'Attempt changed before engineering operation');
    const integrityRecord = attempt.verificationIntegrity;
    const validateIntegrity = (effectiveProfile) => integrityRecord && validateVerificationIntegrity({
      task, profile: effectiveProfile, verificationBindings, approvedDefinition: integrityRecord.approvedDefinition,
      worktree: attempt.workspace.directory, baseCommit: attempt.workspace.commit,
      protectedSnapshot: integrityRecord.protectedSnapshot,
    });
    validateIntegrity(profile);
    const output = snapshot(root, task, attempt);
    const result = await ENGINEERING_OPS[operation]({ root, profile, profileRef, checkId, taskId });
    // Raw provider logs may exist, but bind nothing to the Attempt until its contract still matches.
    let finalIntegrity;
    if (integrityRecord) {
      requireGate(taskPackage(root, taskId).revision === revision, 'EVIDENCE_INCOMPLETE',
        'Task changed during the engineering operation');
      finalIntegrity = validateIntegrity(JSON.parse(readLocal(root, profileRef)));
    }
    requireGate(result.source_commit === attempt.workspace.commit && snapshot(root, task, attempt).revision === output.revision,
      'EVIDENCE_INCOMPLETE', 'Engineering operation did not verify the reserved source and output');
    requireGate(/^[a-f0-9-]{36}$/.test(result.correlation_id), 'EVIDENCE_INCOMPLETE', 'Invalid operation correlation');
    const file = `execution-history/opencode/${taskId}/operations/${result.correlation_id}.json`;
    const binding = { task_id: taskId, task_revision: attempt.taskRevision, attempt_id: attempt.id,
      workspace: attempt.workspace.directory, source_commit: result.source_commit, output_revision: output.revision,
      path: file, hash: digest(readLocal(root, file)), passed: result.status === 'succeeded' && result.domain_ok === true,
      ...(attempt.plan_id ? { plan_id: attempt.plan_id,
        plan_stale: taskPlan(root, taskId)?.stale ?? [], drift_token: taskPlan(root, taskId)?.drift_token ?? null } : {}),
      check: operation === 'check' ? checkId : Object.hasOwn(verificationBindings, operation) ? verificationBindings[operation] : operation,
      ...(finalIntegrity ? { verification_integrity: { definition_digest: finalIntegrity.definition_digest,
        protected_digest: finalIntegrity.protected_digest } } : {}) };
    ledger(root, taskId).update((current) => {
      requireGate(current.current === key && current.status === 'review' && !current.attempts[key].review,
        'DISPATCH_CONFLICT', 'Attempt changed during engineering operation');
      (current.attempts[key].engineering ??= []).push(binding);
    });
    return { binding, operation: result };
  } finally {
    rmdirSync(lock);
  }
}
