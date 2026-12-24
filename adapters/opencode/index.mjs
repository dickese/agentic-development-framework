import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ledger, readLocal, requireGate, taskPackage } from './artifacts.mjs';
import { executorPermissions, prepare, readActions, reconcile, reviewPermissions, snapshot } from './governance.mjs';

export default {
  id: 'framework.runtime',
  async setup(ctx) {
    // Install at <framework-workspace>/.opencode/plugins/framework.
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    if (ctx.app.version !== '2.6.7') return;
    const config = JSON.parse(readLocal(root, '.opencode/framework.json'));
    const coordinator = 'framework-coordinator';
    const reviewer = 'framework-reviewer';
    const managed = (agent) => agent === reviewer || agent === coordinator;
    const operations = new Set(['framework_dispatch', 'framework_status', 'framework_cancel', 'framework_review', 'framework_capabilities', 'framework_recover']);
    const permitted = (agent, operation) => readActions.includes(operation) ||
      agent === coordinator && (operations.has(operation) || operation === 'skill');
    function managedExecutor(sessionID) {
      if (!sessionID) return false;
      const directory = path.join(root, 'execution-history', 'opencode');
      let files;
      try {
        files = readdirSync(directory);
      } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
      }
      for (const file of files) {
        if (!/^TASK-[0-9]+\.json$/.test(file)) continue;
        const { attempts } = ledger(root, file.slice(0, -5)).read();
        if (Object.values(attempts).some((attempt) => attempt.sessionID === sessionID)) return true;
      }
      return false;
    }
    function policyAllows(agent, sessionID, operation) {
      if (managed(agent)) return permitted(agent, operation);
      return readActions.includes(operation) || operation === 'edit' || !managedExecutor(sessionID);
    }
    await ctx.tool.hook('execute.before', ({ agent, sessionID, tool }) => {
      requireGate(policyAllows(agent, sessionID, tool), 'POLICY_DENIED', `${agent}: ${tool}`);
    });
    await ctx.permission.hook('evaluate', (event) => {
      if (!policyAllows(event.agent, event.sessionID, event.action)) event.effect = 'deny';
    });

    function register(editor, name, description, properties, execute) {
      editor.add({
        name: `framework_${name}`, description,
        input: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
        async execute(input, context) {
          requireGate(context.agent === coordinator, 'POLICY_DENIED', 'Use the framework coordinator');
          return { content: JSON.stringify(await execute(input, context)) };
        },
      });
    }

    async function child({ sessionID, parentID, directory, agent, permissions, model, prompt }) {
      await ctx.session.create({ id: sessionID, parentID, title: `Framework: ${agent}`, agent, permissions, ...(model ? { model } : {}) });
      await ctx.session.move({ sessionID, directory, delivery: 'steer' });
      const response = await ctx.session.get({ sessionID });
      const session = response.data ?? response;
      requireGate(path.relative(session.location.directory, directory) === '', 'WORKSPACE_CONFLICT', 'Child did not move to the approved worktree');
      await ctx.session.prompt({ sessionID, id: `msg_${sessionID.slice(4)}`, text: prompt });
    }

    async function discover() {
      const { data: agents } = await ctx.agent.list();
      const { data: models } = await ctx.model.list();
      return config.profiles.filter(({ agent, model }) => agents.some(({ id }) => id === agent) &&
        (!model || models.some(({ id, providerID }) => id === model.id && providerID === model.providerID)));
    }

    const string = { type: 'string', minLength: 1 };
    const identity = { taskId: string, key: string };
    const recordAttempt = (taskId, key) => {
      const record = ledger(root, taskId).read();
      requireGate(Object.hasOwn(record.attempts, key), 'INVALID_ATTEMPT', key);
      return record.attempts[key];
    };
    async function status(taskId, key) {
      const attempt = recordAttempt(taskId, key);
      if (attempt.review) {
        if (attempt.review.status !== 'pending') return attempt;
        const response = await ctx.session.get({ sessionID: attempt.review.sessionID });
        const session = response.data ?? response;
        if (session.outcome && !(session.time?.busy > (session.time?.idle ?? 0))) {
          const context = await ctx.session.context({ sessionID: session.id });
          const messages = context.data ?? context;
          return ledger(root, taskId).update((record) => {
            const current = record.attempts[key];
            current.review.status = session.outcome;
            current.review.messages = messages.map(({ id }) => id);
            return current;
          });
        }
        return attempt;
      }
      const response = await ctx.session.get({ sessionID: attempt.sessionID });
      const session = response.data ?? response;
      return reconcile(root, taskId, key, session);
    }

    async function runAttempt(taskId, key, attempt, profile, prompt) {
      try {
        await child({ ...attempt, directory: attempt.workspace.directory, agent: profile.agent, model: profile.model,
          permissions: executorPermissions(attempt.workspace.files),
          prompt: `Execute only the approved task below. Write scope: ${attempt.workspace.files.join(', ')}. Leave Git and verification to the coordinator. Report actual changed files and unresolved checks.\n\n${prompt}` });
      } catch (error) {
        ledger(root, taskId).update((record) => {
          const current = record.attempts[key];
          if (current.status === 'reserved') current.status = 'unknown';
        });
        throw new Error(`PARTIAL_FAILURE: ${attempt.sessionID}; reconcile before retrying (${error.message})`, { cause: error });
      }
      return ledger(root, taskId).update((record) => {
        const current = record.attempts[key];
        if (current.status === 'reserved') current.status = 'running';
        return current;
      });
    }

    await ctx.tool.transform((editor) => {
      register(editor, 'capabilities', 'Discover configured OpenCode executor profiles', {}, discover);
      register(editor, 'dispatch', 'Dispatch one approved framework task; reuse the same key for duplicate requests', identity,
        async ({ taskId, key }, context) => {
          const directory = ledger(root, taskId).read().approval?.directory;
          const { attempt, profile, prompt, duplicate } = await prepare(root, {
            taskId, key, profiles: await discover(), directory, parentID: context.sessionID,
          });
          if (duplicate) return attempt;
          return runAttempt(taskId, key, attempt, profile, prompt);
        });
      register(editor, 'recover', 'Recover uncertain prompt admission for the same OpenCode session and message IDs', identity,
        async ({ taskId, key }) => {
          const previous = recordAttempt(taskId, key);
          requireGate(previous.status === 'unknown', 'INVALID_ATTEMPT', 'Only uncertain admissions may be recovered');
          const response = await ctx.session.get({ sessionID: previous.sessionID });
          const session = response.data ?? response;
          requireGate(!session.outcome && !session.time?.busy, 'INVALID_ATTEMPT', 'Session has already run; reconcile instead');
          const profiles = await discover();
          const { task, revision, prompt } = taskPackage(root, taskId);
          const required = task.execution.allocation.required_capabilities ?? [];
          const profile = profiles.find(({ id, capabilities }) => id === previous.profile &&
            required.every((item) => capabilities.includes(item)));
          requireGate(profile, 'CAPABILITY_UNAVAILABLE', previous.profile);
          const attempt = ledger(root, taskId).update((record) => {
            const current = record.attempts[key];
            requireGate(record.current === key && current.status === 'unknown' && current.taskRevision === revision &&
              record.approval?.revision === revision, 'DISPATCH_CONFLICT', 'Attempt or approval changed');
            snapshot(root, task, current, true);
            current.status = 'reserved';
            return current;
          });
          return runAttempt(taskId, key, attempt, profile, prompt);
        });
      register(editor, 'status', 'Reconcile an OpenCode attempt or review with framework history', identity,
        ({ taskId, key }) => status(taskId, key));
      register(editor, 'cancel', 'Interrupt an active implementation attempt or review', identity, async ({ taskId, key }) => {
        const attempt = recordAttempt(taskId, key);
        const reviewing = attempt.review?.status === 'pending';
        requireGate(reviewing || ['running', 'unknown'].includes(attempt.status), 'INVALID_ATTEMPT', 'No active session');
        await ctx.session.interrupt({ sessionID: reviewing ? attempt.review.sessionID : attempt.sessionID, resume: false });
        return status(taskId, key);
      });
      register(editor, 'review', 'Start an independent read-only child review of the current output', identity,
        async ({ taskId, key }, context) => {
          const { task, prompt, revision } = taskPackage(root, taskId);
          const { attempt, start } = ledger(root, taskId).update((record) => {
            const current = record.attempts[record.current];
            requireGate(record.status === 'review' && current.key === key && current.taskRevision === revision,
              'POLICY_DENIED', 'Review requires a successful current attempt');
            if (current.review) return { attempt: current, start: false };
            const output = snapshot(root, task, current);
            current.review = { sessionID: `ses_${randomUUID().replaceAll('-', '')}`, status: 'pending', outputRevision: output.revision, files: output.files };
            return { attempt: current, start: true };
          });
          if (start) {
            await child({ sessionID: attempt.review.sessionID, parentID: context.sessionID,
              directory: attempt.workspace.directory, agent: reviewer, permissions: reviewPermissions,
              prompt: `Review revision ${attempt.review.outputRevision}. Read these changed files: ${attempt.review.files.map(({ file }) => file).join(', ')}. Report findings and checks still owed; do not edit.\n\n${prompt}` });
          }
          return attempt.review;
        });
    });
  },
};
