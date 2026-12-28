import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync } from 'node:fs';
import path from 'node:path';
import { digest } from './artifacts.mjs';

const fail = (message) => { throw new Error(`VERIFICATION_INTEGRITY: ${message}`); };
const stable = (value) => {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
  return value;
};
const hashJson = (value) => digest(JSON.stringify(stable(value)));
const exec = (worktree, args, binary = false) => execFileSync('git', ['-C', worktree, ...args], {
  encoding: binary ? 'buffer' : 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000,
});
const git = (worktree, args) => exec(worktree, args).trim();

function routesFor(id, profile, bindings) {
  const routes = [];
  if (profile?.checks && Object.hasOwn(profile.checks, id)) routes.push({ kind: 'check', id, definition: profile.checks[id] });
  const operations = new Set(Object.entries(bindings ?? {}).filter(([, mapped]) => mapped === id).map(([operation]) => operation));
  // runAttemptEngineering records operation itself when there is no configured binding.
  if (['capture-ui', 'start', 'wait-ready', 'stop', 'check'].includes(id)) operations.add(id);
  for (const operation of operations) {
    if (operation === 'capture-ui') routes.push({ kind: operation, definition: profile?.capture ?? null, app: profile?.app ?? null });
    else if (['start', 'wait-ready', 'stop'].includes(operation)) routes.push({ kind: operation, definition: profile?.app ?? null });
    else if (operation === 'check') routes.push({ kind: 'check-binding', definition: profile?.checks?.[id] ?? null });
    else routes.push({ kind: operation, definition: null });
  }
  return routes;
}

function definition(task, profile, verificationBindings = {}) {
  const verification = task?.verification;
  if (!verification || !['low', 'medium', 'high', 'critical'].includes(verification.risk_level) || typeof verification.profile !== 'string') {
    fail('Task verification risk_level/profile are invalid');
  }
  // These arrays are optional in task.schema.json. Preserve order and duplicates as acceptance does.
  const required = verification.required ?? [];
  const conditional = verification.conditional ?? [];
  if (!Array.isArray(required) || !Array.isArray(conditional)) fail('Task verification lists must be arrays when present');
  const references = [...required, ...conditional];
  const routes = Object.fromEntries(references.map((id) => [id, routesFor(id, profile, verificationBindings)]));
  return {
    task_id: task.id,
    // Provider implementations merge this shared environment; attempt metadata is intentionally absent.
    profile_env: profile?.env ?? {},
    acceptance_criteria: task.acceptance_criteria ?? [],
    risk_level: verification.risk_level,
    profile: verification.profile,
    required,
    conditional,
    routes,
    verification_bindings: verificationBindings,
  };
}

/** Record approved Task criteria and effective routed verification configuration. */
export function recordVerificationDefinition(task, profile, verificationBindings = {}) {
  const value = definition(task, profile, verificationBindings);
  return Object.freeze({ schema_version: 1, definition: value, digest: hashJson(value) });
}

function canonicalPath(relative) {
  const components = typeof relative === 'string' ? relative.split('/') : [];
  const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
  if (typeof relative !== 'string' || !relative || relative.includes('\\') || relative.includes(':') || relative.startsWith('/') ||
      components.some((part) => !part || part === '.' || part === '..' || /[ .]$/.test(part) || reserved.test(part)) || path.posix.normalize(relative) !== relative) {
    fail(`protected path must be a canonical repository-relative slash path: ${relative}`);
  }
  return relative;
}

function assertNoSymlinks(worktree, relative) {
  let current = worktree;
  for (const part of relative.split('/')) {
    current = path.join(current, part);
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) fail(`protected path traverses a symlink: ${relative}`);
  }
}

function treeEntry(worktree, baseCommit, relative) {
  const output = git(worktree, ['ls-tree', '-z', baseCommit, '--', `:(literal)${relative}`]);
  if (!output) return null;
  const match = /^(\d+) (blob|commit|tree) ([0-9a-f]+)\t(.+)\0$/.exec(output);
  if (match?.[4] !== relative) fail(`unexpected Git tree entry for protected path: ${relative}`);
  return { mode: match[1], type: match[2], object: match[3] };
}

function attrs(worktree, relative) {
  const output = exec(worktree, ['check-attr', '-z', 'text', 'eol', 'filter', 'ident', 'working-tree-encoding', '--', relative]).split('\0');
  const values = {};
  for (let index = 0; index + 2 < output.length; index += 3) {
    if (output[index] !== relative) fail(`unexpected Git attributes path: ${relative}`);
    values[output[index + 1]] = output[index + 2];
  }
  if (values.filter && !['unspecified', 'set', 'unset'].includes(values.filter)) fail(`custom clean filter is not permitted for protected path: ${relative}`);
  return values;
}

