import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateDependencyIntegration } from './dependency-integration.mjs';

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function fixture(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'dependency-integration-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const upstream = path.join(root, 'upstream'); mkdirSync(upstream);
  git(root, 'init', '-q', upstream); git(upstream, 'config', 'user.email', 'test@example.invalid'); git(upstream, 'config', 'user.name', 'Test');
  writeFileSync(path.join(upstream, 'out.txt'), 'accepted\n'); git(upstream, 'add', '.'); git(upstream, 'commit', '-qm', 'upstream delivery');
  const commit = git(upstream, 'rev-parse', 'HEAD');
  const object = git(upstream, 'rev-parse', `${commit}:out.txt`);
  const mode = git(upstream, 'ls-tree', commit, '--', ':(literal)out.txt').split(' ')[0];
  const delivery = { commit, tree: git(upstream, 'rev-parse', `${commit}^{tree}`), accepted: { 'out.txt': { type: 'blob', mode, object } } };
  const dependent = path.join(root, 'dependent'); git(upstream, 'worktree', 'add', '-q', '-b', 'dependent', dependent, commit);
  return { upstream, dependent, delivery };
}
const validate = (f) => validateDependencyIntegration({ dependencyId: 'dep-1', upstreamWorkspace: f.upstream,
  upstreamRepository: f.upstream, delivery: f.delivery, dependentWorkspace: f.dependent, dependentBase: git(f.dependent, 'rev-parse', 'HEAD') });

test('accepts a dependent base containing the exact upstream delivery', (t) => { const f = fixture(t); assert.equal(validate(f).commit, f.delivery.commit); });
test('rejects an unintegrated delivery commit', (t) => {
  const f = fixture(t); git(f.dependent, 'checkout', '-q', '--orphan', 'independent');
  git(f.dependent, 'rm', '-rfq', '.'); writeFileSync(path.join(f.dependent, 'other.txt'), 'other'); git(f.dependent, 'add', '.'); git(f.dependent, 'commit', '-qm', 'unrelated');
  assert.throws(() => validate(f), /dep-1.*commit.*not an ancestor/i);
});
test('rejects a later changed or deleted accepted file', (t) => {
  for (const action of ['change', 'delete']) {
    const f = fixture(t);
    if (action === 'change') writeFileSync(path.join(f.dependent, 'out.txt'), 'changed\n');
    else git(f.dependent, 'rm', '-q', 'out.txt');
    git(f.dependent, 'add', '-A'); git(f.dependent, 'commit', '-qm', action);
    assert.throws(() => validate(f), /dep-1.*out\.txt.*certified regular tree entry/i);
  }
});
test('accepts a canonical primary repository with a linked upstream workspace', (t) => {
  const f = fixture(t); const linked = path.join(path.dirname(f.upstream), 'upstream-linked');
  git(f.upstream, 'worktree', 'add', '-q', '--detach', linked, f.delivery.commit);
  assert.equal(validateDependencyIntegration({ dependencyId: 'dep-primary', upstreamWorkspace: linked, upstreamRepository: f.upstream,
    delivery: f.delivery, dependentWorkspace: f.dependent, dependentBase: git(f.dependent, 'rev-parse', 'HEAD') }).commit, f.delivery.commit);
});
test('rejects a directory at a certified accepted-deletion path', (t) => {
  const f = fixture(t); git(f.upstream, 'rm', '-q', 'out.txt'); git(f.upstream, 'commit', '-qm', 'accepted deletion');
  f.delivery = { commit: git(f.upstream, 'rev-parse', 'HEAD'), tree: git(f.upstream, 'rev-parse', 'HEAD^{tree}'), accepted: { 'out.txt': { type: 'absent' } } };
  git(f.dependent, 'rm', '-q', 'out.txt'); mkdirSync(path.join(f.dependent, 'out.txt')); writeFileSync(path.join(f.dependent, 'out.txt', 'child'), 'not absent');
  git(f.dependent, 'add', '-A'); git(f.dependent, 'commit', '-qm', 'replace deleted file with directory');
  git(f.dependent, 'merge', '--no-edit', f.delivery.commit);
  assert.throws(() => validate(f), /dep-1.*out\.txt.*accepted deletion/i);
});
test('rejects forged accepted map entries and empty certification', (t) => {
  const f = fixture(t); f.delivery = { ...f.delivery, accepted: { 'out.txt': { type: 'blob', mode: '100644', object: '0'.repeat(f.delivery.accepted['out.txt'].object.length) } } };
  assert.throws(() => validate(f), /dep-1.*out\.txt.*delivered commit/i);
  f.delivery = { ...f.delivery, accepted: {} };
  assert.throws(() => validate(f), /accepted map is empty/i);
});
test('accepts an explicitly certified accepted deletion', (t) => {
  const f = fixture(t); git(f.upstream, 'rm', '-q', 'out.txt'); git(f.upstream, 'commit', '-qm', 'accepted deletion');
  f.delivery = { commit: git(f.upstream, 'rev-parse', 'HEAD'), tree: git(f.upstream, 'rev-parse', 'HEAD^{tree}'), accepted: { 'out.txt': { type: 'absent' } } };
  git(f.dependent, 'merge', '--no-edit', f.delivery.commit);
  assert.equal(validate(f).commit, f.delivery.commit);
});
