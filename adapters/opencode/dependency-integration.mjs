import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';

const fail = (dependencyId, relative, message) => {
  throw new Error(`DEPENDENCY_INTEGRATION: dependency ${dependencyId}, path ${relative}: ${message}`);
};
const git = (cwd, args, encoding = 'utf8') => execFileSync('git', ['-C', cwd, ...args], {
  encoding, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000,
});

function canonical(relative, dependencyId) {
  if (typeof relative !== 'string' || !relative || relative.startsWith('/') || relative.includes('\\') || relative.includes(':') ||
      relative.split('/').some((part) => !part || part === '.' || part === '..') || relative.split('/').join('/') !== relative) {
    fail(dependencyId, relative, 'accepted path is not canonical repository-relative');
  }
  return relative;
}

function resolvedCommit(repo, revision, label) {
  if (typeof revision !== 'string' || !/^[0-9a-f]{40,64}$/.test(revision)) throw new Error(`${label} must be a full object ID`);
  const resolved = git(repo, ['rev-parse', '--verify', `${revision}^{commit}`]).trim();
  if (resolved !== revision) throw new Error(`${label} does not resolve to itself`);
  return resolved;
}

function samePath(left, right) {
  if (process.platform === 'win32') return path.resolve(left).replaceAll('/', '\\').toLowerCase() === path.resolve(right).replaceAll('/', '\\').toLowerCase();
  const relative = path.relative(left, right);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}
function rootOf(workspace) {
  const reported = git(workspace, ['rev-parse', '--show-toplevel']).trim();
  const expected = realpathSync.native(workspace);
  const actual = realpathSync.native(reported);
  if (path.relative(expected, actual) !== '' && path.relative(actual, expected) !== '') throw new Error(`supplied workspace is not the exact Git worktree root: expected=${expected}, actual=${actual}`);
  return actual;
}
function commonOf(workspace) {
  return realpathSync(git(workspace, ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim());
}

function entry(repo, commit, relative) {
  const output = git(repo, ['ls-tree', '-z', commit, '--', `:(literal)${relative}`]);
  if (!output) return null;
  const records = output.split('\0');
  if (records.at(-1) !== '') throw new Error(`malformed ls-tree output for ${relative}`);
  if (records.length !== 2) throw new Error(`unexpected ls-tree records for ${relative}`);
  const match = /^(\d+) (blob|tree|commit) ([0-9a-f]{40,64})\t(.+)$/.exec(records[0]);
  if (!match || match[4] !== relative) throw new Error(`malformed ls-tree entry for ${relative}`);
  return { mode: match[1], type: match[2], object: match[3] };
}

/**
 * Validate an accepted upstream delivery against a dependent immutable base.
 * delivery shape: { commit: full SHA, tree: full tree SHA, accepted: { [path]:
 * { type:'blob', mode:'100644'|'100755', object: full blob SHA } | { type:'absent' } } }.
 * The accepted mapping must be certified by the delivery routine from its accepted
 * UTF-8 worktree hashes to this exact Git tree; this function never hashes checkout bytes.
 */
export function validateDependencyIntegration({ dependencyId, upstreamWorkspace, upstreamRepository, delivery, dependentWorkspace, dependentBase }) {
  const repo = upstreamRepository ?? upstreamWorkspace;
  if (!dependencyId || !repo || !upstreamWorkspace || !dependentWorkspace || !delivery || !delivery.accepted ||
      typeof delivery.accepted !== 'object' || Array.isArray(delivery.accepted) || Object.keys(delivery.accepted).length === 0) {
    throw new Error('DEPENDENCY_INTEGRATION: dependency integration inputs are incomplete or accepted map is empty/invalid');
  }
  let commit, base, actualTree;
  try {
    rootOf(upstreamWorkspace); rootOf(dependentWorkspace);
    const repositoryIdentity = commonOf(repo);
    if (commonOf(upstreamWorkspace) !== repositoryIdentity || commonOf(dependentWorkspace) !== repositoryIdentity) {
      fail(dependencyId, '<repository>', 'repository, upstream, and dependent worktrees do not share the same Git common directory');
    }
    commit = resolvedCommit(repo, delivery.commit, 'delivery.commit');
    base = resolvedCommit(dependentWorkspace, dependentBase, 'dependentBase');
    if (typeof delivery.tree !== 'string' || !/^[0-9a-f]{40,64}$/.test(delivery.tree)) fail(dependencyId, '<delivery>', 'delivery.tree must be a full object ID');
    actualTree = git(repo, ['rev-parse', `${commit}^{tree}`]).trim();
  } catch (error) {
    if (error.message.startsWith('DEPENDENCY_INTEGRATION:')) throw error;
    fail(dependencyId, '<repository>', `cannot validate repository or immutable revisions (${error.message})`);
  }
  if (actualTree !== delivery.tree) fail(dependencyId, '<delivery>', 'delivery commit/tree binding is inconsistent');
  try { git(dependentWorkspace, ['merge-base', '--is-ancestor', commit, base]); }
  catch { fail(dependencyId, '<commit>', 'accepted upstream delivery commit is not an ancestor of dependent base'); }
  for (const [raw, expected] of Object.entries(delivery.accepted)) {
    const relative = canonical(raw, dependencyId);
    if (expected?.type === 'absent') {
      const delivered = entry(repo, commit, relative);
      const actual = entry(dependentWorkspace, base, relative);
      if (delivered || actual) fail(dependencyId, relative, 'accepted deletion is present at delivered commit or dependent base');
      continue;
    }
    if (!expected || expected.type !== 'blob' || !['100644', '100755'].includes(expected.mode) || !/^[0-9a-f]{40,64}$/.test(expected.object ?? '')) {
      fail(dependencyId, relative, 'accepted output lacks certified regular-file tree identity; historic delivery is insufficient');
    }
    const delivered = entry(repo, commit, relative);
    const actual = entry(dependentWorkspace, base, relative);
    for (const [where, candidate] of [['delivered commit', delivered], ['dependent base', actual]]) {
      if (!candidate || candidate.type !== 'blob' || candidate.mode !== expected.mode || candidate.object !== expected.object) {
        fail(dependencyId, relative, `${where} does not preserve the exact certified regular tree entry`);
      }
    }
  }
  return Object.freeze({ dependency_id: dependencyId, commit, base_commit: base, tree: actualTree });
}
