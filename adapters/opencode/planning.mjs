// Core planning records. Canonical artifact bodies are published through the existing Git workflow.
import path from 'node:path';
import Ajv from 'ajv/dist/2020.js';
import { parse } from 'yaml';
import { digest, dispatchLock, jsonLedger, ledger, readLocal, relativeFile, requireGate, taskPackage } from './artifacts.mjs';

const taskId = /^TASK-[0-9]+$/;
const fingerprint = /^[0-9a-f]{64}$/;
const MAX_CHANGES = 64;
const taskPath = (id) => `tasks/${id}.yaml`;
const eligible = ['draft', 'ready', 'failed', 'cancelled'];
const kinds = {
  requirement: /^(FR|NFR)-[0-9]+$/, feature: /^FEAT-[0-9]+$/, design: /^FEAT-[0-9]+$/,
  implementation: /^IMPL-[A-Z0-9-]+$/, adr: /^ADR-[0-9]+$/, task: taskId,
};
const hash = (value) => digest(JSON.stringify(value));
const ordered = (items, key) => [...items].sort((a, b) => key(a) < key(b) ? -1 : Number(key(a) > key(b)));
const gate = (condition, message) => requireGate(condition, 'INVALID_PLAN', message);
const hasText = (value) => typeof value === 'string' && Boolean(value.trim());

const plans = (root) => jsonLedger(path.join(root, 'execution-history', 'opencode', 'planning.json'),
  () => ({ references: {}, links: [], proposals: {}, task_plans: {} }));