function conversionConfig(worktree) {
  // These Git settings and effective attributes are trusted baseline inputs to canonical EOL hashing.
  try { return git(worktree, ['config', '--show-origin', '--get-regexp', '^(core\\.(autocrlf|eol|safecrlf))$']); }
  catch { return ''; }
}

/** Snapshot Git blob identity and tracked mode/type from commit; do not read mutable bytes. */
export function recordProtectedVerificationPaths(worktree, baseCommit, paths) {
  const resolved = git(worktree, ['rev-parse', '--verify', `${baseCommit}^{commit}`]);
  if (resolved !== baseCommit) fail('baseCommit must be a full, resolved immutable commit SHA');
  const files = Object.create(null);
  for (const raw of [...new Set(paths)].sort()) {
    const relative = canonicalPath(raw);
    const entry = treeEntry(worktree, baseCommit, relative);
    if (!entry) continue;
    if (entry.type !== 'blob' || !['100644', '100755'].includes(entry.mode)) fail(`protected baseline is not a regular file: ${relative}`);
    files[relative] = { hash: entry.object, mode: entry.mode, type: entry.type, attrs: attrs(worktree, relative) };
  }
  const config = conversionConfig(worktree);
  return Object.freeze({ schema_version: 1, base_commit: baseCommit, files: Object.freeze(files), conversion_config: config,
    digest: hashJson({ files, conversion_config: config }) });
}

function worktreeObject(worktree, relative) {
  // --path applies built-in text/EOL conversion. Custom clean filters were excluded above.
  const output = git(worktree, ['hash-object', `--path=${relative}`, '--', relative]);
  if (!/^[0-9a-f]{40,64}$/.test(output)) fail(`cannot hash protected worktree file: ${relative}`);
  return output;
}

function changedPaths(worktree, base) {
  const names = new Set();
  for (const args of [
    ['diff', '--name-only', '--no-renames', '-z', base, '--'],
    ['diff', '--cached', '--name-only', '--no-renames', '-z', base, '--'],
    ['ls-files', '--others', '--exclude-standard', '-z'],
  ]) {
    const out = exec(worktree, args);
    for (const name of out.split('\0')) if (name) names.add(name.replaceAll('\\', '/'));
  }
  return names;
}

/** Fail closed before evidence collection; existing-asset authorization is intentionally unsupported. */
export function validateVerificationIntegrity({ task, profile, verificationBindings = {}, approvedDefinition, worktree, baseCommit, protectedSnapshot }) {
  const current = recordVerificationDefinition(task, profile, verificationBindings);
  if (!approvedDefinition || current.digest !== approvedDefinition.digest) fail('approved Task criteria/check definition changed');
  const snapshotHash = protectedSnapshot && hashJson({ files: protectedSnapshot.files ?? {}, conversion_config: protectedSnapshot.conversion_config ?? '' });
  if (!protectedSnapshot || protectedSnapshot.base_commit !== baseCommit || protectedSnapshot.digest !== snapshotHash) fail('protected-path snapshot is invalid');
  const resolved = git(worktree, ['rev-parse', '--verify', `${baseCommit}^{commit}`]);
  if (resolved !== baseCommit) fail('baseCommit must be a full, resolved immutable commit SHA');
  if (conversionConfig(worktree) !== protectedSnapshot.conversion_config) fail('trusted Git EOL/config baseline changed');
  const changed = changedPaths(worktree, baseCommit);
  for (const [raw, expected] of Object.entries(protectedSnapshot.files)) {
    const relative = canonicalPath(raw);
    assertNoSymlinks(worktree, relative);
    const entry = treeEntry(worktree, baseCommit, relative);
    const full = path.join(worktree, ...relative.split('/'));
    if (!entry || entry.type !== expected.type || entry.mode !== expected.mode || entry.type !== 'blob' || !['100644', '100755'].includes(entry.mode) ||
        JSON.stringify(attrs(worktree, relative)) !== JSON.stringify(expected.attrs) || !existsSync(full) ||
        worktreeObject(worktree, relative) !== expected.hash || changed.has(relative)) {
      fail(`existing protected verification asset changed: ${relative}; trusted authorization is not wired, so change is rejected`);
    }
  }
  return Object.freeze({ definition_digest: current.digest, protected_digest: protectedSnapshot.digest, base_commit: baseCommit, changed_paths: [...changed].sort() });
}
