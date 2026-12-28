import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { digest, relativeFile } from './artifacts.mjs';

// Engineering capability providers (specifications/architecture/engineering-capability-architecture.md).
// Operator-side only: managed OpenCode agents keep having no shell/execute access (governance.mjs, unchanged).
// Evidence is written under <root>/execution-history/... only, never into the project worktree.

export const DEFAULT_PROFILE_REF = 'capabilities/photo-app.profile.json';
const PROVIDER_VERSION = '1.0.0';
const MAX_STREAM_BYTES = 1_000_000;
const BASE_ENV_KEYS = ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'LOCALAPPDATA'];

const descriptor = (partial) => ({
  schema_version: '1.0',
  status: 'declared',
  ...partial,
});

export const PROVIDERS = [
  descriptor({
    provider_id: 'repository.workspace',
    provider_version: PROVIDER_VERSION,
    capabilities: [
      { id: 'repository.workspace.inspect', versions: ['1.0'], operations: ['inspect', 'status', 'diff'] },
      { id: 'repository.workspace.revision', versions: ['1.0'], operations: ['resolve_commit'] },
    ],
    invocation_kind: 'cli',
    implementation_ref: 'git CLI (argv array, no shell) via adapters/opencode/engineering.mjs',
    environment_constraints: { os: ['win32', 'linux', 'darwin'], workspace: 'local filesystem path, git repository optional for revision resolution' },
    permissions: { read: 'worktree', write: 'none in this provider', network: 'none', secrets: 'none' },
    operational_limits: { timeout_ms: 10_000, concurrency: 'operator-serialized' },
    evidence_support: { artifacts: ['source_commit'], retrieval: 'operation result JSON under execution-history/opencode/<task_id>/operations/' },
    limitations: ['Revision resolution returns null when the worktree is not a git repository; no worktree creation/deletion in this provider.'],
  }),
  descriptor({
    provider_id: 'shell.process.execute',
    provider_version: PROVIDER_VERSION,
    capabilities: [
      { id: 'shell.process.execute', versions: ['1.0'], operations: ['execute'] },
    ],
    invocation_kind: 'operator-process',
    implementation_ref: 'this runner: child_process.spawn with argv array + explicit cwd (no shell string)',
    environment_constraints: { os: ['win32', 'linux', 'darwin'], workspace: 'profile worktree (absolute path)' },
    permissions: { read: 'worktree', write: 'worktree via the profile command itself', network: 'as the profile command requires', secrets: 'never logged; env allowlist only' },
    operational_limits: { timeout_ms: 'per-check timeout_ms, default 120000', stdout_stderr_cap_bytes: MAX_STREAM_BYTES, cancellation: 'timeout kills the process' },
    evidence_support: { artifacts: ['stdout-log', 'stderr-log', 'operation-result'], retrieval: 'execution-history/opencode/<task_id>/operations/<correlation_id>.*' },
    limitations: [
      'Operator-only: managed agents are denied shell/execute in governance.mjs (reviewPermissions/executorPermissions).',
      'Commands come only from the static operator profile allowlist, never from free-form managed-agent input.',
      'On win32, .cmd/.bat commands (e.g. npm.cmd) run via ComSpec /d /s /c with quoted argv; profile args must not contain cmd metacharacters (%VAR%, &, |).',
    ],
  }),
  descriptor({
    provider_id: 'build.test.run',
    provider_version: PROVIDER_VERSION,
    capabilities: [
      { id: 'build.test.run', versions: ['1.0'], operations: ['run_check'] },
    ],
    invocation_kind: 'project-script',
    implementation_ref: 'project scripts named in profile.checks, executed by shell.process.execute',
    environment_constraints: { workspace: 'profile worktree', dependencies: 'project dependencies must already be installed by the project workflow' },
    permissions: { read: 'worktree', write: 'as the project script itself performs', network: 'as the project script requires', secrets: 'none logged' },
    operational_limits: { timeout_ms: 'per-check timeout_ms, default 120000', stdout_stderr_cap_bytes: MAX_STREAM_BYTES },
    evidence_support: { artifacts: ['stdout-log', 'stderr-log', 'operation-result'], retrieval: 'execution-history/opencode/<task_id>/operations/<correlation_id>.*' },
    limitations: ['Declaration only (status declared): a check proves support only when it actually runs successfully.', 'Unknown checkId is reported unavailable, never silently skipped.'],
  }),
  descriptor({
    provider_id: 'application.lifecycle',
    provider_version: PROVIDER_VERSION,
    capabilities: [
      { id: 'application.lifecycle.start', versions: ['1.0'], operations: ['start'] },
      { id: 'application.lifecycle.readiness', versions: ['1.0'], operations: ['wait_ready'] },
      { id: 'application.lifecycle.stop', versions: ['1.0'], operations: ['stop'] },
    ],
    invocation_kind: 'operator-process',
    implementation_ref: 'profile.app command spawned detached by this runner; readiness via HTTP fetch of profile.app.readiness_url',
    environment_constraints: { workspace: 'profile worktree', network: 'localhost app port from profile', services: 'none beyond the app process itself' },
    permissions: { read: 'worktree', write: 'app process may write as it normally does', network: 'localhost readiness fetch only' },
    operational_limits: { readiness_timeout_ms: 'profile.app.timeout_ms, default 30000', readiness_interval_ms: 500 },
    evidence_support: { artifacts: ['app-log', 'operation-result'], retrieval: 'execution-history/opencode/<task_id>/app.log and app-runtime.json' },
    limitations: ['start succeeding only means the process spawned; readiness is a separate wait_ready operation and is never implied by start.', 'stopApp kills by recorded pid (taskkill /T /F on win32, SIGTERM otherwise); a pid reused by another process is a known local-runner risk.'],
  }),
  descriptor({
    provider_id: 'browser.ui.verify',
    provider_version: PROVIDER_VERSION,
    capabilities: [
      { id: 'browser.ui.verify', versions: ['1.0'], operations: ['capture_screenshot', 'inspect'] },
      { id: 'browser.session.capture_screenshot', versions: ['1.0'], operations: ['capture_screenshot'] },
    ],
    invocation_kind: 'project-script',
    implementation_ref: 'project capture script profile.capture.script run as [node, script, baseUrl, outDir, width, height]',
    environment_constraints: { workspace: 'profile worktree', browser: 'whatever the project capture script uses', network: 'app base URL over localhost' },
    permissions: { read: 'worktree capture script', write: 'evidence outDir under execution-history only', network: 'app base URL only' },
    operational_limits: { timeout_ms: 'profile.capture.timeout_ms, default 60000' },
    evidence_support: { artifacts: ['screenshot', 'report', 'stdout-log', 'stderr-log'], retrieval: 'execution-history/opencode/<task_id>/ui/<correlation_id>/' },
    limitations: ['Depends on the project capture script named in the profile; this provider does not launch a browser itself.', 'Screenshot is evidence, not proof of correctness: pair it with report/console/network findings and build/test outcomes (spec section 9.3).'],
  }),
  descriptor({
    provider_id: 'evidence.collect',
    provider_version: PROVIDER_VERSION,
    capabilities: [
      { id: 'evidence.collect', versions: ['1.0'], operations: ['collect', 'hash'] },
    ],
    invocation_kind: 'filesystem',
    implementation_ref: 'filesystem writes under <root>/execution-history/opencode/<task_id>/ via artifacts.mjs relativeFile/digest',
    environment_constraints: { workspace: 'framework root (not the project worktree)' },
    permissions: { read: 'execution-history', write: 'execution-history only', network: 'none', secrets: 'none stored' },
    operational_limits: { hash: 'sha256 hex via digest()' },
    evidence_support: { artifacts: ['operation-result', 'stdout-log', 'stderr-log', 'app-log', 'screenshot', 'report'], retrieval: 'execution-history/opencode/<task_id>/** with provenance in each operation result' },
    limitations: ['Evidence does not survive a source change: if source changes after a check, that result no longer proves the later revision (spec section 9.2).', 'Logs are capped at 1MB per stream in memory (flagged truncated); the project script report remains the domain record.'],
  }),
];

