#!/usr/bin/env node
// OpenCode adapter installer: dry-run default; source bytes are explicit blobs from a verified Git commit.
// `--apply` requires an idle, exclusively controlled workspace; checks do not coordinate concurrent edits/path swaps.
// Owned files update only when SHA-256 matches the manifest. Unowned files are never claimed by default.
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const MANIFEST = '.opencode/framework-install.json';
// Resources managed since the first installer release: every historical manifest must cover these at its revision.
// Resources listed after the baseline (Issue #9 planning runtime, external-reference schema, and the planning schemas)
// were not managed by earlier installers, so an older manifest may omit them; entries that are present must still match.
const BASELINE_RUNTIME = ['index.mjs', 'artifacts.mjs', 'governance.mjs', 'allocation.mjs', 'orchestrator.mjs', 'engineering.mjs', 'operator.mjs'];
const BASELINE_SCHEMAS = ['specifications/schemas/task.schema.json'];
const SCHEMAS = ['specifications/schemas/task.schema.json', 'specifications/schemas/feature.schema.json',
  'specifications/schemas/implementation-spec.schema.json', 'specifications/schemas/external-reference.schema.json'];
const RUNTIME = [...BASELINE_RUNTIME, 'planning.mjs', 'github-reference.mjs'];
const PACKAGE = ['package.json', 'package-lock.json'];
const AGENTS = ['framework-coordinator.md', 'framework-orchestrator.md', 'framework-reviewer.md'];
const ALWAYS = ['framework-operating-contract', 'skill-selection', 'context-engineering', 'minimal-implementation'];
const USAGE = 'Usage: node adapters/opencode/install.mjs <existing-workspace> [--revision <git-revision>] [--adopt <name>] [--apply]';
const sha = (buffer) => createHash('sha256').update(buffer).digest('hex');
const fail = (message, exitCode = 1) => Object.assign(new Error(message), { exitCode });
const parentOf = (rel) => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '');
const isDir = (st) => Boolean(st) && !st.isSymbolicLink() && st.isDirectory();
const isFile = (st) => Boolean(st) && !st.isSymbolicLink() && st.isFile();
const stateOk = (state) => !state || state === 'present' || state === 'create';
const normalizeNewlines = (buffer) => buffer.toString('latin1').replace(/\r\n/g, '\n');
const isSafeRel = (rel) => typeof rel === 'string' && rel.length <= 500 &&
  rel.split('/').every((part) => /^[A-Za-z0-9._@+-]+$/.test(part) && part !== '.' && part !== '..');

function tally(actions) {
  const counts = {};
  for (const { action } of actions) counts[action] = (counts[action] ?? 0) + 1;
  return counts;
}

