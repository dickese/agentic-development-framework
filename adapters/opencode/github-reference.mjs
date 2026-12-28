// Read-only GitHub issue observation reader for the trusted operator CLI.
// Uses `gh api` GET requests pinned to github.com over the REST issue endpoints.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const PROVIDER = 'github.com';
const HOST = 'github.com';
const MAX_EXCERPT = 16_000;

const invalid = (message) => {
  throw new Error(`GITHUB_INVALID: ${message}`);
};

const nonEmpty = (value) => typeof value === 'string' && value.trim() ? value.trim() : null;
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sortedUnique = (values) => [...new Set(values.filter(Boolean))].sort(compare);

export function parseGithubTarget(ownerRepo, issueNumber) {
  const target = typeof ownerRepo === 'string' ? ownerRepo.trim() : '';
  const parts = target.split('/');
  const [owner, repo] = parts;
  if (parts.length !== 2 || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner) ||
    !/^[A-Za-z0-9_.-]{1,100}$/.test(repo) || repo === '.' || repo === '..') {
    invalid('expected <owner/repo>');
  }
  const raw = typeof issueNumber === 'number' ? String(issueNumber)
    : typeof issueNumber === 'string' ? issueNumber.trim() : '';
  if (!/^[1-9][0-9]{0,9}$/.test(raw)) invalid('expected a positive issue number');
  const number = Number(raw);
  if (!Number.isSafeInteger(number)) invalid('issue number is out of range');
  return { owner, repo, number };
}

function runGh(args) {
  try {
    return execFileSync('gh', args, {
      encoding: 'utf8',
      timeout: 30_000,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, GH_HOST: HOST, GH_PROMPT_DISABLED: '1' },
    });
  } catch (error) {
    const detail = String(error.stderr ?? error.message ?? error).trim().split(/\r?\n/)[0];
    throw new Error(`GITHUB_READ_FAILED: ${detail}`);
  }
}

function api(endpoint, { paginate = false } = {}) {
  const args = ['api', '--hostname', HOST, '--method', 'GET'];
  if (paginate) args.push('--paginate', '--slurp');
  args.push(endpoint);
  const raw = runGh(args);
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`GITHUB_READ_FAILED: invalid JSON from ${endpoint}`);
  }
}

function canonicalUrl(issue, repository) {
  const fullName = nonEmpty(repository.full_name);
  if (!fullName || !/^([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100})$/.test(fullName)) {
    invalid('repository full_name is invalid');
  }
  const [owner, repo] = fullName.split('/');
  const number = issue.number;
  if (!Number.isInteger(number) || number < 1) invalid('issue number is invalid');
  const raw = nonEmpty(issue.html_url);
  if (!raw) invalid('canonical issue URL is missing');
  let parsed;
  try { parsed = new URL(raw); } catch { invalid('canonical issue URL is invalid'); }
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== HOST ||
    parsed.username || parsed.password || parsed.search || parsed.hash) {
    invalid(`expected canonical https://${HOST} URL`);
  }
  const match = parsed.pathname.match(/^\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100})\/issues\/([1-9][0-9]*)$/);
  if (!match) invalid('canonical issue URL is invalid');
  if (match[1].toLowerCase() !== owner.toLowerCase() || match[2].toLowerCase() !== repo.toLowerCase() ||
    Number(match[3]) !== number) {
    invalid('canonical issue URL does not match repository.full_name and issue number');
  }
  return { url: `https://${HOST}/${owner}/${repo}/issues/${number}`, number };
}

function normalizeComment(comment) {
  if (!comment || typeof comment !== 'object') invalid('comment is invalid');
  const id = nonEmpty(comment.node_id);
  if (!id) invalid('comment node id is missing');
  return {
    id,
    author: nonEmpty(comment.user?.login),
    created_at: nonEmpty(comment.created_at),
    updated_at: nonEmpty(comment.updated_at),
    body: typeof comment.body === 'string' ? comment.body : '',
    author_association: nonEmpty(comment.author_association),
  };
}