const providerFor = (providerId) => PROVIDERS.find((p) => p.provider_id === providerId);

const sanitizeId = (value, fallback = 'unknown') => {
  const cleaned = String(value ?? '').replace(/[^A-Za-z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || fallback;
};

export function loadProfile(root, profileRef) {
  const ref = profileRef || DEFAULT_PROFILE_REF;
  const file = path.isAbsolute(ref) ? ref : path.resolve(root, ref);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`PROFILE_INVALID: cannot read profile ${ref}: ${error.message}`, { cause: error });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`PROFILE_INVALID: profile ${ref} must be a JSON object`);
  }
  return parsed;
}

const asProfile = (root, profile, profileRef) => {
  if (typeof profile === 'string') return loadProfile(root, profile);
  if (profile && typeof profile === 'object') return profile;
  if (profileRef) return loadProfile(root, profileRef);
  throw new Error('PROFILE_INVALID: no profile object or profileRef supplied');
};

const worktreeOf = (root, profile) => {
  const wt = profile?.worktree;
  if (!wt) return root;
  return path.isAbsolute(wt) ? wt : path.resolve(root, wt);
};

function buildEnv(extra) {
  const env = {};
  for (const key of BASE_ENV_KEYS) {
    if (typeof process.env[key] === 'string') env[key] = process.env[key];
  }
  if (extra && typeof extra === 'object') {
    for (const [key, value] of Object.entries(extra)) {
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && value != null) env[key] = String(value);
    }
  }
  return env;
}

