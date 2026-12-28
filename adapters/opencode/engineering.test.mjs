import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import { digest } from './artifacts.mjs';
import { PROVIDERS, captureUi, loadProfile, resolveNodeExecutable, runCheck, startApp, stopApp, waitReady } from './engineering.mjs';
import { executorPermissions, reviewPermissions } from './governance.mjs';

const NODE = process.execPath;

function fixture(t) {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'framework-eng-test-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const worktree = path.join(root, 'worktree');
  mkdirSync(worktree, { recursive: true });
  const profile = {
    schema_version: '1.0',
    task_id: 'TASK-001',
    attempt_id: 'attempt-1',
    environment_id: 'env-1',
    worktree,
    checks: {
      ok: { command: NODE, args: ['-e', "process.stdout.write('hello-check')"] },
      fail: { command: NODE, args: ['-e', 'process.exit(3)'] },
      slow: { command: NODE, args: ['-e', 'setTimeout(() => {}, 10000)'], timeout_ms: 300 },
    },
    app: { command: NODE, args: ['-e', 'setInterval(() => {}, 1000)'], readiness_url: 'http://127.0.0.1:1/', timeout_ms: 5_000 },
    capture: { viewport: { width: 800, height: 600 } },
  };
  return { root, worktree, profile };
}

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function close(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

test('runCheck success records succeeded operation, domain_ok, evidence file and matching hashes', async (t) => {
  const f = fixture(t);
  const result = await runCheck({ root: f.root, profile: f.profile, checkId: 'ok' });
  assert.equal(result.status, 'succeeded');
  assert.equal(result.exit_code, 0);
  assert.equal(result.domain_ok, true);
  assert.equal(result.task_id, 'TASK-001');
  assert.equal(result.attempt_id, 'attempt-1');
  assert.equal(result.source_commit, null);
  const resultFile = path.join(f.root, 'execution-history/opencode/TASK-001/operations', `${result.correlation_id}.json`);
  assert.equal(existsSync(resultFile), true);
  assert.deepEqual(JSON.parse(readFileSync(resultFile, 'utf8')).correlation_id, result.correlation_id);
  const stdoutArtifact = result.artifacts.find((a) => a.kind === 'stdout-log');
  assert.ok(stdoutArtifact);
  assert.equal(readFileSync(path.join(f.root, stdoutArtifact.path), 'utf8'), 'hello-check');
  assert.equal(stdoutArtifact.hash, digest('hello-check'));
});

test('runCheck domain failure keeps operation succeeded with exit_code and domain_ok false', async (t) => {
  const f = fixture(t);
  const result = await runCheck({ root: f.root, profile: f.profile, checkId: 'fail' });
  assert.equal(result.status, 'succeeded');
  assert.equal(result.exit_code, 3);
  assert.equal(result.domain_ok, false);
});

test('runCheck unknown checkId is unavailable and does not throw', async (t) => {
  const f = fixture(t);
  const result = await runCheck({ root: f.root, profile: f.profile, checkId: 'does-not-exist' });
  assert.equal(result.status, 'unavailable');
  assert.equal(result.exit_code, null);
  assert.equal(result.domain_ok, null);
});

test('runCheck timeout is timed_out', async (t) => {
  const f = fixture(t);
  const started = Date.now();
  const result = await runCheck({ root: f.root, profile: f.profile, checkId: 'slow' });
  assert.equal(result.status, 'timed_out');
  assert.ok(Date.now() - started < 5_000);
});

test('waitReady succeeds against a live local server matching readiness text', async (t) => {
  const f = fixture(t);
  const server = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ready-ok'); });
  t.after(() => close(server));
  const port = await listen(server);
  f.profile.app = { ...f.profile.app, readiness_url: `http://127.0.0.1:${port}/ready`, readiness_text: 'ready-ok', timeout_ms: 5_000 };
  const result = await waitReady({ root: f.root, profile: f.profile });
  assert.equal(result.status, 'succeeded');
  assert.equal(result.http_status, 200);
  assert.ok(result.attempts >= 1);
  assert.equal(existsSync(path.join(f.root, 'execution-history/opencode/TASK-001/operations', `${result.correlation_id}.json`)), true);
});

test('waitReady with nobody listening times out without hanging', async (t) => {
  const f = fixture(t);
  const probe = createServer();
  const port = await listen(probe);
  await close(probe);
  f.profile.app = { ...f.profile.app, readiness_url: `http://127.0.0.1:${port}/`, timeout_ms: 1_200 };
  const result = await waitReady({ root: f.root, profile: f.profile });
  assert.equal(result.status, 'timed_out');
  assert.ok(result.attempts >= 1);
  assert.ok(result.elapsed_ms >= 1000);
});

test('startApp records runtime state and stopApp kills the pid and clears it', async (t) => {
  const f = fixture(t);
  let pid;
  t.after(() => { if (pid) { try { process.kill(pid, 'SIGKILL'); } catch { /* already stopped */ } } });
  const started = await startApp({ root: f.root, profile: f.profile });
  assert.equal(started.status, 'succeeded');
  assert.equal(typeof started.pid, 'number');
  pid = started.pid;
  const runtimeFile = path.join(f.root, 'execution-history/opencode/TASK-001/app-runtime.json');
  assert.equal(existsSync(runtimeFile), true);
  assert.equal(JSON.parse(readFileSync(runtimeFile, 'utf8')).pid, pid);
  assert.equal(started.domain_ok, null);
  const stopped = await stopApp({ root: f.root, profile: f.profile });
  assert.equal(stopped.status, 'succeeded');
  assert.equal(stopped.pid, pid);
  assert.equal(existsSync(runtimeFile), false);
  assert.throws(() => process.kill(pid, 0));
  pid = undefined;
});

test('captureUi uses PATH Node in an embedded runtime but preserves standalone Node', () => {
  assert.equal(resolveNodeExecutable('C:\\\\runtime\\\\opencode.exe', 'win32'), 'node');
  assert.equal(resolveNodeExecutable('C:\\\\nodejs\\\\node.exe', 'win32'), 'C:\\\\nodejs\\\\node.exe');
  assert.equal(resolveNodeExecutable('/usr/bin/opencode', 'linux'), 'node');
  assert.equal(resolveNodeExecutable('/usr/local/bin/node', 'linux'), '/usr/local/bin/node');
});

test('captureUi collects screenshot and report artifacts with matching hashes', async (t) => {
  const f = fixture(t);
  const script = path.join(f.worktree, 'capture.mjs');
  writeFileSync(script, `
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const [, , baseUrl, outDir] = process.argv;
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, 'screenshot.png'), 'fake-png-bytes');
writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ title: 'Fake UI', base_url: baseUrl, console_error_count: 0, failed_request_count: 0 }));
`);
  f.profile.capture = { script, viewport: { width: 800, height: 600 } };
  f.profile.app = { ...f.profile.app, readiness_url: 'http://127.0.0.1:1234/some/path?x=1' };
  const result = await captureUi({ root: f.root, profile: f.profile });
  assert.equal(result.status, 'succeeded');
  assert.equal(result.exit_code, 0);
  assert.equal(result.domain?.title, 'Fake UI');
  assert.equal(result.domain?.console_error_count, 0);
  const screenshot = result.artifacts.find((a) => a.kind === 'screenshot');
  const report = result.artifacts.find((a) => a.kind === 'report');
  assert.ok(screenshot && report);
  for (const artifact of [screenshot, report]) {
    assert.equal(artifact.hash, digest(readFileSync(path.join(f.root, artifact.path))));
    assert.ok(artifact.path.startsWith('execution-history/opencode/TASK-001/ui/'));
  }
  assert.ok(result.artifacts.every((a) => a.path.startsWith('execution-history/')));
});

test('captureUi without a capture script is unavailable', async (t) => {
  const f = fixture(t);
  f.profile.app = { ...f.profile.app, readiness_url: 'http://127.0.0.1:1234/' };
  const result = await captureUi({ root: f.root, profile: f.profile });
  assert.equal(result.status, 'unavailable');
});

test('provider descriptors and a runCheck result validate against the engineering capability schema', async (t) => {
  const f = fixture(t);
  const schema = JSON.parse(readFileSync(new URL('../../specifications/schemas/engineering-capability.schema.json', import.meta.url), 'utf8'));
  const validate = new Ajv({ strict: false, validateFormats: false }).compile(schema);
  assert.equal(validate({ schema_version: '1.0', providers: PROVIDERS }), true, JSON.stringify(validate.errors));
  const result = await runCheck({ root: f.root, profile: f.profile, checkId: 'ok' });
  assert.equal(validate({ schema_version: '1.0', capability_results: [result] }), true, JSON.stringify(validate.errors));
  const providerIds = PROVIDERS.map((p) => p.provider_id);
  for (const id of ['repository.workspace', 'shell.process.execute', 'build.test.run', 'application.lifecycle', 'browser.ui.verify', 'evidence.collect']) {
    assert.ok(providerIds.includes(id), id);
  }
  assert.ok(PROVIDERS.every((p) => p.status === 'declared'));
});

test('loadProfile reads a JSON profile relative to root', (t) => {
  const f = fixture(t);
  mkdirSync(path.join(f.root, 'capabilities'), { recursive: true });
  writeFileSync(path.join(f.root, 'capabilities/photo-app.profile.json'), JSON.stringify(f.profile));
  const loaded = loadProfile(f.root, 'capabilities/photo-app.profile.json');
  assert.equal(loaded.task_id, 'TASK-001');
  assert.equal(loaded.checks.ok.command, NODE);
});

test('managed agent permissions still deny shell and execute by default', () => {
  const effect = (rules, action, resource = '*') => rules.findLast((rule) =>
    ['*', action].includes(rule.action) && ['*', resource].includes(rule.resource)).effect;
  for (const action of ['shell', 'bash', 'execute', 'edit', 'subagent']) {
    assert.equal(effect(reviewPermissions, action), 'deny', `review ${action}`);
  }
  const executor = executorPermissions(['src/a.ts']);
  for (const action of ['shell', 'bash', 'execute']) {
    assert.equal(effect(executor, action), 'deny', `executor ${action}`);
  }
  assert.equal(effect(executor, 'edit', 'src/a.ts'), 'allow');
  assert.equal(effect(executor, 'edit', 'src/b.ts'), 'deny');
});
