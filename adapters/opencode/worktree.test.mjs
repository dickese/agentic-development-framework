import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { provisionWorktree, reconcileWorktree } from './worktree.mjs';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
function fixture(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'wt-provision-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = path.join(dir, 'repo'); mkdirSync(repo);
  git(repo, 'init', '-b', 'main'); git(repo, 'config', 'user.email', 'test@example.invalid'); git(repo, 'config', 'user.name', 'Test');
  writeFileSync(path.join(repo, 'keep.txt'), 'primary'); git(repo, 'add', '.'); git(repo, 'commit', '-m', 'base');
  const baseCommit = git(repo, 'rev-parse', 'HEAD');
  const managedRoot = path.join(dir, 'managed');
  const input = { repository: repo, targetBranch: 'main', taskBranch: 'task/TASK-1/attempt-a', baseCommit,
    taskId: 'TASK-1', attemptId: 'attempt-a', managedRoot, owner: 'session-one' };
  return { dir, repo, managedRoot, input, baseCommit };
}

test('creates independent worktrees and replays exact reservation safely without activating execution', (t) => {
  const f = fixture(t);
  const a = provisionWorktree(f.input);
  assert.equal(a.state, 'reserved');
  assert.equal(git(a.path, 'rev-parse', 'HEAD'), f.baseCommit);
  writeFileSync(path.join(a.path, 'agent.txt'), 'agent');
  const replay = reconcileWorktree(f.input);
  assert.equal(replay.path, a.path);
  assert.equal(readFileSync(path.join(a.path, 'agent.txt'), 'utf8'), 'agent');
  const second = provisionWorktree({ ...f.input, attemptId: 'attempt-b', taskBranch: 'task/TASK-1/attempt-b' });
  assert.notEqual(second.path, a.path);
  assert.equal(git(second.path, 'rev-parse', 'HEAD'), f.baseCommit);
  assert.equal(readFileSync(path.join(f.repo, 'keep.txt'), 'utf8'), 'primary');
  assert.equal(git(f.repo, 'branch', '--show-current'), 'main');
  assert.equal(git(f.repo, 'status', '--porcelain'), '');
});

test('fails closed on unregistered path and exact branch collisions, without prefix matching', (t) => {
  const f = fixture(t);
  const desired = path.join(f.managedRoot, 'TASK-1', 'attempt-a');
  mkdirSync(desired, { recursive: true });
  assert.throws(() => provisionWorktree(f.input), /WORKTREE_COLLISION/);
  rmSync(desired, { recursive: true });
  git(f.repo, 'branch', `${f.input.taskBranch}-other`, f.baseCommit);
  assert.equal(provisionWorktree(f.input).branch, f.input.taskBranch);
  const another = { ...f.input, taskId: 'TASK-2', attemptId: 'attempt-a', taskBranch: 'task/TASK-2/attempt-a' };
  git(f.repo, 'branch', another.taskBranch, f.baseCommit);
  assert.throws(() => provisionWorktree(another), /BRANCH_COLLISION/);
});

test('retry rejects reservation drift and fails closed on dangling partial effects', (t) => {
  const f = fixture(t); const created = provisionWorktree(f.input);
  git(f.repo, 'branch', 'other', f.baseCommit);
  assert.throws(() => provisionWorktree({ ...f.input, targetBranch: 'other' }), /RESERVATION_DRIFT/);
  git(f.repo, 'worktree', 'remove', created.path);
  assert.throws(() => reconcileWorktree(f.input), /WORKTREE_PARTIAL/);
  assert.equal(git(f.repo, 'branch', '--show-current'), 'main');
});

test('record binds exact repository, base and path', (t) => {
  const f = fixture(t); provisionWorktree(f.input);
  const records = JSON.parse(readFileSync(path.join(f.managedRoot, 'worktree-reservations.json'), 'utf8'));
  const record = Object.values(records)[0];
  assert.equal(record.baseCommit, f.baseCommit);
  assert.equal(record.path, path.join(f.managedRoot, 'TASK-1', 'attempt-a'));
  assert.equal(record.state, 'reserved');
});

test('rejects traversal-like Task/attempt components, invalid refs, and same target/task branch', (t) => {
  const f = fixture(t);
  assert.throws(() => provisionWorktree({ ...f.input, taskId: '..' }), /INVALID_RESERVATION/);
  assert.throws(() => provisionWorktree({ ...f.input, attemptId: '..' }), /INVALID_RESERVATION/);
  assert.throws(() => provisionWorktree({ ...f.input, taskBranch: 'bad branch' }), /check-ref-format|invalid format/i);
  assert.throws(() => provisionWorktree({ ...f.input, targetBranch: f.input.taskBranch }), /INVALID_RESERVATION/);
});

test('rejects an existing symlink/reparse parent under managed root', (t) => {
  const f = fixture(t);
  const outside = path.join(f.dir, 'outside'); mkdirSync(outside);
  mkdirSync(f.managedRoot);
  try { symlinkSync(outside, path.join(f.managedRoot, 'TASK-1'), 'junction'); }
  catch (error) {
    // Windows may disable symlink creation without Developer Mode/elevation.
    if (process.platform === 'win32' && ['EPERM', 'EACCES', 'UNKNOWN'].includes(error.code)) return;
    throw error;
  }
  assert.throws(() => provisionWorktree(f.input), /PATH_REDIRECT/);
});