const envKeysOf = (extra) => (extra && typeof extra === 'object' ? Object.keys(extra).filter((k) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) : []);

function quoteCmdArg(arg) {
  const s = String(arg);
  if (/^[A-Za-z0-9_.\-/:\\@+=,]+$/.test(s)) return s;
  return `"${s.replace(/"/g, '\\"')}"`;
}

// On win32, .cmd/.bat shims (npm.cmd etc.) cannot be spawned directly; run via ComSpec with quoted argv.
function resolveSpawn(command, args) {
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(String(command))) {
    const comspec = process.env.ComSpec || 'cmd.exe';
    const inner = [String(command), ...args.map((a) => String(a))].map(quoteCmdArg).join(' ');
    return { file: comspec, args: ['/d', '/s', '/c', `"${inner}"`], windowsVerbatimArguments: true };
  }
  return { file: String(command), args: args.map((a) => String(a)), windowsVerbatimArguments: false };
}

export function spawnCollect(command, args = [], { cwd, env, timeoutMs = 120_000 } = {}) {
  return new Promise((resolve) => {
    const resolved = resolveSpawn(command, args);
    const child = spawn(resolved.file, resolved.args, {
      cwd, env, shell: false, windowsHide: true, windowsVerbatimArguments: resolved.windowsVerbatimArguments,
    });
    const chunks = { stdout: [], stderr: [] };
    const sizes = { stdout: 0, stderr: 0 };
    const truncated = { stdout: false, stderr: false };
    let timedOut = false;
    let spawnError = null;
    let grace = null;
    const collect = (stream, chunk) => {
      if (sizes[stream] >= MAX_STREAM_BYTES) { truncated[stream] = true; return; }
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      const room = MAX_STREAM_BYTES - sizes[stream];
      if (buf.length > room) { chunks[stream].push(buf.subarray(0, room)); sizes[stream] += room; truncated[stream] = true; }
      else { chunks[stream].push(buf); sizes[stream] += buf.length; }
    };
    child.stdout?.on('data', (c) => collect('stdout', c));
    child.stderr?.on('data', (c) => collect('stderr', c));
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch { /* already gone */ }
      grace = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* already gone */ } }, 1000);
      grace.unref?.();
    }, Math.max(1, Number(timeoutMs) || 120_000));
    child.on('error', (error) => { spawnError = error; });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (grace) clearTimeout(grace);
      resolve({
        exit_code: spawnError ? null : (typeof code === 'number' ? code : null),
        signal: signal ?? null,
        stdout: Buffer.concat(chunks.stdout).toString('utf8'),
        stderr: Buffer.concat(chunks.stderr).toString('utf8'),
        truncated,
        timed_out: timedOut,
        spawn_error: spawnError,
      });
    });
  });
}

