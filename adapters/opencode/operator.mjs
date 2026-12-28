import { realpathSync } from 'node:fs';
import path from 'node:path';
import { digest, ledger, readLocal, requireGate, taskPackage } from './artifacts.mjs';
import { accept, approveAttemptDrift, approveTask, authorizeRepair, completionReport, deliverCommit, deliverPr, deliverPush, snapshot, taskAuthorization, workspace } from './governance.mjs';
import { DEFAULT_PROFILE_REF, captureUi, loadProfile, runCheck, startApp, stopApp, waitReady } from './engineering.mjs';
import { approvePlan, dismissPlan, inspectPlanning, linkReference, observeReference, planStatus, proposePlan } from './planning.mjs';
import { readGithubIssue } from './github-reference.mjs';
import { resolveManagedWorktree } from './worktree.mjs';

// Operator-only entry point. The managed profiles have no shell or write access to the ledger.
const DEFAULT_PLANNING_APPROVAL = 'per-task';
const USAGE = 'validate TASK-ID | approve TASK-ID <worktree> <approval-reference> | approve-drift TASK-ID <drift-token> <approval-reference> | status TASK-ID | output TASK-ID | hash TASK-ID <evidence-path> | accept TASK-ID <packet-path> | commit TASK-ID <packet-path> | push TASK-ID <packet-path> | pr TASK-ID <packet-path> | report | check TASK-ID <checkId> [profileRef] | start TASK-ID [profileRef] | wait-ready TASK-ID [profileRef] | capture-ui TASK-ID [profileRef] | stop TASK-ID [profileRef] | plan-inspect <JSON-path> | plan-propose <JSON-path> | plan-status <id> | plan-approve <id> <worktree> <approval-reference> | plan-dismiss <id> <human-reference> | reference-observe <JSON-path> | reference-link <JSON-path> | reference-github <owner/repo> <issue-number>';

function planningApproval(root) {
  let config;
  try {
    config = JSON.parse(readLocal(root, '.opencode/framework.json', 2_000_000));
  } catch (error) {
    if (error.code === 'ENOENT') return DEFAULT_PLANNING_APPROVAL;
    throw error;
  }
  const mode = config?.planningApproval ?? DEFAULT_PLANNING_APPROVAL;
  requireGate(typeof mode === 'string' && ['per-task', 'plan'].includes(mode),
    'INVALID_CONFIG', 'planningApproval must be "per-task" or "plan"');
  return mode;
}

const readJson = (root, name) => JSON.parse(readLocal(root, name, 2_000_000));