function lstat(file) {
  try {
    return lstatSync(file);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

function git(args, { input, encoding = 'utf8' } = {}) {
  const result = spawnSync('git', ['-C', ROOT, ...args], {
    encoding, input, maxBuffer: 64 * 1024 * 1024, windowsHide: true,
  });
  if (result.error) throw fail(`Git is unavailable: ${result.error.message}`);
  if (result.status !== 0) {
    const stderr = Buffer.isBuffer(result.stderr) ? result.stderr.toString('utf8') : String(result.stderr ?? '');
    throw fail(`Git ${args[0]} failed: ${stderr.trim().split(/\r?\n/).filter(Boolean).pop() || `exit ${result.status}`}`);
  }
  return result.stdout;
}
function resolveCommit(revision) {
  if (typeof revision !== 'string' || !revision.trim() || /[\0\r\n]/.test(revision)) throw fail('Invalid Git revision');
  const commit = git(['rev-parse', '--verify', '--end-of-options', `${revision}^{commit}`]).trim();
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(commit) || git(['cat-file', '-t', commit]).trim() !== 'commit') throw fail(`Not a verified Git commit: ${revision}`);
  return commit;
}
function readBlobs(commit, paths) {
  const output = git(['cat-file', '--batch'], { encoding: null, input: paths.map((p) => `${commit}:${p}\n`).join('') });
  const blobs = new Map();
  let offset = 0;
  for (const source of paths) {
    const newline = output.indexOf(0x0a, offset);
    const match = newline < 0 ? null : /^[0-9a-f]+ blob (\d+)$/.exec(output.subarray(offset, newline).toString('utf8'));
    if (!match) throw fail(`Missing or non-blob source resource at ${commit}: ${source}`);
    offset = newline + 1;
    const size = Number(match[1]);
    if (offset + size >= output.length || output[offset + size] !== 0x0a) throw fail(`Truncated Git output while reading ${source}`);
    blobs.set(source, Buffer.from(output.subarray(offset, offset + size)));
    offset += size + 1;
  }
  if (offset !== output.length) throw fail('Unexpected trailing Git output');
  return blobs;
}
function readTree(commit) {
  const output = git(['ls-tree', '-r', '-z', commit, '--', 'adapters/opencode', 'skills/global', ...SCHEMAS], { encoding: null });
  const tree = new Map();
  for (const record of output.toString('utf8').split('\0').filter(Boolean)) {
    const tab = record.indexOf('\t');
    if (tab < 0) throw fail('Malformed Git ls-tree output');
    const [mode, type] = record.slice(0, tab).split(' ');
    tree.set(record.slice(tab + 1), { mode, type });
  }
  return tree;
}
const isRegularBlob = (entry) => Boolean(entry && entry.type === 'blob' && /^100(?:644|755)$/.test(entry.mode));
const skillPaths = (tree) => [...tree.keys()].filter((name) => /^skills\/global\/[a-z0-9-]+\/SKILL\.md$/.test(name)).sort();
const fixedPairs = (runtime, schemas) => [
  ...[...runtime, ...PACKAGE].map((name) => [`adapters/opencode/${name}`, `.opencode/plugins/framework/${name}`]),
  ...AGENTS.map((name) => [`adapters/opencode/agents/${name}`, `.opencode/agents/${name}`]),
  ['adapters/opencode/commands/framework.md', '.opencode/commands/framework.md'], ...schemas.map((name) => [name, name]),
];
function collectResources(commit) {
  const tree = readTree(commit);
  const skills = skillPaths(tree);
  for (const id of ALWAYS) if (!skills.includes(`skills/global/${id}/SKILL.md`)) throw fail(`Missing required always-on skill at ${commit}: ${id}`);
  const resources = [...fixedPairs(RUNTIME, SCHEMAS), ...skills.map((source) => [source, source])];
  for (const [source] of resources) {
    const entry = tree.get(source);
    if (!isRegularBlob(entry)) throw fail(`Missing or non-regular-blob source resource${entry ? ` (mode ${entry.mode}, type ${entry.type})` : ''} at ${commit}: ${source}`);
  }
  const blobs = readBlobs(commit, [...new Set(resources.map(([source]) => source))]);
  return resources.map(([source, target]) => ({ source, target, bytes: blobs.get(source), sha256: sha(blobs.get(source)) }));
}

// Validate a previous manifest against the resources that actually exist at the manifest's own source revision.
// Canonical entries = current managed paths present there as regular blobs (strict source and digest match).
// Required entries = every baseline resource plus every skill present at that revision; a manifest must cover all of
// them and may only add later-managed paths that exist at its revision. The requested target revision is still
// checked against ALL current resources by collectResources().
function historicalManifest(commit) {
  const tree = readTree(commit);
  const skills = skillPaths(tree);
  const present = [...fixedPairs(RUNTIME, SCHEMAS), ...skills.map((source) => [source, source])]
    .filter(([source]) => isRegularBlob(tree.get(source)));
  const blobs = readBlobs(commit, present.map(([source]) => source));
  const canonical = new Map(present.map(([source, target]) => [target, { source, sha256: sha(blobs.get(source)) }]));
  const required = [...fixedPairs(BASELINE_RUNTIME, BASELINE_SCHEMAS), ...skills.map((source) => [source, source])].map(([source, target]) => {
    if (canonical.get(target)?.source !== source) throw new Error(`Historical required resource is missing or not a regular blob at ${commit}: ${source}`);
    return target;
  });
  return { canonical, required };
}

function readAdoption(commit, name, resources) {
  if (!name) return new Map();
  const source = `adapters/opencode/adoptions/${name}.json`;
  const plan = JSON.parse(readBlobs(commit, [source]).get(source).toString('utf8'));
  const entries = Object.entries(plan ?? {});
  const targets = new Set(resources.map(({ target }) => target));
  if (Array.isArray(plan) || !entries.length || entries.some(([rel, hash]) =>
    !targets.has(rel) || typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash))) {
    throw fail(`Invalid adoption plan: ${source}`);
  }
  return new Map(entries);
}
function absoluteInside(root, rel) {
  if (!isSafeRel(rel)) throw fail(`Unsafe relative path: ${rel}`);
  return path.resolve(root, ...rel.split('/'));
}
function validateWorkspace(input) {
  const workspace = path.resolve(input);
  const { root } = path.parse(workspace);
  if (!isDir(lstat(root))) throw fail(`Workspace root is not an accessible directory: ${root}`);
  let current = root;
  for (const part of workspace.slice(root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const stats = lstat(current);
    if (!stats) throw fail(`Workspace does not exist: ${workspace}`);
    if (stats.isSymbolicLink()) throw fail(`Linked/reparse workspace ancestor is not allowed: ${current}`);
    if (!stats.isDirectory()) throw fail(`Workspace path is not a directory: ${current}`);
  }
  return workspace;
}
function assertParents(workspace, relDirectory) {
  if (!isDir(lstat(workspace))) throw fail(`Workspace changed or became unsafe during apply: ${workspace}`);
  let current = workspace;
  for (const part of relDirectory ? relDirectory.split('/') : []) {
    current = path.join(current, part);
    if (!isDir(lstat(current))) throw fail(`Parent directory changed or is unsafe during apply: ${relDirectory}`);
  }
}
function planDirectories(workspace, resources) {
  const required = new Set(['tasks', 'execution-history', 'execution-history/opencode']);
  const addParents = (rel) => { for (let i = rel.lastIndexOf('/'); i > 0; i = rel.lastIndexOf('/', i - 1)) required.add(rel.slice(0, i)); };
  for (const resource of resources) addParents(resource.target);
  addParents(MANIFEST);
  const actions = [], issues = [], states = new Map();
  const add = (rel, action) => { actions.push({ path: rel, action }); states.set(rel, action); };
  const sorted = [...required].sort((a, b) => a.split('/').length - b.split('/').length || (a < b ? -1 : a > b ? 1 : 0));
  for (const rel of sorted) {
    if (!stateOk(states.get(parentOf(rel)))) { add(rel, 'blocked'); continue; }
    const stats = lstat(absoluteInside(workspace, rel));
    if (!stats) { add(rel, 'create'); continue; }
    if (stats.isSymbolicLink()) issues.push({ path: rel, code: 'LINKED_PATH', message: `Linked/reparse directory path is not allowed: ${rel}` });
    else if (!stats.isDirectory()) issues.push({ path: rel, code: 'DIRECTORY_CONFLICT', message: `Required directory path is not a directory: ${rel}` });
    add(rel, stats.isSymbolicLink() ? 'reject' : stats.isDirectory() ? 'present' : 'conflict');
  }
  return { actions, issues, states };
}
function parseManifest(buffer) {
  const parsed = JSON.parse(buffer.toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.schema_version !== 1 || typeof parsed.source_revision !== 'string' || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(parsed.source_revision) || !parsed.files || typeof parsed.files !== 'object' || Array.isArray(parsed.files)) throw new Error('Unsupported or malformed manifest');
  const commit = resolveCommit(parsed.source_revision);
  if (commit !== parsed.source_revision) throw new Error('Manifest source revision is not a full commit ID');
  const { canonical, required } = historicalManifest(commit);
  for (const [rel, entry] of Object.entries(parsed.files)) {
    const resource = canonical.get(rel);
    if (!resource || entry?.source !== resource.source || entry.sha256 !== resource.sha256) {
      throw new Error(`Manifest entry does not match its canonical source: ${rel}`);
    }
  }
  for (const rel of required) {
    if (!Object.hasOwn(parsed.files, rel)) throw new Error(`Manifest is missing a canonical resource: ${rel}`);
  }
  return parsed;
}
function readManifest(workspace, directoryPlan, issues) {
  if (!stateOk(directoryPlan.states.get('.opencode'))) return { exists: false, manifest: null, digest: null };
  const absolute = absoluteInside(workspace, MANIFEST), stats = lstat(absolute);
  if (!stats) return { exists: false, manifest: null, digest: null };
  if (!isFile(stats)) { issues.push({ path: MANIFEST, code: 'MANIFEST_CONFLICT', message: `Manifest path is linked/reparse or not a regular file: ${MANIFEST}` }); return { exists: true, manifest: null, digest: null }; }
  const buffer = readFileSync(absolute), digest = sha(buffer);
  try { return { exists: true, manifest: parseManifest(buffer), digest }; } catch (error) { issues.push({ path: MANIFEST, code: 'INVALID_MANIFEST', message: error.message }); return { exists: true, manifest: null, digest }; }
}
function planFiles(workspace, resources, commit, directoryPlan, previous, adoption, issues) {
  const prevFiles = previous.manifest?.files ?? {};
  const ownedAfter = Object.create(null);
  const actions = [];
  const writes = [];
  for (const r of resources) {
    const rel = r.target, entry = { path: rel, source: r.source, action: null, owned_after: false };
    if (!stateOk(directoryPlan.states.get(parentOf(rel)))) { actions.push({ ...entry, action: 'blocked' }); continue; }
    const absolute = absoluteInside(workspace, rel), stats = lstat(absolute);
    if (!stats) {
      const action = prevFiles[rel] ? 'restore' : 'create';
      ownedAfter[rel] = { source: r.source, sha256: r.sha256 };
      actions.push({ ...entry, action, owned_after: true });
      writes.push({ target: rel, absolute, bytes: r.bytes, existingSha: null }); continue;
    }
    if (!isFile(stats)) {
      const linked = stats.isSymbolicLink();
      issues.push({ path: rel, code: linked ? 'LINKED_PATH' : 'FILE_CONFLICT', message: `${linked ? 'Linked/reparse' : 'Non-file'} target path: ${rel}` });
      actions.push({ ...entry, action: linked ? 'reject' : 'conflict' }); continue;
    }
    const existing = readFileSync(absolute), existingSha = sha(existing), ownedBefore = Boolean(prevFiles[rel]);
    const mayAdopt = !ownedBefore && adoption.has(rel);
    if (existing.equals(r.bytes)) {
      const owned = ownedBefore || mayAdopt;
      actions.push({ ...entry, action: ownedBefore ? 'reuse-owned' : mayAdopt ? 'adopt' : 'reuse', owned_after: owned });
      if (owned) ownedAfter[rel] = { source: r.source, sha256: r.sha256 };
    } else if (ownedBefore ? existingSha === prevFiles[rel].sha256 : adoption.get(rel) === existingSha) {
      const action = ownedBefore ? 'update' : 'migrate';
      ownedAfter[rel] = { source: r.source, sha256: r.sha256 };
      actions.push({ ...entry, action, owned_after: true });
      writes.push({ target: rel, absolute, bytes: r.bytes, existingSha });
    } else if (!ownedBefore && !mayAdopt && normalizeNewlines(existing) === normalizeNewlines(r.bytes)) actions.push({ ...entry, action: 'reuse-line-endings' });
    else {
      const reason = ownedBefore ? 'differs from the previously installed manifest digest'
        : mayAdopt ? 'matches neither the adoption digest nor the pinned resource' : 'differs and is not installer-owned';
      issues.push({ path: rel, code: 'EXISTING_FILE_CONFLICT', message: `Existing file ${reason} (source ${commit}): ${rel}` });
      actions.push({ ...entry, action: 'conflict' });
    }
  }
  return { actions, writes, ownedAfter };
}
function writeAtomic(absolute, data, checkBeforeRename) {
  const temp = path.join(path.dirname(absolute), `.${path.basename(absolute)}.${process.pid}.${randomUUID()}.tmp`);
  try {
    writeFileSync(temp, data, { flag: 'wx' });
    checkBeforeRename();
    renameSync(temp, absolute);
  } catch (error) {
    try { unlinkSync(temp); } catch { /* best-effort cleanup of our staging file */ }
    throw error;
  }
}
function assertManifestUnchanged(workspace, previous) {
  const absolute = absoluteInside(workspace, MANIFEST), stats = lstat(absolute);
  if (!previous.exists) { if (stats) throw fail(`Manifest appeared during apply: ${MANIFEST}`); return; }
  if (!isFile(stats) || sha(readFileSync(absolute)) !== previous.digest) throw fail(`Manifest changed or became unsafe during apply: ${MANIFEST}`);
}
function applyPlan(workspace, directoryPlan, { actions, writes, ownedAfter }, commit, revision, previous) {
  validateWorkspace(workspace);
  assertManifestUnchanged(workspace, previous);
  for (const { path: rel, action } of directoryPlan.actions) {
    if (action !== 'create') continue;
    assertParents(workspace, parentOf(rel));
    mkdirSync(absoluteInside(workspace, rel));
  }
  for (const write of writes) {
    assertParents(workspace, parentOf(write.target));
    writeAtomic(write.absolute, write.bytes, () => {
      assertParents(workspace, parentOf(write.target));
      const stats = lstat(write.absolute);
      if (write.existingSha !== null) {
        if (!isFile(stats) || sha(readFileSync(write.absolute)) !== write.existingSha) throw fail(`Target changed during apply: ${write.target}`);
      } else if (stats) throw fail(`Target appeared during apply: ${write.target}`);
    });
  }
  const manifest = {
    schema_version: 1, source_revision: commit, requested_revision: revision, installed_at: new Date().toISOString(),
    files: Object.fromEntries(Object.keys(ownedAfter).sort().map((rel) => [rel, ownedAfter[rel]])),
  };
  const manifestAbsolute = absoluteInside(workspace, MANIFEST);
  assertParents(workspace, parentOf(MANIFEST));
  writeAtomic(manifestAbsolute, Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`), () => {
    validateWorkspace(workspace);
    for (const { path: rel, owned_after } of actions) {
      if (!owned_after) continue;
      assertParents(workspace, parentOf(rel));
      const target = absoluteInside(workspace, rel);
      if (!isFile(lstat(target)) || sha(readFileSync(target)) !== ownedAfter[rel].sha256) {
        throw fail(`Installed resource changed during apply: ${rel}`);
      }
    }
    assertParents(workspace, parentOf(MANIFEST));
    assertManifestUnchanged(workspace, previous);
  });
}
function parseArgs(argv) {
  let workspace = null, revision = 'HEAD', apply = false, sawRevision = false, adoption = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--apply') { apply = true; continue; }
    if (arg === '--adopt') {
      if (adoption !== null) throw fail('--adopt may be specified only once', 2);
      adoption = argv[++i];
      if (!adoption || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(adoption)) throw fail('Invalid adoption name', 2);
      continue;
    }
    if (arg === '--revision' || arg.startsWith('--revision=')) {
      if (sawRevision) throw fail('--revision may be specified only once', 2);
      sawRevision = true;
      const value = arg === '--revision' ? argv[++i] : arg.slice('--revision='.length);
      if (!value) throw fail('--revision requires a non-empty Git revision', 2);
      revision = value; continue;
    }
    if (arg.startsWith('-')) throw fail(`Unknown option: ${arg}`, 2);
    if (workspace !== null) throw fail(`Unexpected extra argument: ${arg}`, 2);
    workspace = arg;
  }
  if (!workspace) throw fail('Missing <existing-workspace> argument', 2);
  return { workspace, revision, apply, adoption };
}
function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(USAGE); return; }
  const workspace = validateWorkspace(args.workspace), commit = resolveCommit(args.revision), resources = collectResources(commit);
  const adoption = readAdoption(commit, args.adoption, resources);
  const directoryPlan = planDirectories(workspace, resources), issues = [...directoryPlan.issues], previous = readManifest(workspace, directoryPlan, issues);
  const filePlan = planFiles(workspace, resources, commit, directoryPlan, previous, adoption, issues);
  const report = {
    ok: issues.length === 0, mode: args.apply ? 'apply' : 'dry-run', applied: false, workspace,
    source: { requested: args.revision, commit }, adoption: args.adoption,
    previously_installed_revision: previous.manifest?.source_revision ?? null,
    manifest: { path: MANIFEST, action: issues.length ? 'not-written' : args.apply ? 'written' : 'would-write', owned_files: Object.keys(filePlan.ownedAfter).length },
    counts: { files: tally(filePlan.actions), directories: tally(directoryPlan.actions) }, files: filePlan.actions, issues,
  };
  if (issues.length) {
    console.log(JSON.stringify(report, null, 2));
    console.error(`framework install: preflight failed with ${issues.length} issue(s); no files were written.`);
    process.exitCode = 1; return;
  }
  if (!args.apply) { console.log(JSON.stringify(report, null, 2)); return; }
  applyPlan(workspace, directoryPlan, filePlan, commit, args.revision, previous);
  report.applied = true;
  console.log(JSON.stringify(report, null, 2));
}

try {
  main();
} catch (error) {
  console.error(`framework install: ${error.message}${error.exitCode === 2 ? `\n${USAGE}` : ''}`);
  process.exitCode = error.exitCode ?? 1;
}