function resolveSourceCommit(worktree) {
  try {
    const out = execFileSync('git', ['-C', worktree, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'pipe'] });
    return out.trim() || null;
  } catch {
    return null;
  }
}

export function resolveNodeExecutable(executable = process.execPath, platform = process.platform) {
  const executableName = (platform === 'win32' ? path.win32 : path.posix).basename(executable).toLowerCase();
  return executableName === 'node' || executableName === 'node.exe' ? executable : 'node';
}

const relPosix = (root, absolute) => path.relative(root, absolute).split(path.sep).join('/');

function evidencePath(root, ...segments) {
  const rel = ['execution-history', 'opencode', ...segments].join('/');
  return relativeFile(root, rel);
}

function operationsDir(root, taskId) {
  const dir = evidencePath(root, sanitizeId(taskId), 'operations');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function artifactFor(root, absolute, kind) {
  let hash = null;
  try { hash = existsSync(absolute) && statSync(absolute).isFile() ? digest(readFileSync(absolute)) : null; } catch { hash = null; }
  return { path: relPosix(root, absolute), hash, kind };
}

function writeOperationResult(root, taskId, correlationId, result) {
  const dir = operationsDir(root, taskId);
  const file = path.join(dir, `${correlationId}.json`);
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  return file;
}

function baseResult({ profile, taskIdOverride, capabilityId, providerId, operation, commandRef, cwd, parameters = {}, correlationId }) {
  const started = new Date();
  const provider = providerFor(providerId);
  return {
    result: {
      schema_version: '1.0',
      capability_id: capabilityId,
      provider_id: providerId,
      provider_version: provider?.provider_version ?? PROVIDER_VERSION,
      operation,
      correlation_id: correlationId ?? randomUUID(),
      status: 'failed',
      exit_code: null,
      domain_ok: null,
      started_at: started.toISOString(),
      finished_at: started.toISOString(),
      duration_ms: 0,
      command_ref: commandRef,
      cwd: cwd ?? null,
      source_commit: null,
      task_id: taskIdOverride ?? profile?.task_id ?? 'unknown',
      task_revision: profile?.task_revision ?? null,
      attempt_id: profile?.attempt_id ?? null,
      environment_id: profile?.environment_id ?? null,
      artifacts: [],
      diagnostics: {},
      parameters,
    },
    started,
  };
}

function finishResult(ctx, { status, exitCode = null, domainOk = null, diagnostics = {}, artifacts = [], extra = {}, ...rest }) {
  const finished = new Date();
  Object.assign(ctx.result, {
    status, exit_code: exitCode, domain_ok: domainOk,
    finished_at: finished.toISOString(),
    duration_ms: Math.max(0, finished.getTime() - ctx.started.getTime()),
    diagnostics, artifacts, ...extra, ...rest,
  });
  return ctx.result;
}

const shortError = (error) => String(error?.message ?? error).slice(0, 500);

async function runScriptOperation({ root, profile, taskIdOverride, capabilityId, providerId, operation, commandRef, argv, cwd, envExtra, timeoutMs, parameters, correlationId }) {
  const ctx = baseResult({ profile, taskIdOverride, capabilityId, providerId, operation, commandRef, cwd, parameters, correlationId });
  ctx.result.source_commit = resolveSourceCommit(cwd);
  const taskId = ctx.result.task_id;
  const run = await spawnCollect(argv[0], argv.slice(1), { cwd, env: buildEnv(envExtra), timeoutMs });
  const dir = operationsDir(root, taskId);
  const stdoutFile = path.join(dir, `${ctx.result.correlation_id}.stdout.log`);
  const stderrFile = path.join(dir, `${ctx.result.correlation_id}.stderr.log`);
  writeFileSync(stdoutFile, run.stdout);
  writeFileSync(stderrFile, run.stderr);
  const artifacts = [artifactFor(root, stdoutFile, 'stdout-log'), artifactFor(root, stderrFile, 'stderr-log')];
  const diagnostics = {
    stdout_path: relPosix(root, stdoutFile),
    stderr_path: relPosix(root, stderrFile),
    stdout_truncated: run.truncated.stdout,
    stderr_truncated: run.truncated.stderr,
  };
  let status;
  let domainOk;
  if (run.spawn_error) {
    status = 'unavailable'; domainOk = null; diagnostics.error = shortError(run.spawn_error);
  } else if (run.timed_out) {
    status = 'timed_out'; domainOk = null; diagnostics.error = `Timed out after ${timeoutMs}ms`;
  } else if (run.exit_code === null) {
    status = 'failed'; domainOk = false; diagnostics.error = `Terminated by signal ${run.signal ?? 'unknown'}`;
  } else {
    status = 'succeeded'; domainOk = run.exit_code === 0;
  }
  const result = finishResult(ctx, { status, exitCode: run.exit_code, domainOk, diagnostics, artifacts });
  writeOperationResult(root, taskId, result.correlation_id, result);
  return { result, run };
}

export async function runCheck({ root, profile, profileRef, checkId, taskId } = {}) {
  const prof = asProfile(root, profile, profileRef);
  const worktree = worktreeOf(root, prof);
  const check = checkId ? prof?.checks?.[checkId] : undefined;
  const capabilityId = check?.capability_id ?? 'build.test.run';
  const providerId = check?.provider_id ?? capabilityId;
  const cwd = check?.cwd ? (path.isAbsolute(check.cwd) ? check.cwd : path.resolve(worktree, check.cwd)) : worktree;
  const parameters = {
    check_id: checkId ?? null,
    timeout_ms: check?.timeout_ms ?? 120_000,
    env_keys: envKeysOf(check?.env),
    args_count: Array.isArray(check?.args) ? check.args.length : 0,
  };
  if (!check || typeof check !== 'object' || !check.command) {
    const ctx = baseResult({ profile: prof, taskIdOverride: taskId, capabilityId, providerId, operation: 'run_check', commandRef: String(checkId ?? ''), cwd, parameters });
    ctx.result.source_commit = resolveSourceCommit(worktree);
    const result = finishResult(ctx, {
      status: 'unavailable', exitCode: null, domainOk: null,
      diagnostics: { error: `Check not found in profile: ${checkId}` },
    });
    writeOperationResult(root, result.task_id, result.correlation_id, result);
    return result;
  }
  const args = Array.isArray(check.args) ? check.args : [];
  const { result } = await runScriptOperation({
    root, profile: prof, taskIdOverride: taskId, capabilityId, providerId,
    operation: 'run_check', commandRef: String(checkId),
    argv: [check.command, ...args], cwd,
    envExtra: { ...(prof.env ?? {}), ...(check.env ?? {}) },
    timeoutMs: check.timeout_ms ?? 120_000, parameters,
  });
  return result;
}

export async function startApp({ root, profile, profileRef, taskId } = {}) {
  const prof = asProfile(root, profile, profileRef);
  const worktree = worktreeOf(root, prof);
  const cwd = prof?.app?.cwd ? (path.isAbsolute(prof.app.cwd) ? prof.app.cwd : path.resolve(worktree, prof.app.cwd)) : worktree;
  const parameters = {
    readiness_url: prof?.app?.readiness_url ?? null,
    timeout_ms: prof?.app?.timeout_ms ?? 30_000,
    env_keys: envKeysOf(prof?.app?.env),
  };
  const ctx = baseResult({ profile: prof, taskIdOverride: taskId, capabilityId: 'application.lifecycle.start', providerId: 'application.lifecycle', operation: 'start', commandRef: 'app', cwd, parameters });
  ctx.result.source_commit = resolveSourceCommit(worktree);
  const taskIdFinal = ctx.result.task_id;
  const app = prof?.app;
  if (!app?.command) {
    const result = finishResult(ctx, { status: 'unavailable', diagnostics: { error: 'profile.app.command is not configured' } });
    writeOperationResult(root, taskIdFinal, result.correlation_id, result);
    return result;
  }
  const taskDir = evidencePath(root, sanitizeId(taskIdFinal));
  mkdirSync(taskDir, { recursive: true });
  const logFile = path.join(taskDir, 'app.log');
  const logFd = openSync(logFile, 'a');
  const resolved = resolveSpawn(app.command, Array.isArray(app.args) ? app.args : []);
  const child = spawn(resolved.file, resolved.args, {
    cwd, env: buildEnv({ ...(prof.env ?? {}), ...(app.env ?? {}) }),
    detached: true, shell: false, windowsHide: true,
    windowsVerbatimArguments: resolved.windowsVerbatimArguments,
    stdio: ['ignore', logFd, logFd],
  });
  const spawnOutcome = await new Promise((resolvePromise) => {
    const timer = setTimeout(() => resolvePromise({ ok: true }), 250);
    child.once('spawn', () => { clearTimeout(timer); resolvePromise({ ok: true }); });
    child.once('error', (error) => { clearTimeout(timer); resolvePromise({ ok: false, error }); });
  });
  try { closeSync(logFd); } catch { /* child holds its own dup of the fd */ }
  if (!spawnOutcome.ok || child.pid == null) {
    const result = finishResult(ctx, {
      status: 'unavailable', pid: null,
      diagnostics: { error: shortError(spawnOutcome.error ?? new Error('app process did not spawn')), log_path: relPosix(root, logFile) },
      artifacts: [artifactFor(root, logFile, 'app-log')],
    });
    writeOperationResult(root, taskIdFinal, result.correlation_id, result);
    return result;
  }
  child.unref();
  const runtimeFile = path.join(taskDir, 'app-runtime.json');
  writeFileSync(runtimeFile, `${JSON.stringify({
    pid: child.pid,
    started_at: ctx.result.started_at,
    log_path: relPosix(root, logFile),
    readiness_url: app.readiness_url ?? null,
    task_id: taskIdFinal,
    correlation_id: ctx.result.correlation_id,
  }, null, 2)}\n`);
  const result = finishResult(ctx, {
    status: 'succeeded', domainOk: null, pid: child.pid,
    diagnostics: { log_path: relPosix(root, logFile), note: 'Process spawned; readiness is not claimed. Use wait-ready.' },
    artifacts: [artifactFor(root, logFile, 'app-log')],
  });
  writeOperationResult(root, taskIdFinal, result.correlation_id, result);
  return result;
}

export async function waitReady({ root, profile, profileRef, taskId } = {}) {
  const prof = asProfile(root, profile, profileRef);
  const worktree = worktreeOf(root, prof);
  const app = prof?.app ?? {};
  const timeoutMs = Math.max(1, Number(app.timeout_ms ?? 30_000) || 30_000);
  const parameters = {
    readiness_url: app.readiness_url ?? null,
    readiness_text_present: Boolean(app.readiness_text),
    timeout_ms: timeoutMs,
    port: app.port ?? null,
  };
  const ctx = baseResult({ profile: prof, taskIdOverride: taskId, capabilityId: 'application.lifecycle.readiness', providerId: 'application.lifecycle', operation: 'wait_ready', commandRef: 'app.readiness', cwd: worktree, parameters });
  ctx.result.source_commit = resolveSourceCommit(worktree);
  const taskIdFinal = ctx.result.task_id;
  if (!app.readiness_url) {
    const result = finishResult(ctx, { status: 'failed', domainOk: false, diagnostics: { error: 'profile.app.readiness_url is not configured' }, extra: { http_status: null, attempts: 0, elapsed_ms: 0 } });
    writeOperationResult(root, taskIdFinal, result.correlation_id, result);
    return result;
  }
  let attempts = 0;
  let lastHttpStatus = null;
  let lastError = null;
  const deadline = Date.now() + timeoutMs;
  let ready = false;
  while (Date.now() < deadline) {
    attempts += 1;
    const remaining = Math.max(1, deadline - Date.now());
    const controller = new AbortController();
    const abortTimer = setTimeout(() => controller.abort(), Math.min(2_000, remaining));
    try {
      const response = await fetch(app.readiness_url, { signal: controller.signal, redirect: 'follow' });
      lastHttpStatus = response.status;
      const body = await response.text().catch(() => '');
      if (response.ok && (!app.readiness_text || body.includes(String(app.readiness_text)))) { ready = true; break; }
      lastError = response.ok ? 'readiness_text not found in body' : `HTTP ${response.status}`;
    } catch (error) {
      lastError = shortError(error);
    } finally {
      clearTimeout(abortTimer);
    }
    if (Date.now() >= deadline) break;
    await new Promise((r) => setTimeout(r, Math.min(500, Math.max(1, deadline - Date.now()))));
  }
  const elapsedMs = Math.max(0, Date.now() - ctx.started.getTime());
  const result = finishResult(ctx, {
    status: ready ? 'succeeded' : 'timed_out',
    domainOk: ready,
    diagnostics: { error: ready ? undefined : (lastError ?? 'readiness deadline exceeded') },
    extra: { http_status: lastHttpStatus, attempts, elapsed_ms: elapsedMs },
  });
  if (result.diagnostics.error === undefined) delete result.diagnostics.error;
  writeOperationResult(root, taskIdFinal, result.correlation_id, result);
  return result;
}

export async function captureUi({ root, profile, profileRef, taskId } = {}) {
  const prof = asProfile(root, profile, profileRef);
  const worktree = worktreeOf(root, prof);
  const capture = prof?.capture ?? {};
  const app = prof?.app ?? {};
  let baseUrl = capture.base_url ?? null;
  if (!baseUrl && app.readiness_url) {
    try { baseUrl = new URL(app.readiness_url).origin; } catch { baseUrl = null; }
  }
  const viewport = capture.viewport ?? {};
  const width = viewport.width ?? 1280;
  const height = viewport.height ?? 720;
  const timeoutMs = capture.timeout_ms ?? 60_000;
  const parameters = { base_url: baseUrl, viewport: { width, height }, timeout_ms: timeoutMs, env_keys: envKeysOf(capture.env) };
  const ctx = baseResult({ profile: prof, taskIdOverride: taskId, capabilityId: 'browser.ui.verify', providerId: 'browser.ui.verify', operation: 'capture_screenshot', commandRef: 'capture', cwd: worktree, parameters });
  ctx.result.source_commit = resolveSourceCommit(worktree);
  const taskIdFinal = ctx.result.task_id;
  const scriptAbs = capture.script ? (path.isAbsolute(capture.script) ? capture.script : path.resolve(worktree, capture.script)) : null;
  if (!scriptAbs || !existsSync(scriptAbs)) {
    const result = finishResult(ctx, { status: 'unavailable', diagnostics: { error: scriptAbs ? `Capture script not found: ${scriptAbs}` : 'profile.capture.script is not configured' } });
    writeOperationResult(root, taskIdFinal, result.correlation_id, result);
    return result;
  }
  if (!baseUrl) {
    const result = finishResult(ctx, { status: 'unavailable', diagnostics: { error: 'No base URL: set profile.capture.base_url or profile.app.readiness_url' } });
    writeOperationResult(root, taskIdFinal, result.correlation_id, result);
    return result;
  }
  const outDir = evidencePath(root, sanitizeId(taskIdFinal), 'ui', ctx.result.correlation_id);
  mkdirSync(outDir, { recursive: true });
  const { result, run } = await runScriptOperation({
    root, profile: prof, taskIdOverride: taskId, capabilityId: 'browser.ui.verify', providerId: 'browser.ui.verify',
    operation: 'capture_screenshot', commandRef: 'capture',
    argv: [resolveNodeExecutable(), scriptAbs, baseUrl, outDir, width, height],
    cwd: worktree, envExtra: { ...(prof.env ?? {}), ...(capture.env ?? {}) },
    timeoutMs, parameters, correlationId: ctx.result.correlation_id,
  });
  const domain = {};
  const collectFiles = (dir) => readdirSync(dir).sort().flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? collectFiles(full) : [full];
  });
  let report = null;
  try {
    const files = existsSync(outDir) ? collectFiles(outDir) : [];
    for (const file of files) {
      const name = path.basename(file);
      const kind = name === 'report.json' ? 'report' : (/\.(png|jpe?g|webp)$/i.test(name) ? 'screenshot' : 'artifact');
      result.artifacts.push(artifactFor(root, file, kind));
      if (name === 'report.json') {
        try { report = JSON.parse(readFileSync(file, 'utf8')); } catch { report = null; }
      }
    }
  } catch { /* artifacts from logs already recorded */ }
  if (report && typeof report === 'object') Object.assign(domain, report);
  if (Object.keys(domain).length) result.domain = domain;
  if (run.spawn_error || run.timed_out) {
    result.domain_ok = null;
  } else if (run.exit_code !== 0) {
    result.status = 'failed';
    result.domain_ok = false;
  } else {
    result.status = 'succeeded';
    const explicit = domain.ok ?? domain.passed ?? domain.success;
    result.domain_ok = typeof explicit === 'boolean' ? explicit : true;
  }
  writeOperationResult(root, taskIdFinal, result.correlation_id, result);
  return result;
}