function buildExcerpt(title, body, comments) {
  const sections = [];
  const add = (value) => {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (trimmed) sections.push(trimmed);
  };
  add(title);
  add(body);
  for (const comment of comments) {
    const text = comment.body.trim();
    if (!text) continue;
    const author = comment.author ? `@${comment.author}` : 'comment';
    const when = comment.created_at ? ` (${comment.created_at})` : '';
    sections.push(`${author}${when}:\n${text}`);
  }
  if (!sections.length) return null;
  let excerpt = '';
  for (const section of sections) {
    const separator = excerpt ? '\n\n' : '';
    const remaining = MAX_EXCERPT - excerpt.length - separator.length;
    if (remaining <= 0) break;
    if (section.length <= remaining) {
      excerpt += separator + section;
    } else {
      const marker = '...';
      if (remaining <= marker.length) {
        excerpt += separator + marker.slice(0, remaining);
      } else {
        excerpt += separator + section.slice(0, remaining - marker.length) + marker;
      }
      break;
    }
  }
  return excerpt || null;
}

export function normalizeGithubIssue(input, options = {}) {
  if (!input || typeof input !== 'object') invalid('expected repository, issue and comments');
  const repository = input.repository;
  const issue = input.issue;
  if (!repository || typeof repository !== 'object') invalid('repository is required');
  if (!issue || typeof issue !== 'object') invalid('issue is required');
  if (issue.pull_request) invalid('expected an issue, not a pull request');
  if (!Array.isArray(input.comments)) invalid('comments array is required');
  const repositoryId = nonEmpty(repository.node_id);
  if (!repositoryId) invalid('repository node_id is missing');
  const issueId = nonEmpty(issue.node_id);
  if (!issueId) invalid('issue node_id is missing');

  const canonical = canonicalUrl(issue, repository);
  const title = typeof issue.title === 'string' ? issue.title : '';
  const body = typeof issue.body === 'string' ? issue.body : '';
  const state = nonEmpty(issue.state)?.toLowerCase() ?? null;
  const labels = sortedUnique((Array.isArray(issue.labels) ? issue.labels : [])
    .map((label) => nonEmpty(label?.name)));
  const assignees = sortedUnique((Array.isArray(issue.assignees) ? issue.assignees : [])
    .map((user) => nonEmpty(user?.login)));
  const milestoneSource = issue.milestone && typeof issue.milestone === 'object' ? issue.milestone : null;
  const milestone = milestoneSource ? {
    id: nonEmpty(milestoneSource.node_id),
    number: Number.isInteger(milestoneSource.number) ? milestoneSource.number : null,
    title: typeof milestoneSource.title === 'string' ? milestoneSource.title : null,
    state: nonEmpty(milestoneSource.state)?.toLowerCase() ?? null,
  } : null;
  const comments = input.comments.map(normalizeComment).sort((a, b) =>
    compare(a.created_at ?? '', b.created_at ?? '') || compare(a.id, b.id));

  const projection = {
    provider: PROVIDER,
    resource_type: 'issue',
    source: repositoryId,
    external_id: issueId,
    url: canonical.url,
    number: canonical.number,
    title,
    body,
    state,
    state_reason: nonEmpty(issue.state_reason),
    locked: typeof issue.locked === 'boolean' ? issue.locked : null,
    author: nonEmpty(issue.user?.login),
    author_association: nonEmpty(issue.author_association),
    labels,
    assignees,
    milestone,
    created_at: nonEmpty(issue.created_at),
    closed_at: nonEmpty(issue.closed_at),
    comments,
  };
  const contentHash = createHash('sha256').update(JSON.stringify(projection)).digest('hex');
  const snapshot = nonEmpty(issue.updated_at) ?? contentHash;
  const retrievedRaw = options.retrievedAt ?? new Date().toISOString();
  const retrievedMs = Date.parse(retrievedRaw);
  if (!Number.isFinite(retrievedMs)) invalid('retrieved_at is not a valid timestamp');
  const excerpt = buildExcerpt(title, body, comments);

  return {
    provider: PROVIDER,
    resource_type: 'issue',
    source: repositoryId,
    external_id: issueId,
    url: canonical.url,
    snapshot,
    content_hash: contentHash,
    retrieved_at: new Date(retrievedMs).toISOString(),
    ...(excerpt ? { excerpt } : {}),
  };
}

export function readGithubIssue(ownerRepo, issueNumber, options = {}) {
  const { owner, repo, number } = parseGithubTarget(ownerRepo, issueNumber);
  const repository = api(`repos/${owner}/${repo}`);
  const issue = api(`repos/${owner}/${repo}/issues/${number}`);
  const rawComments = api(`repos/${owner}/${repo}/issues/${number}/comments?per_page=100`, { paginate: true });
  const comments = Array.isArray(rawComments)
    ? rawComments.flatMap((page) => Array.isArray(page) ? page : [page]) : [];
  return normalizeGithubIssue({ repository, issue, comments }, options);
}