function readOptional(root, name) {
  try { return readLocal(root, name); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}

function artifact(root, { kind, id, path: file }) {
  relativeFile(root, file);
  gate(hasText(id) && (Object.hasOwn(kinds, kind) && kinds[kind].test(id) ||
    ['attempt', 'verification', 'evidence'].includes(kind) && file.startsWith('execution-history/')),
  `Invalid artifact identity: ${kind}:${id}`);
  gate(kind !== 'task' || file === taskPath(id), `Invalid Task path: ${file}`);
  return { kind, id, path: file };
}

function yamlArtifact(root, kind, id, body) {
  const schema = kind === 'implementation' ? 'implementation-spec' : kind;
  const validate = new Ajv({ validateFormats: false }).compile(JSON.parse(readLocal(root, `specifications/schemas/${schema}.schema.json`)));
  const document = parse(body);
  gate(validate(document) && document[kind].id === id, `Invalid ${kind} artifact: ${id}`);
  return document[kind];
}

function snapshotArtifact(root, target, body = readLocal(root, target.path)) {
  if (target.kind === 'feature' || target.kind === 'implementation' && /\.ya?ml$/i.test(target.path)) {
    yamlArtifact(root, target.kind, target.id, body);
  }
  return { ...target, revision: digest(body), body };
}

const featureTargets = (feature) => [
  ...feature.requirements.map((item) => ({ ...item, kind: 'requirement' })),
  { ...feature.design, id: feature.id, kind: 'design' },
  ...feature.implementations.map((item) => ({ ...item, kind: 'implementation' })),
  ...feature.tasks.map((item) => ({ ...item, kind: 'task' })),
];

export function referenceIdentity({ provider, resource_type, source, external_id }) {
  return hash([provider, resource_type, source ?? null, external_id]);
}

export function observeReference(root, observation) {
  const validate = new Ajv().compile(JSON.parse(readLocal(root, 'specifications/schemas/external-reference.schema.json')));
  gate(validate(observation), JSON.stringify(validate.errors));
  const url = new URL(observation.url);
  gate(['https:', 'http:'].includes(url.protocol) && !url.username && !url.password, 'Expected a canonical HTTP(S) URL');
  const observedAt = Date.parse(observation.retrieved_at);
  gate(Number.isFinite(observedAt), 'Invalid retrieval time');
  const id = referenceIdentity(observation);
  const revision = hash([observation.snapshot, observation.content_hash ?? null]);
  return dispatchLock(root, () => plans(root).update((state) => {
    const ref = state.references[id] ??= { current: revision, snapshots: {} };
    gate(!ref.current_url || new URL(ref.current_url).origin === url.origin,
      'Canonical URL changed origin; use a new provider/source identity');
    const latest = Date.parse(ref.last_observed_at);
    gate(!Number.isFinite(latest) || observedAt > latest || observedAt === latest && revision === ref.current,
      'Observation is older than the current snapshot');
    ref.last_observed_at = new Date(observedAt).toISOString();
    ref.current_url = url.href;
    ref.snapshots[revision] ??= { ...observation, retrieved_at: ref.last_observed_at };
    ref.current = revision;
    return { id, revision };
  }));
}

export function linkReference(root, input) {
  const target = artifact(root, input.artifact);
  gate(['source', 'context', 'evidence'].includes(input.relation), 'Invalid reference relationship');
  return dispatchLock(root, () => plans(root).update((state) => {
    const linked = snapshotArtifact(root, target);
    const reference = fingerprint.test(input.reference) && state.references[input.reference];
    gate(reference && Object.hasOwn(reference.snapshots, input.revision), 'Unknown reference snapshot');
    const link = { artifact: target, artifact_revision: linked.revision,
      relation: input.relation, reference: input.reference, revision: input.revision };
    if (!state.links.some((existing) => hash(existing) === hash(link))) state.links.push(link);
    return link;
  }));
}

const artifactKey = ({ kind, id }) => `${kind}:${id}`;
const planningLinks = (state, artifacts) => {
  const keys = new Set(artifacts.map(artifactKey));
  return ordered(state.links.filter((link) => keys.has(artifactKey(link.artifact)) && link.relation !== 'evidence'), hash);
};

function inspect(root, state, { entry: input, context = [], repository_context = [] }) {
  const entry = input.kind === 'external' ? { kind: 'external', reference: input.reference } : artifact(root, input);
  const targets = entry.kind === 'external' ? context : [entry, ...context];
  gate(['requirement', 'feature', 'design', 'task', 'external'].includes(entry.kind), 'Unsupported planning entry');
  const found = new Map();
  const repository = new Set(repository_context);
  function add(input, expand = false) {
    const target = artifact(root, input);
    const key = artifactKey(target);
    if (found.has(key)) {
      gate(found.get(key).path === target.path, `Conflicting paths for ${key}`);
      return;
    }
    const item = snapshotArtifact(root, target);
    found.set(key, item);
    if (target.kind === 'task') {
      for (const file of taskPackage(root, target.id).references) repository.add(file);
    }
    if (target.kind === 'feature' && expand) {
      const feature = yamlArtifact(root, 'feature', target.id, item.body);
      for (const related of featureTargets(feature)) add(related);
      for (const file of feature.adr_refs) repository.add(file);
    }
  }
  for (const target of targets) add(target, true);
  if (entry.kind === 'external') {
    for (const link of [...state.links].reverse()) {
      if (link.reference === entry.reference && link.relation !== 'evidence' &&
        Object.hasOwn(kinds, link.artifact.kind) && !found.has(artifactKey(link.artifact))) add(link.artifact, true);
    }
  }
  const artifacts = ordered(found.values(), artifactKey);
  const files = [...repository].sort().map((file) => {
    const body = readLocal(root, file);
    return { path: file, revision: digest(body), body };
  });
  const links = planningLinks(state, artifacts);
  const ids = new Set(links.map(({ reference }) => reference));
  if (entry.kind === 'external') ids.add(entry.reference);
  const references = [...ids].sort().map((id) => {
    const ref = fingerprint.test(id) && state.references[id];
    gate(ref, `Unknown external reference: ${id}`);
    return { id, revision: ref.current, ...ref.snapshots[ref.current], current_url: ref.current_url };
  });
  const revisions = (items) => items.map(({ body, ...item }) => item);
  const basis = hash([entry, revisions(artifacts), revisions(files), links, references.map(({ id, revision }) => [id, revision])]);
  return { basis, entry, artifacts, files, references, links,
    linked_snapshots: links.map(({ reference, revision }) => ({ reference, revision, ...state.references[reference].snapshots[revision] })),
    evidence: state.links.filter((link) => link.relation === 'evidence' && found.has(artifactKey(link.artifact))) };
}

export const inspectPlanning = (root, request) => inspect(root, plans(root).read(), request);

function compileDag(root, selected, drafts) {
  const nodes = new Map();
  const visiting = new Set();
  function visit(id) {
    gate(!visiting.has(id), `Blocking dependency cycle at ${id}`);
    if (nodes.has(id)) return;
    visiting.add(id);
    const { task, revision } = taskPackage(root, id, drafts);
    const blocks = (task.dependencies ?? []).filter(({ relation }) => relation === 'blocks');
    gate(new Set(blocks.map(({ task_id }) => task_id)).size === blocks.length, `Duplicate blocker for ${id}`);
    for (const { task_id: dependency } of ordered(blocks, ({ task_id }) => task_id)) visit(dependency);
    visiting.delete(id);
    nodes.set(id, { id, revision, blocks, selected: selected.includes(id) });
  }
  for (const id of [...selected].sort()) visit(id);
  return [...nodes.values()];
}

export function proposePlan(root, request) {
  return dispatchLock(root, () => plans(root).update((state) => {
    const view = inspect(root, state, request);
    gate(request.basis === view.basis, 'Inputs changed; inspect again');
    const { summary, findings: inputFindings = [], changes = [], tasks = [] } = request;
    gate(Array.isArray(changes), 'Provide a changes array');
    gate(changes.length <= MAX_CHANGES, `Too many proposed changes: ${changes.length} (max ${MAX_CHANGES})`);
    const findings = inputFindings.map(({ kind, detail }) => ({ kind, detail }));
    gate(hasText(summary) && findings.every(({ kind, detail }) =>
      ['conflict', 'ambiguity', 'assumption', 'risk'].includes(kind) && hasText(detail)), 'Provide an analysis summary and valid findings');
    const selected = [...new Set(tasks)].sort();
    gate(selected.every((id) => taskId.test(id)) && (request.entry.kind !== 'task' ||
      selected.length === 1 && selected[0] === request.entry.id), 'A Task entry must stay bounded to that Task');
    const known = new Map(view.artifacts.map((item) => [artifactKey(item), item]));
    const drafts = new Map();
    const changedIds = new Set();
    const revisions = changes.map((input) => {
      const target = artifact(root, input);
      gate(Object.hasOwn(kinds, target.kind) && !drafts.has(target.path) && hasText(input.body) &&
        !changedIds.has(artifactKey(target)) && Buffer.byteLength(input.body) <= 64_000 && hasText(input.reason),
      `Invalid proposed change: ${target.path}`);
      const prior = readOptional(root, target.path);
      const existing = known.get(artifactKey(target));
      gate(prior === null ? !existing && (target.kind === 'task' || target.path.startsWith('project-docs/')) :
        existing?.path === target.path, `Inspect the existing artifact before proposing an update: ${target.path}`);
      gate(target.kind !== 'task' || selected.includes(target.id), `Changed Task must be selected: ${target.id}`);
      if (target.kind === 'task') {
        const record = ledger(root, target.id).read();
        gate(!record.approval && !state.task_plans[target.id] && !record.current, `Propose a successor instead of rewriting ${target.id}`);
      }
      const { revision } = snapshotArtifact(root, target, input.body);
      gate(prior === null || revision !== digest(prior), `No change to ${target.path}`);
      drafts.set(target.path, input.body);
      changedIds.add(artifactKey(target));
      return { ...target, before: prior === null ? null : digest(prior), revision, reason: input.reason };
    });
    const proposedPaths = new Map(revisions.map((target) => [artifactKey(target), target.path]));
    for (const change of revisions.filter(({ kind }) => kind === 'feature')) {
      const feature = yamlArtifact(root, 'feature', change.id, drafts.get(change.path));
      for (const input of featureTargets(feature)) {
        const target = artifact(root, input);
        const key = artifactKey(target);
        gate((proposedPaths.get(key) ?? known.get(key)?.path) === target.path,
          `Inspect or propose the Feature Manifest target: ${target.path}`);
      }
      for (const file of feature.adr_refs) {
        gate(drafts.has(file) || view.files.some((item) => item.path === file) || view.artifacts.some((item) => item.path === file),
          `Inspect or propose the Feature Manifest ADR: ${file}`);
      }
    }
    gate(selected.length || revisions.length || findings.some(({ kind }) => ['conflict', 'ambiguity'].includes(kind)), 'Empty plan');
    const dag = compileDag(root, selected, drafts);
    for (const id of selected) gate(known.has(`task:${id}`) || drafts.has(taskPath(id)), `Inspect the selected Task first: ${id}`);
    const proposed = ordered(revisions, ({ path: file }) => file);
    const inputs = ordered([...new Map([...view.files, ...view.artifacts].map(({ path: file, revision }) => [file, revision])).entries()],
      ([file]) => file).map(([file, revision]) => ({ path: file, revision }));
    const targets = [...view.artifacts, ...proposed, ...dag.map(({ id }) => ({ kind: 'task', id, path: taskPath(id) }))];
    const links = planningLinks(state, targets);
    const plan = { entry: view.entry, basis: view.basis, summary, findings,
      inputs, changes: proposed, dag, links, targets: [...new Map(targets.map(({ kind, id, path: file }) =>
        [artifactKey({ kind, id }), { kind, id, path: file }])).values()],
      references: [...new Set([...view.references.map(({ id }) => id), ...links.map(({ reference }) => reference)])].sort()
        .map((id) => ({ id, revision: state.references[id].current })) };
    const id = hash(plan);
    state.proposals[id] ??= { ...plan, id, drafts: Object.fromEntries(drafts) };
    return state.proposals[id];
  }));
}

function staleReasons(root, state, plan, beforePublication = false) {
  const reasons = [];
  const files = new Map(plan.inputs.map(({ path: file, revision }) => [file, revision]));
  for (const change of plan.changes) files.set(change.path, beforePublication ? change.before : change.revision);
  const drafts = beforePublication ? new Map(Object.entries(plan.drafts)) : undefined;
  for (const [file, revision] of files) {
    try {
      const body = readOptional(root, file);
      const actual = body === null ? null : digest(body);
      if (actual !== revision) reasons.push(`Artifact changed or awaiting publication: ${file} (${actual ?? 'missing'})`);
    } catch { reasons.push(`Artifact unreadable: ${file}`); }
  }
  for (const { id, revision } of plan.references) {
    if (state.references[id]?.current !== revision) reasons.push(`External snapshot changed: ${id} (${state.references[id]?.current ?? 'missing'})`);
  }
  const currentLinks = hash(planningLinks(state, plan.targets));
  if (currentLinks !== hash(plan.links)) reasons.push(`Source/context links changed (${currentLinks})`);
  for (const { id, revision } of plan.dag) {
    try {
      const actual = taskPackage(root, id, drafts).revision;
      if (actual !== revision) reasons.push(`Task package changed or awaiting publication: ${id} (${actual})`);
    } catch { reasons.push(`Task package missing or invalid: ${id}`); }
  }
  return reasons;
}

export function planStatus(root, id) {
  const state = plans(root).read();
  const plan = Object.hasOwn(state.proposals, id) && state.proposals[id];
  gate(plan, `Unknown plan: ${id}`);
  return { ...plan, ...drift(root, state, plan) };
}

function planStale(root, state, plan) {
  if (plan.approval) return staleReasons(root, state, plan, false);
  // Unapproved: either untouched at `before` revisions or already published exactly at the proposed revisions.
  const before = staleReasons(root, state, plan, true);
  if (!before.length) return [];
  const after = staleReasons(root, state, plan, false);
  return after.length ? after : [];
}

function drift(root, state, plan) {
  const stale = planStale(root, state, plan);
  return { stale, drift_token: stale.length ? hash([plan.id, stale]) : null };
}

function managedWorktreeGrant(task, supplied) {
  gate(supplied && typeof supplied === 'object' && !Array.isArray(supplied) &&
    Object.keys(supplied).sort().join(',') === 'managedRoot,targetBranch,taskBranchPrefix',
  `Invalid managed worktree grant for ${task.id}`);
  const { managedRoot, targetBranch, taskBranchPrefix } = supplied;
  // Both the repository key and the worktree root are relative to the Framework workspace.
  gate(typeof managedRoot === 'string' && /^[\p{L}\p{N}_. /-]+$/u.test(managedRoot) &&
    managedRoot.split('/').every((part) => part && part !== '.' && part !== '..' &&
      !/[ .]$/.test(part) && part.toLowerCase() !== '.git'), `Invalid managed root for ${task.id}`);
  const refFragment = (value) => typeof value === 'string' && value.length <= 128 &&
    /^[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(value) && !value.includes('..') &&
    value.split('/').every((part) => part && !part.startsWith('.') && !part.endsWith('.') && !part.endsWith('.lock'));
  gate(refFragment(targetBranch) && refFragment(taskBranchPrefix), `Invalid branch fragment for ${task.id}`);
  return { kind: 'managed', repository: task.repository, managedRoot, targetBranch, taskBranchPrefix };
}

// Called only by the trusted operator. The workspace guard is supplied by governance.
export function approvePlan(root, id, { reference, mode, directoryFor, managedWorktreeFor }) {
  gate(hasText(reference) && ['per-task', 'plan'].includes(mode), 'Invalid approval reference or policy');
  gate(!(directoryFor && managedWorktreeFor), 'directoryFor and managedWorktreeFor are mutually exclusive');
  gate(typeof directoryFor === 'function' || typeof managedWorktreeFor === 'function',
    'Provide directoryFor or managedWorktreeFor');
  return dispatchLock(root, () => plans(root).update((state) => {
    const plan = Object.hasOwn(state.proposals, id) && state.proposals[id];
    gate(plan && !plan.approval, 'Expected an unapproved plan');
    gate(!plan.findings.some(({ kind }) => ['conflict', 'ambiguity'].includes(kind)), 'Resolve conflicts and ambiguities in a new proposal');
    const stale = planStale(root, state, plan);
    requireGate(!stale.length, 'PLAN_STALE', stale.join('; '));
    const at = new Date().toISOString();
    const grants = {};
    for (const node of plan.dag.filter(({ selected }) => selected)) {
      const { task, revision } = taskPackage(root, node.id, new Map(Object.entries(plan.drafts)));
      const record = ledger(root, node.id).read();
      gate(eligible.includes(record.status) && ['draft', 'ready'].includes(task.status), `Cannot rebind ${node.id} in ${record.status}`);
      gate(!record.approval || record.approval.revision === revision, `Existing approval is for a different revision: ${node.id}`);
      const prior = state.proposals[state.task_plans[node.id]];
      const priorNode = prior?.dag.find(({ id: taskID }) => taskID === node.id);
      gate(!prior || priorNode?.revision === revision,
        `Propose a successor instead of rewriting ${node.id}`);
      const extra = task.human_approval?.required_before_execution === true || ['high', 'critical'].includes(task.verification.risk_level);
      const common = { revision, reference, at, automatic: mode === 'plan' && !extra, plan_id: id };
      grants[node.id] = managedWorktreeFor ?
        { ...common, worktree: managedWorktreeGrant(task, managedWorktreeFor(task)) } :
        { ...common, directory: directoryFor(task) };
      state.task_plans[node.id] = id;
    }
    plan.approval = { reference, mode, at, grants };
    return plan;
  }));
}

// Operator-only: withdraw an unapproved proposal (e.g. an analysis-only plan)
// so it stops gating legacy Task approval. Approved/bound plans cannot be dismissed.
export function dismissPlan(root, id, { reference }) {
  gate(hasText(reference), 'Supply the human dismissal reference');
  return dispatchLock(root, () => plans(root).update((state) => {
    const plan = Object.hasOwn(state.proposals, id) && state.proposals[id];
    gate(plan && !plan.approval, 'Expected an unapproved plan');
    gate(!Object.values(state.task_plans).includes(id), 'Plan is bound to a Task; dismiss is unavailable');
    delete state.proposals[id];
    (state.dismissed ??= []).push({ id, reference, at: new Date().toISOString() });
    return { dismissed: id, reference };
  }));
}

export function taskPlan(root, id) {
  const state = plans(root).read();
  const plan = state.proposals[state.task_plans[id]];
  if (!plan) return null;
  return { id: plan.id, grant: plan.approval.grants[id], ...drift(root, state, plan) };
}

export function awaitsPlanApproval(root, id, revision) {
  return Object.values(plans(root).read().proposals).some((plan) => !plan.approval &&
    plan.dag.some((node) => node.selected && node.id === id && node.revision === revision));
}

export function planningSummary(root) {
  const state = plans(root).read();
  return Object.values(state.proposals).slice(-24).map((plan) => ({ id: plan.id,
    approved: Boolean(plan.approval), blocked: plan.findings.some(({ kind }) => ['conflict', 'ambiguity'].includes(kind)),
    stale: planStale(root, state, plan) }));
}
