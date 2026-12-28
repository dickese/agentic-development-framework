import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { digest, ledger } from './artifacts.mjs';
import { buildPrArgs, completionReport, deliverCommit, deliverPr, deliverPush } from './governance.mjs';

function fixture(t, status = 'done') {
  const root = mkdtempSync(path.join(tmpdir(), 'framework-delivery-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo'); const worktree = path.join(root, 'worktree'); const remote = path.join(root, 'remote.git');
  mkdirSync(repo); const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init'); git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-m', 'base');
  execFileSync('git', ['init', '--bare', remote], { cwd: root });
  git('worktree', 'add', '-b', 'delivery-test', worktree);
  execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: worktree });
  writeFileSync(path.join(worktree, 'change.txt'), 'delivered\n');
  const id = 'TASK-001'; const store = ledger(root, id);
  const files = [{ file: 'change.txt', hash: digest('delivered\n') }];
  const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: worktree, encoding: 'utf8' }).trim();
  store.update((r) => { r.status = status; r.current = 'one'; r.attempts.one = { status: 'succeeded', workspace: { directory: worktree, commit: base } };
    r.acceptance = { output: { files, revision: digest(JSON.stringify([base, files])) } }; });
  return { root, worktree, remote, id };
}

test('commit creates a commit and refuses a second empty delivery', (t) => {
  const f = fixture(t);
  const result = deliverCommit(f.root, f.id, { message: 'deliver change', paths: ['change.txt'] });
  assert.match(result.commit, /^[0-9a-f]{40}$/); assert.equal(result.branch, 'delivery-test'); assert.deepEqual(result.files, ['change.txt']);
  assert.equal(readFileSync(path.join(f.worktree, 'change.txt'), 'utf8'), 'delivered\n');
  assert.throws(() => deliverCommit(f.root, f.id, { message: 'again' }), /no changes/i);
});

test('push enforces safe branch and a clean tree, then publishes to bare remote', (t) => {
  const f = fixture(t); const commit = deliverCommit(f.root, f.id, { message: 'delivery' });
  const pushed = deliverPush(f.root, f.id, { branch: 'delivery-test' }); assert.equal(pushed.commit, commit.commit);
  assert.match(execFileSync('git', ['ls-remote', f.remote, 'refs/heads/delivery-test'], { encoding: 'utf8' }), /delivery-test/);
  for (const branch of ['-bad', 'a..b', 'a:b']) assert.throws(() => deliverPush(f.root, f.id, { branch }), /branch/i);
  writeFileSync(path.join(f.worktree, 'dirty.txt'), 'dirty');
  assert.throws(() => deliverPush(f.root, f.id, { branch: 'delivery-test' }), /clean/i);
});

test('PR args are argv-safe, dry-run avoids remote access, and runner is injectable', (t) => {
  const f = fixture(t); const packet = { branch: 'delivery-test', base: 'main', title: 'A delivery', body: 'Details', draft: true };
  assert.deepEqual(buildPrArgs(packet), ['pr', 'create', '--head', 'delivery-test', '--base', 'main', '--title', 'A delivery', '--body', 'Details', '--draft']);
  deliverCommit(f.root, f.id, { message: 'publish PR branch' });
  assert.deepEqual(deliverPr(f.root, f.id, packet, { dryRun: true }).args, buildPrArgs(packet));
  deliverPush(f.root, f.id, { branch: 'delivery-test' });
  const seen = []; const result = deliverPr(f.root, f.id, packet, { runner: (args) => { seen.push(args); return 'https://example.invalid/pr/1'; } });
  assert.equal(result.url, 'https://example.invalid/pr/1'); assert.deepEqual(seen[0], buildPrArgs(packet));
  const pending = fixture(t, 'review'); assert.throws(() => deliverPr(pending.root, pending.id, packet, { dryRun: true }), /done/i);
});

test('all delivery operations refuse tasks not accepted as done', (t) => {
  const f = fixture(t, 'review');
  assert.throws(() => deliverCommit(f.root, f.id, { message: 'x' }), /done/i);
  assert.throws(() => deliverPush(f.root, f.id, { branch: 'main' }), /done/i);
  assert.throws(() => deliverPr(f.root, f.id, { branch: 'main', base: 'main', title: 'x' }, { dryRun: true }), /done/i);
});

test('completion report counts ledger tasks and operator supports commit and report', (t) => {
  const f = fixture(t); const report = completionReport(f.root);
  assert.equal(report.generated_from, 'ledger'); assert.equal(report.counts.done, 1); assert.equal(report.tasks[0].id, f.id);
  const packetPath = path.join(f.root, 'commit.json'); writeFileSync(packetPath, JSON.stringify({ message: 'cli delivery' }));
  const operator = fileURLToPath(new URL('./operator.mjs', import.meta.url));
  const commit = spawnSync(process.execPath, [operator, 'commit', f.id, 'commit.json'], { cwd: f.root, encoding: 'utf8' });
  assert.equal(commit.status, 0, commit.stderr); assert.match(JSON.parse(commit.stdout).commit, /^[0-9a-f]{40}$/);
  const cliReport = spawnSync(process.execPath, [operator, 'report'], { cwd: f.root, encoding: 'utf8' });
  assert.equal(cliReport.status, 0, cliReport.stderr); assert.equal(JSON.parse(cliReport.stdout).counts.done, 1);
});
