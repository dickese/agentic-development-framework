import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync, lstatSync, realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { relativeFile, withLock, requireGate } from './artifacts.mjs';

const run = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 20_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gate = (condition, code, reason) => requireGate(condition, code, reason);
const taskComponent = /^TASK-[0-9]+$/;
const attemptComponent = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const deviceName = /^(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])$/i;

function noSymlinkAncestors(target, allowMissingLeaf = true) {
  const absolute = path.resolve(target);
  const root = path.parse(absolute).root;
  let current = root;
  for (const part of absolute.slice(root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    let stat;
    try { stat = lstatSync(current); } catch (error) { if (error.code === 'ENOENT') break; throw error; }
    gate(!stat.isSymbolicLink(), 'PATH_REDIRECT', `symlink/reparse component is not allowed: ${current}`);
    if (current !== absolute || !allowMissingLeaf) gate(stat.isDirectory(), 'PATH_REDIRECT', `expected directory: ${current}`);
  }
  return absolute;
}

function exactBranch(repo, branch) {
  const ref = `refs/heads/${branch}`;
  try { return run(repo, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`).toLowerCase(); }
  catch (error) { if (error.status === 1) return null; throw error; }
}
function listedWorktrees(repo) {
  const text = run(repo, 'worktree', 'list', '--porcelain', '-z');
  return text.split('\0\0').filter(Boolean).map((chunk) => Object.fromEntries(chunk.split('\0').map((line) => {
    const index = line.indexOf(' '); return index < 0 ? [line, true] : [line.slice(0, index), line.slice(index + 1)];
  })));
}
function samePath(a, b) {
  const canonical = (value) => { try { return realpathSync.native(value); } catch { return path.resolve(value); } };
  const left = canonical(a); const right = canonical(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

export function resolveManagedWorktree(root, task, policy) {
  gate(policy?.kind === 'managed' && policy.repository === task.repository &&
    task.execution.workspace?.isolation === 'git-worktree', 'INVALID_RESERVATION', 'Invalid managed worktree policy');
  const repository = realpathSync.native(relativeFile(root, task.repository));
  gate(samePath(run(repository, 'rev-parse', '--show-toplevel'), repository),
    'INVALID_RESERVATION', 'Task repository must be an exact Git worktree root');
  const managedRoot = relativeFile(root, policy.managedRoot);
  noSymlinkAncestors(managedRoot, false);
  const contains = (parent, child) => {
    const relative = path.relative(parent, child);
    return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  };
  gate(!contains(repository, managedRoot) && !contains(managedRoot, repository), 'INVALID_RESERVATION',
    'Managed root and Task repository must be separate directories');
  run(repository, 'check-ref-format', `refs/heads/${policy.targetBranch}`);
  run(repository, 'check-ref-format', `refs/heads/${policy.taskBranchPrefix}/${task.id}/attempt`);
  const baseCommit = exactBranch(repository, policy.targetBranch);
  gate(baseCommit, 'TARGET_MISSING', 'target branch must exist as an exact local ref');
  return { repository, managedRoot, targetBranch: policy.targetBranch, taskBranchPrefix: policy.taskBranchPrefix, baseCommit };
}

// Trusted Core/Orchestrator callers supply an approved immutable reservation. Provisioning does not dispatch execution.
export function provisionWorktree(input) {
  const { repository, targetBranch, taskBranch, baseCommit, taskId, attemptId, managedRoot, owner = null } = input ?? {};
  gate([repository, targetBranch, taskBranch, baseCommit, taskId, attemptId, managedRoot].every((v) => typeof v === 'string' && v.trim()),
    'INVALID_RESERVATION', 'repository, targetBranch, taskBranch, baseCommit, taskId, attemptId, and managedRoot are required');
  gate(taskComponent.test(taskId) && attemptComponent.test(attemptId) && !deviceName.test(attemptId),
    'INVALID_RESERVATION', 'unsafe Task or attempt path component');
  gate(/^[0-9a-f]{40,64}$/i.test(baseCommit), 'INVALID_RESERVATION', 'baseCommit must be a full object id');
  const repo = path.resolve(repository);
  const repoPath = realpathSync.native(run(repo, 'rev-parse', '--show-toplevel'));
  run(repoPath, 'check-ref-format', `refs/heads/${targetBranch}`);
  run(repoPath, 'check-ref-format', `refs/heads/${taskBranch}`);
  gate(!targetBranch.startsWith('-') && !taskBranch.startsWith('-') && targetBranch !== taskBranch,
    'INVALID_RESERVATION', 'target and task branches must differ and cannot be option-like');
  const base = run(repoPath, 'rev-parse', '--verify', `${baseCommit}^{commit}`).toLowerCase();
  gate(base === baseCommit.toLowerCase(), 'BASE_MISMATCH', 'approved base commit does not resolve exactly');
  gate(exactBranch(repoPath, targetBranch), 'TARGET_MISSING', 'target branch must exist as an exact local ref');

  const resolvedRoot = noSymlinkAncestors(managedRoot);
  if (!existsSync(resolvedRoot)) mkdirSync(resolvedRoot, { recursive: true });
  noSymlinkAncestors(resolvedRoot, false);
  const parent = path.join(resolvedRoot, taskId);
  const worktreePath = path.join(parent, attemptId);
  if (existsSync(parent)) noSymlinkAncestors(parent, false);
  const root = worktreePath;
  const registry = path.join(resolvedRoot, 'worktree-reservations.json');
  noSymlinkAncestors(registry);
  return withLock(`${registry}.lock`, () => {
    const records = existsSync(registry) ? JSON.parse(readFileSync(registry, 'utf8')) : {};
    gate(records && typeof records === 'object' && !Array.isArray(records), 'REGISTRY_INVALID', 'reservation registry is malformed');
    const key = `${taskId}\0${attemptId}`;
    const identity = { taskId, attemptId, repository: repoPath, targetBranch, taskBranch, baseCommit: base, managedRoot: resolvedRoot };
    let record = records[key];
    const hasRecorded = Boolean(record);
    if (record) {
      for (const [field, value] of Object.entries(identity)) gate(record[field] === value, 'RESERVATION_DRIFT', `recorded ${field} differs`);
      gate(samePath(record.path, root), 'RESERVATION_DRIFT', 'recorded path differs');
      gate(!record.owner || !owner || record.owner === owner, 'RESERVATION_DRIFT', 'owner differs');
    } else {
      gate(!existsSync(root), 'WORKTREE_COLLISION', `unregistered path already exists: ${root}`);
      gate(exactBranch(repoPath, taskBranch) === null, 'BRANCH_COLLISION', `unregistered exact branch ref exists: ${taskBranch}`);
      gate(!listedWorktrees(repoPath).some((w) => samePath(w.worktree, root)), 'WORKTREE_COLLISION', 'path already appears in Git worktree metadata');
      record = { ...identity, path: root, owner, state: 'reserved', createdAt: new Date().toISOString() };
      records[key] = record;
      save(registry, records);
    }

    noSymlinkAncestors(parent);
    noSymlinkAncestors(root);
    const listed = listedWorktrees(repoPath);
    const matches = listed.filter((w) => samePath(w.worktree, root));
    gate(matches.length <= 1, 'WORKTREE_AMBIGUOUS', 'multiple Git registrations match reserved path');
    const branchRef = exactBranch(repoPath, taskBranch);
    if (existsSync(root) || matches.length || branchRef) {
      gate(hasRecorded, 'WORKTREE_COLLISION', 'unregistered Git/path resource appeared after reservation');
      gate(existsSync(root) && matches.length === 1 && branchRef, 'WORKTREE_PARTIAL', 'recorded reservation has partial or dangling Git effects');
      const listedRecord = matches[0];
      const expectedCommon = realpathSync.native(run(repoPath, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
      const actualTop = realpathSync.native(run(root, 'rev-parse', '--show-toplevel'));
      const actualCommon = realpathSync.native(run(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
      gate(samePath(actualTop, root) && samePath(actualCommon, expectedCommon) && samePath(listedRecord.worktree, root) &&
        listedRecord.branch === `refs/heads/${taskBranch}` && listedRecord.HEAD?.toLowerCase() === base &&
        branchRef === base && run(root, 'rev-parse', 'HEAD').toLowerCase() === base,
      'WORKTREE_DRIFT', 'actual Git registration/ref/path/base does not exactly match reservation');
    } else {
      gate(branchRef === null, 'BRANCH_COLLISION', 'branch exists without its registered worktree');
      try { run(repoPath, 'worktree', 'add', '-b', taskBranch, root, base); }
      catch (error) { failPartial(repoPath, root, taskBranch, error); }
      const after = listedWorktrees(repoPath).filter((w) => samePath(w.worktree, root));
      gate(after.length === 1 && after[0].branch === `refs/heads/${taskBranch}` && after[0].HEAD?.toLowerCase() === base &&
        exactBranch(repoPath, taskBranch) === base, 'WORKTREE_PARTIAL', `Git add returned without exact registration (${JSON.stringify({ after, base, ref: exactBranch(repoPath, taskBranch) })})`);
    }
    // Registration means reserved/provisioned, never active or dispatched.
    record.state = 'reserved';
    record.provisionedAt ??= new Date().toISOString();
    save(registry, records);
    return { path: root, branch: taskBranch, targetBranch, baseCommit: base, taskId, attemptId, owner: record.owner ?? owner, state: 'reserved' };
  });
}

function failPartial(repo, root, branch, cause) {
  const registered = listedWorktrees(repo).some((w) => samePath(w.worktree, root));
  const ref = exactBranch(repo, branch);
  if (existsSync(root) || registered || ref) throw new Error('WORKTREE_PARTIAL: git add failed after creating a path, registration, or branch; manual reconciliation required', { cause });
  throw cause;
}
function save(file, data) {
  const temp = `${file}.${randomUUID()}.tmp`;
  writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx', flush: true });
  renameSync(temp, file);
}
export const reconcileWorktree = provisionWorktree;