const [action, taskId, argument, note] = process.argv.slice(2);
const root = process.cwd();
try {
  requireGate(action, 'USAGE', USAGE);
  if (action === 'report') {
    requireGate(!taskId, 'USAGE', 'report');
    console.log(JSON.stringify(completionReport(root), null, 2));
    process.exit(0);
  }
  let store;
  const requireTask = () => {
    requireGate(taskId, 'USAGE', USAGE);
    return store ??= ledger(root, taskId);
  };
  let result;
  switch (action) {
    case 'validate': {
      requireTask();
      const { revision, references } = taskPackage(root, taskId);
      result = { taskId, revision, references };
      break;
    }
    case 'approve':
      requireGate(taskId && argument, 'USAGE', 'approve TASK-ID <worktree> <approval-reference>');
      requireGate(note?.trim(), 'POLICY_DENIED', 'Supply the human approval reference');
      result = approveTask(root, taskId, realpathSync(path.resolve(argument)), note);
      break;
    case 'approve-managed':
      requireGate(taskId && argument?.trim() && !note, 'USAGE', 'approve-managed TASK-ID <approval-reference>');
      result = approveTask(root, taskId, undefined, argument);
      break;
    case 'authorize-repair':
      requireGate(taskId && argument && !note, 'USAGE', 'authorize-repair TASK-ID <packet-path>');
      result = authorizeRepair(root, taskId, readJson(root, argument));
      break;
    case 'approve-drift':
      requireGate(taskId && argument, 'USAGE', 'approve-drift TASK-ID <drift-token> <approval-reference>');
      requireGate(note?.trim(), 'POLICY_DENIED', 'Supply the human drift approval reference');
      result = approveAttemptDrift(root, taskId, argument, note);
      break;
    case 'status': {
      const record = requireTask().read();
      const authorization = taskAuthorization(root, taskId, record);
      result = authorization.plan ? { ...record, effective_status: authorization.status,
        plan_id: authorization.plan.id, plan_stale: authorization.plan.stale, authorization } : record;
      break;
    }
    case 'output': {
      const record = requireTask().read();
      requireGate(record.current, 'INVALID_ATTEMPT', taskId);
      result = snapshot(root, taskPackage(root, taskId).task, record.attempts[record.current]);
      break;
    }
    case 'hash': requireTask(); result = digest(readLocal(root, argument, 2_000_000)); break;
    case 'accept': requireTask(); result = accept(root, taskId, JSON.parse(readLocal(root, argument))); break;
    case 'commit': requireTask(); result = deliverCommit(root, taskId, readJson(root, argument)); break;
    case 'push': requireTask(); result = deliverPush(root, taskId, readJson(root, argument)); break;
    case 'pr': requireTask(); result = deliverPr(root, taskId, readJson(root, argument)); break;
    // Engineering capability operations below are operator-only (see engineering.mjs). Managed profiles keep
    // the no-shell boundary above/in governance.mjs; these commands run only profile-declared argv arrays.
    case 'check': {
      requireTask();
      const profileRef = note?.trim() || DEFAULT_PROFILE_REF;
      result = await runCheck({ root, profile: loadProfile(root, profileRef), profileRef, checkId: argument, taskId });
      break;
    }
    case 'start': {
      requireTask();
      const profileRef = argument?.trim() || DEFAULT_PROFILE_REF;
      result = await startApp({ root, profile: loadProfile(root, profileRef), profileRef, taskId });
      break;
    }
    case 'wait-ready': {
      requireTask();
      const profileRef = argument?.trim() || DEFAULT_PROFILE_REF;
      result = await waitReady({ root, profile: loadProfile(root, profileRef), profileRef, taskId });
      break;
    }
    case 'capture-ui': {
      requireTask();
      const profileRef = argument?.trim() || DEFAULT_PROFILE_REF;
      result = await captureUi({ root, profile: loadProfile(root, profileRef), profileRef, taskId });
      break;
    }
    case 'stop': {
      requireTask();
      const profileRef = argument?.trim() || DEFAULT_PROFILE_REF;
      result = await stopApp({ root, profile: loadProfile(root, profileRef), profileRef, taskId });
      break;
    }
    case 'plan-inspect':
      requireGate(taskId, 'USAGE', 'plan-inspect <JSON-path>');
      result = inspectPlanning(root, readJson(root, taskId));
      break;
    case 'plan-propose':
      requireGate(taskId, 'USAGE', 'plan-propose <JSON-path>');
      result = proposePlan(root, readJson(root, taskId));
      break;
    case 'plan-status':
      requireGate(taskId, 'USAGE', 'plan-status <plan-id>');
      result = planStatus(root, taskId);
      break;
    case 'plan-approve': {
      requireGate(taskId && argument && note?.trim(), 'USAGE', 'plan-approve <plan-id> <worktree> <approval-reference>');
      const mode = planningApproval(root);
      result = approvePlan(root, taskId, {
        reference: note,
        mode,
        directoryFor: (task) => workspace(root, task, realpathSync(path.resolve(argument))).directory,
      });
      break;
    }
    case 'plan-approve-managed': {
      requireGate(taskId && argument && note?.trim(), 'USAGE', 'plan-approve-managed <plan-id> <policy-json-path> <approval-reference>');
      const policy = readJson(root, argument);
      result = approvePlan(root, taskId, {
        reference: note,
        mode: planningApproval(root),
        managedWorktreeFor: (task) => {
          resolveManagedWorktree(root, task, { ...policy, kind: 'managed', repository: task.repository });
          return policy;
        },
      });
      break;
    }
    case 'plan-dismiss':
      requireGate(taskId && argument?.trim(), 'USAGE', 'plan-dismiss <plan-id> <human reference>');
      result = dismissPlan(root, taskId, { reference: argument });
      break;
    case 'reference-observe':
      requireGate(taskId, 'USAGE', 'reference-observe <JSON-path>');
      result = observeReference(root, readJson(root, taskId));
      break;
    case 'reference-link':
      requireGate(taskId, 'USAGE', 'reference-link <JSON-path>');
      result = linkReference(root, readJson(root, taskId));
      break;
    case 'reference-github': {
      requireGate(taskId && argument, 'USAGE', 'reference-github <owner/repo> <issue-number>');
      const observation = readGithubIssue(taskId, argument);
      result = { ...observeReference(root, observation), observation };
      break;
    }
    default: throw new Error(`Unknown operation: ${action}`);
  }
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