export async function stopApp({ root, profile, profileRef, taskId } = {}) {
  let profileObj;
  if (profile && typeof profile === 'object') profileObj = profile;
  else if (typeof profile === 'string') profileObj = loadProfile(root, profile);
  else if (profileRef) profileObj = loadProfile(root, profileRef);
  else profileObj = { task_id: taskId ?? 'unknown', worktree: root };
  const worktree = worktreeOf(root, profileObj);
  const ctx = baseResult({ profile: profileObj, taskIdOverride: taskId, capabilityId: 'application.lifecycle.stop', providerId: 'application.lifecycle', operation: 'stop', commandRef: 'app', cwd: worktree, parameters: {} });
  ctx.result.source_commit = resolveSourceCommit(worktree);
  const taskIdFinal = ctx.result.task_id;
  const taskDir = evidencePath(root, sanitizeId(taskIdFinal));
  const runtimeFile = path.join(taskDir, 'app-runtime.json');
  let runtime = null;
  try { runtime = JSON.parse(readFileSync(runtimeFile, 'utf8')); } catch { runtime = null; }
  const pid = Number(runtime?.pid);
  if (!runtime || !Number.isInteger(pid) || pid <= 0) {
    const result = finishResult(ctx, { status: 'unavailable', pid: null, diagnostics: { error: 'No app-runtime.json within reach; nothing to stop' } });
    writeOperationResult(root, taskIdFinal, result.correlation_id, result);
    return result;
  }
  let killOk = false;
  let killError = null;
  if (process.platform === 'win32') {
    const run = await spawnCollect('taskkill', ['/PID', String(pid), '/T', '/F'], { cwd: worktree, env: buildEnv(profileObj.env), timeoutMs: 15_000 });
    killOk = !run.spawn_error && !run.timed_out && run.exit_code === 0;
    killError = run.spawn_error ? shortError(run.spawn_error) : (run.exit_code !== 0 ? (run.stderr || `taskkill exit ${run.exit_code}`).trim().slice(0, 500) : null);
  } else {
    try { process.kill(pid, 'SIGTERM'); killOk = true; } catch (error) { killError = shortError(error); }
  }
  let alive = false;
  if (killOk) {
    await new Promise((r) => setTimeout(r, 250));
    try { process.kill(pid, 0); alive = true; } catch { alive = false; }
  }
  if (killOk && !alive) {
    try { rmSync(runtimeFile, { force: true }); } catch { /* runtime cleanup is best effort after confirmed kill */ }
  }
  const succeeded = killOk && !alive;
  const diagnostics = { runtime_path: relPosix(root, runtimeFile) };
  if (killError) diagnostics.error = killError;
  if (alive) diagnostics.error = `Process ${pid} still alive after stop`;
  const result = finishResult(ctx, {
    status: succeeded ? 'succeeded' : 'failed', domainOk: succeeded, pid,
    diagnostics,
    artifacts: runtime?.log_path && existsSync(path.resolve(root, runtime.log_path)) ? [artifactFor(root, path.resolve(root, runtime.log_path), 'app-log')] : [],
  });
  writeOperationResult(root, taskIdFinal, result.correlation_id, result);
  return result;
}
