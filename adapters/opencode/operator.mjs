import { realpathSync } from 'node:fs';
import path from 'node:path';
import { digest, ledger, readLocal, requireGate, taskPackage } from './artifacts.mjs';
import { accept, snapshot, workspace } from './governance.mjs';
import { DEFAULT_PROFILE_REF, captureUi, loadProfile, runCheck, startApp, stopApp, waitReady } from './engineering.mjs';

// Operator-only entry point. The managed profiles have no shell or write access to the ledger.
const [action, taskId, argument, note] = process.argv.slice(2);
const root = process.cwd();
try {
  requireGate(taskId && action, 'USAGE', 'validate TASK-ID | approve TASK-ID <worktree> <approval-reference> | status TASK-ID | output TASK-ID | hash TASK-ID <evidence-path> | accept TASK-ID <packet-path> | check TASK-ID <checkId> [profileRef] | start TASK-ID [profileRef] | wait-ready TASK-ID [profileRef] | capture-ui TASK-ID [profileRef] | stop TASK-ID [profileRef]');
  const store = ledger(root, taskId);
  let result;
  switch (action) {
    case 'validate': {
      const { revision, references } = taskPackage(root, taskId);
      result = { taskId, revision, references };
      break;
    }
    case 'approve':
      requireGate(note?.trim(), 'POLICY_DENIED', 'Supply the human approval reference');
      result = store.update((record) => {
        requireGate(['draft', 'ready', 'failed', 'cancelled'].includes(record.status), 'POLICY_DENIED', record.status);
        const { task, revision } = taskPackage(root, taskId);
        requireGate(['draft', 'ready'].includes(task.status), 'POLICY_DENIED', 'Use a draft or ready managed task');
        const { directory } = workspace(root, task, realpathSync(path.resolve(argument)));
        record.approval = { revision, directory, reference: note, at: new Date().toISOString() };
        record.status = 'ready';
        return record.approval;
      });
      break;
    case 'status': result = store.read(); break;
    case 'output': {
      const record = store.read();
      requireGate(record.current, 'INVALID_ATTEMPT', taskId);
      result = snapshot(root, taskPackage(root, taskId).task, record.attempts[record.current]);
      break;
    }
    case 'hash': result = digest(readLocal(root, argument, 2_000_000)); break;
    case 'accept': result = accept(root, taskId, JSON.parse(readLocal(root, argument))); break;
    // Engineering capability operations below are operator-only (see engineering.mjs). Managed profiles keep
    // the no-shell boundary above/in governance.mjs; these commands run only profile-declared argv arrays.
    case 'check': {
      const profileRef = note?.trim() || DEFAULT_PROFILE_REF;
      result = await runCheck({ root, profile: loadProfile(root, profileRef), profileRef, checkId: argument, taskId });
      break;
    }
    case 'start': {
      const profileRef = argument?.trim() || DEFAULT_PROFILE_REF;
      result = await startApp({ root, profile: loadProfile(root, profileRef), profileRef, taskId });
      break;
    }
    case 'wait-ready': {
      const profileRef = argument?.trim() || DEFAULT_PROFILE_REF;
      result = await waitReady({ root, profile: loadProfile(root, profileRef), profileRef, taskId });
      break;
    }
    case 'capture-ui': {
      const profileRef = argument?.trim() || DEFAULT_PROFILE_REF;
      result = await captureUi({ root, profile: loadProfile(root, profileRef), profileRef, taskId });
      break;
    }
    case 'stop': {
      const profileRef = argument?.trim() || DEFAULT_PROFILE_REF;
      result = await stopApp({ root, profile: loadProfile(root, profileRef), profileRef, taskId });
      break;
    }
    default: throw new Error(`Unknown operation: ${action}`);
  }
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
