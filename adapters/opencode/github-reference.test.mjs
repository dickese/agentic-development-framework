import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeGithubIssue, parseGithubTarget } from './github-reference.mjs';

const MAX_EXCERPT = 16_000;
const repository = {
  node_id: 'R_kgDOWc_6ZQ',
  full_name: 'example/project',
  html_url: 'https://github.com/example/project',
};

function issue(overrides = {}) {
  return {
    node_id: 'I_kwDOExample1',
    number: 42,
    html_url: 'https://github.com/example/project/issues/42',
    title: 'Example issue',
    body: 'Issue body',
    state: 'open',
    state_reason: null,
    locked: false,
    user: { login: 'alice' },
    author_association: 'OWNER',
    labels: [{ name: 'feature' }, { name: 'framework' }],
    assignees: [{ login: 'bob' }],
    milestone: { node_id: 'MI_kwDOExample', number: 3, title: 'M1', state: 'open' },
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
    closed_at: null,
    ...overrides,
  };
}

const comments = [
  { node_id: 'IC_kwDOOne', user: { login: 'carol' }, created_at: '2026-01-01T01:00:00Z',
    updated_at: '2026-01-01T01:00:00Z', body: 'First comment', author_association: 'MEMBER' },
];

test('normalizeGithubIssue produces a provider-neutral observation from REST fields', () => {
  const observation = normalizeGithubIssue({ repository, issue: issue(), comments },
    { retrievedAt: '2026-01-03T00:00:00.000Z' });
  assert.equal(observation.provider, 'github.com');
  assert.equal(observation.resource_type, 'issue');
  assert.equal(observation.source, 'R_kgDOWc_6ZQ');
  assert.equal(observation.external_id, 'I_kwDOExample1');
  assert.equal(observation.url, 'https://github.com/example/project/issues/42');
  assert.equal(observation.snapshot, '2026-01-02T00:00:00Z');
  assert.equal(observation.retrieved_at, '2026-01-03T00:00:00.000Z');
  assert.match(observation.content_hash, /^[a-f0-9]{64}$/);
  assert.match(observation.excerpt, /^Example issue\n\nIssue body/);
  assert.match(observation.excerpt, /@carol \(2026-01-01T01:00:00Z\):\nFirst comment/);
});

test('GitHub content hash is semantic and stable across ordering but detects content changes', () => {
  const base = normalizeGithubIssue({ repository, issue: issue(), comments });
  const reordered = normalizeGithubIssue({
    repository,
    issue: issue({ labels: [{ name: 'framework' }, { name: 'feature' }] }),
    comments,
  });
  assert.equal(reordered.content_hash, base.content_hash);
  assert.equal(reordered.snapshot, base.snapshot);
  const changed = normalizeGithubIssue({ repository, issue: issue({ body: 'Changed body' }), comments });
  assert.notEqual(changed.content_hash, base.content_hash);
  const commented = normalizeGithubIssue({ repository, issue: issue(), comments: [
    ...comments,
    { node_id: 'IC_kwDOTwo', user: { login: 'dave' }, created_at: '2026-01-02T00:00:00Z',
      updated_at: '2026-01-02T00:00:00Z', body: 'Second comment' },
  ] });
  assert.notEqual(commented.content_hash, base.content_hash);
});

test('GitHub excerpt is bounded and preserves ordered discussion excerpts', () => {
  const bounded = normalizeGithubIssue({ repository,
    issue: issue({ title: 'Title', body: 'x'.repeat(MAX_EXCERPT * 2) }), comments: [] });
  assert.ok(bounded.excerpt.length <= MAX_EXCERPT);
  assert.ok(bounded.excerpt.startsWith('Title\n\nxxx'));
  const discussion = normalizeGithubIssue({ repository, issue: issue({ title: 'T', body: 'B' }), comments: [
    { node_id: 'IC_1', user: { login: 'first' }, created_at: '2026-01-01T01:00:00Z',
      updated_at: '2026-01-01T01:00:00Z', body: `one ${'a'.repeat(400)}` },
    { node_id: 'IC_2', user: { login: 'second' }, created_at: '2026-01-01T02:00:00Z',
      updated_at: '2026-01-01T02:00:00Z', body: `two ${'b'.repeat(MAX_EXCERPT)}` },
  ] });
  assert.ok(discussion.excerpt.length <= MAX_EXCERPT);
  assert.ok(discussion.excerpt.indexOf('@first') < discussion.excerpt.indexOf('@second'));
  assert.ok(discussion.excerpt.endsWith('...'));
});

test('GitHub canonical URL must belong to returned repository and issue number', () => {
  const renamed = normalizeGithubIssue({
    repository: { node_id: 'R_kgDONew', full_name: 'example/renamed',
      html_url: 'https://github.com/example/renamed' },
    issue: issue({ html_url: 'https://github.com/example/renamed/issues/42' }),
    comments: [],
  });
  assert.equal(renamed.url, 'https://github.com/example/renamed/issues/42');
  assert.throws(() => normalizeGithubIssue({
    repository: { node_id: 'R_kgDONew', full_name: 'example/renamed' },
    issue: issue({ html_url: 'https://github.com/example/project/issues/42' }),
    comments: [],
  }), /does not match repository\.full_name and issue number/);
  assert.throws(() => normalizeGithubIssue({ repository,
    issue: issue({ html_url: 'https://github.com/example/project/issues/43' }), comments: [] }),
  /does not match repository\.full_name and issue number/);
  assert.throws(() => normalizeGithubIssue({ repository,
    issue: issue({ pull_request: { html_url: 'https://github.com/example/project/pull/42' } }), comments: [] }),
  /expected an issue, not a pull request/);
});

test('parseGithubTarget validates owner/repo and positive issue numbers', () => {
  assert.deepEqual(parseGithubTarget('example/project', '42'), { owner: 'example', repo: 'project', number: 42 });
  for (const target of ['example', 'example/', '/project', 'https://github.com/example/project', '../project', '-bad/project']) {
    assert.throws(() => parseGithubTarget(target, '42'), /expected <owner\/repo>|expected a positive issue number/);
  }
  for (const number of ['0', '-1', '1.5', 'abc', '']) {
    assert.throws(() => parseGithubTarget('example/project', number), /expected a positive issue number/);
  }
});
