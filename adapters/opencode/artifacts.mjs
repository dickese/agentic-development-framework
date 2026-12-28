import Ajv from 'ajv/dist/2020.js';
import { parse } from 'yaml';
import { randomUUID, createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const digest = (value) => createHash('sha256').update(value).digest('hex');

export function requireGate(condition, code, reason) {
  if (!condition) throw new Error(`${code}: ${reason}`);
}

export function relativeFile(root, name) {
  requireGate(typeof name === 'string' && /^[\p{L}\p{N}_. /-]+$/u.test(name) &&
    name.split('/').every((part) => part && part !== '.' && part !== '..' && !/[ .]$/.test(part)),
  'INVALID_PATH', String(name));
  return path.resolve(root, name);
}

export function readLocal(root, name, maxBytes = 64_000) {
  const file = relativeFile(root, name);
  const actual = realpathSync(file);
  const relative = path.relative(realpathSync(root), actual);
  requireGate(relative && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative),
    'INVALID_PATH', name);
  const stat = statSync(actual);
  requireGate(stat.isFile() && stat.size <= maxBytes, 'INVALID_ARTIFACT', name);
  return readFileSync(actual, 'utf8');
}

export function taskPackage(root, id, proposed = new Map()) {
  requireGate(/^TASK-[0-9]+$/.test(id), 'INVALID_TASK', id);
  const read = (name) => proposed.get(name) ?? readLocal(root, name);
  const source = read(`tasks/${id}.yaml`);
  const document = parse(source);
  const schema = JSON.parse(readLocal(root, 'specifications/schemas/task.schema.json'));
  const validate = new Ajv().compile(schema);
  requireGate(validate(document), 'INVALID_TASK', JSON.stringify(validate.errors));
  const { task } = document;
  requireGate(task.id === id, 'INVALID_TASK', 'Task ID does not match filename');
  requireGate(new Set(task.acceptance_criteria.map(({ id }) => id)).size === task.acceptance_criteria.length,
    'INVALID_TASK', 'Acceptance criterion IDs must be unique');
  const references = new Set([...task.design_refs ?? [], ...task.implementation_refs ?? [],
    ...task.adr_refs ?? [], ...task.context?.references ?? []]);
  for (const skill of new Set(['framework-operating-contract', 'skill-selection', 'context-engineering',
    'minimal-implementation', ...task.context?.skills ?? []])) {
    requireGate(/^[a-z0-9-]+$/.test(skill), 'CONTEXT_INVALID', skill);
    references.add(`skills/global/${skill}/SKILL.md`);
  }
  const contents = [...references].map((name) => {
    try {
      return { name, body: read(name) };
    } catch (error) {
      throw new Error(`CONTEXT_MISSING: ${name}`, { cause: error });
    }
  });
  const prompt = [source, ...contents.map(({ name, body }) => `\n--- ${name} ---\n${body}`)].join('\n');
  const budget = { compact: 20_000, standard: 48_000, extended: 96_000 }[task.context?.budget_profile ?? 'standard'];
  requireGate(Buffer.byteLength(prompt) <= budget, 'CONTEXT_INVALID', 'Context exceeds byte budget');
  return { task, revision: digest(prompt), prompt, references: [...references] };
}

export function withLock(lock, operation) {
  mkdirSync(path.dirname(lock), { recursive: true });
  try {
    mkdirSync(lock);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error(`DISPATCH_CONFLICT: ${path.basename(lock)} is locked`);
  }
  try {
    return operation();
  } finally {
    rmdirSync(lock);
  }
}

export function ledger(root, id) {
  requireGate(/^TASK-[0-9]+$/.test(id), 'INVALID_TASK', id);
  const file = path.join(root, 'execution-history', 'opencode', `${id}.json`);
  return jsonLedger(file, () => ({ task_id: id, attempts: {}, status: 'draft' }), (record) => ({
    status: record.status, current: record.current ?? null, approval: record.approval?.revision ?? null,
  }));
}

export const dispatchLock = (root, operation) =>
  withLock(path.join(root, 'execution-history', 'opencode', 'dispatch.lock'), operation);

export function jsonLedger(file, initial, transition) {
  function read() {
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return initial();
    }
  }
  return {
    read,
    update(operation) {
      return withLock(`${file}.lock`, () => {
        const temp = `${file}.${randomUUID()}.tmp`;
        try {
          const record = read();
          const before = transition?.(record);
          const result = operation(record);
          const after = transition?.(record);
          if (transition && JSON.stringify(before) !== JSON.stringify(after)) {
            (record.transitions ??= []).push({ at: new Date().toISOString(), before, after });
          }
          writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx', flush: true });
          renameSync(temp, file);
          return result;
        } finally {
          try { unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
      });
    },
  };
}
