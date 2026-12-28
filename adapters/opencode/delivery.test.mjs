import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { digest, ledger } from './artifacts.mjs';
import { reconcileStatus } from './index.mjs';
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

test('changed accepted output is refused before delivery commit', (t) => {
  const f = fixture(t); writeFileSync(path.join(f.worktree, 'change.txt'), 'changed after acceptance\\n');
  assert.throws(() => deliverCommit(f.root, f.id, { message: 'must refuse' }), /Accepted output content changed/);
});

test('push and PR remain bound to the persisted delivery commit and remote branch SHA', (t) => {
  const f = fixture(t); const delivery = deliverCommit(f.root, f.id, { message: 'bind commit' });
  const packet = { branch: 'delivery-test', base: 'main', title: 'A delivery' };
  assert.throws(() => deliverPr(f.root, f.id, packet, { runner: () => assert.fail('runner called before push') }), /pushed delivery/i);
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-m', 'unexpected'], { cwd: f.worktree });
  assert.notEqual(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: f.worktree, encoding: 'utf8' }).trim(), delivery.commit);
  assert.throws(() => deliverPush(f.root, f.id, { branch: 'delivery-test' }), /HEAD differs/);
});

test('PR refuses a remote branch SHA that differs from the delivered commit', (t) => {
  const f = fixture(t); const delivery = deliverCommit(f.root, f.id, { message: 'publish' });
  deliverPush(f.root, f.id, { branch: 'delivery-test' });
  execFileSync('git', ['update-ref', 'refs/heads/delivery-test', delivery.commit === execFileSync('git', ['rev-parse', 'HEAD^'], { cwd: f.worktree, encoding: 'utf8' }).trim() ? delivery.commit : execFileSync('git', ['rev-parse', 'HEAD^'], { cwd: f.worktree, encoding: 'utf8' }).trim()], { cwd: f.remote });
  let called = false;
  assert.throws(() => deliverPr(f.root, f.id, { branch: 'delivery-test', base: 'main', title: 'x' }, { runner: () => { called = true; } }), /remote branch does not match/i);
  assert.equal(called, false);
});

test('commit paths and pre-staged files reject pathspecs and out-of-scope input', (t) => {
  for (const paths of [['../x'], ['C:/x'], ['/x'], ['src/*.ts'], [':!'], []]) {
    const f = fixture(t); assert.throws(() => deliverCommit(f.root, f.id, { message: 'bad path', paths }), /paths/i);
  }
  const f = fixture(t); writeFileSync(path.join(f.worktree, 'outside.txt'), 'outside');
  execFileSync('git', ['add', 'outside.txt'], { cwd: f.worktree });
  assert.throws(() => deliverCommit(f.root, f.id, { message: 'unexpected stage', paths: ['change.txt'] }), /pre-staged|no longer matches/i);
});

test('push and PR reject unsafe or unconfigured remotes and invalid branch refs', (t) => {
  const f = fixture(t); deliverCommit(f.root, f.id, { message: 'validation' });
  for (const remote of ['--force', '-oProxyCommand=x', 'missing-remote'])
    assert.throws(() => deliverPush(f.root, f.id, { branch: 'delivery-test', remote }), /remote/i);
  for (const branch of ['foo.lock', 'foo.', 'foo/.bar', 'foo..bar']) {
    assert.throws(() => deliverPush(f.root, f.id, { branch }), /branch/i);
    assert.throws(() => buildPrArgs({ branch, base: 'main', title: 'x' }), /branch/i);
  }
});

test('all delivery operations refuse tasks not accepted as done', (t) => {
  const f = fixture(t, 'review');
  assert.throws(() => deliverCommit(f.root, f.id, { message: 'x' }), /done/i);
  assert.throws(() => deliverPush(f.root, f.id, { branch: 'main' }), /done/i);
  assert.throws(() => deliverPr(f.root, f.id, { branch: 'main', base: 'main', title: 'x' }, { dryRun: true }), /done/i);
});

test('framework_status reconciliation seam reconciles an executor session without a review', (t) => {
  const f = fixture(t, 'in_progress');
  const session = 'ses_status_test';
  ledger(f.root, f.id).update((record) => {
    record.attempts.one.sessionID = session; record.attempts.one.status = 'running';
  });
  const result = reconcileStatus(f.root, f.id, 'one', { id: session, outcome: 'succeeded', time: { idle: 10, busy: 0 } });
  assert.equal(result.status, 'succeeded');
  assert.equal(ledger(f.root, f.id).read().status, 'review');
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
