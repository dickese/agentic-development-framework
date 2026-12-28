import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dispatchLock, ledger, readLocal, requireGate, taskPackage } from './artifacts.mjs';
import { dependencyBaseline, deliverCommit, deliverPr, deliverPush, executorPermissions, prepare, readActions, reconcile, reviewPermissions, snapshot, taskAuthorization } from './governance.mjs';
import { selectProfile } from './allocation.mjs';
import { buildOrchestratorContext, isRegisteredOrchestrator, markOrchestratorLost, markOverdue,
  orchestrationSnapshot, orchestratorPrompt, orchestratorRegistry, overdueAttempts,
  registerOrchestratorSession, runAttemptEngineering, selectAdvanceAction } from './orchestrator.mjs';
import { inspectPlanning, planStatus, proposePlan, taskPlan } from './planning.mjs';

export function reconcileStatus(root, taskId, key, session) {
  return reconcile(root, taskId, key, session);
}

export default {
  id: 'framework.runtime',
  async setup(ctx) {
    // Install at <framework-workspace>/.opencode/plugins/framework.
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    if (ctx.app.version !== '2.6.7') return;
    const config = JSON.parse(readLocal(root, '.opencode/framework.json'));
    const coordinator = 'framework-coordinator';
    const orchestrator = config.orchestrator?.agent ?? 'framework-orchestrator';
    const reviewer = 'framework-reviewer';
    const managed = (agent) => agent === reviewer || agent === coordinator || agent === orchestrator;
    const operations = new Set(['framework_dispatch', 'framework_status', 'framework_cancel', 'framework_review', 'framework_capabilities', 'framework_recover', 'framework_engineering',
      'framework_plan_inspect', 'framework_plan_propose', 'framework_plan_status', 'framework_deliver', 'framework_advance']);
    const canCoordinate = (agent, sessionID) => agent === orchestrator && isRegisteredOrchestrator(root, sessionID) ||
      !config.orchestrator && agent === coordinator;
    const permitted = (agent, operation) => readActions.includes(operation) ||
      (agent === coordinator || agent === orchestrator) && (operations.has(operation) || operation === 'skill');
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
      // OpenCode checks each target of its edit, write, and patch tools with the edit permission.
      const action = tool === 'write' || tool === 'patch' ? 'edit' : tool;
      requireGate(policyAllows(agent, sessionID, action), 'POLICY_DENIED', `${agent}: ${tool}`);
    });
    await ctx.permission.hook('evaluate', (event) => {
      if (!policyAllows(event.agent, event.sessionID, event.action)) event.effect = 'deny';
    });

    function register(editor, name, description, properties, execute, required = Object.keys(properties)) {
      editor.add({
        name: `framework_${name}`, description,
        input: { type: 'object', properties, required, additionalProperties: false },
        async execute(input, context) {
          requireGate(canCoordinate(context.agent, context.sessionID),
            'POLICY_DENIED', 'Use the dedicated framework orchestrator session');
          return { content: JSON.stringify(await execute(input, context)) };
        },
      });
    }

    // Control surface for the ordinary user session: start/inspect/recover the
    // dedicated Orchestrator session. Managed executors/reviewers can never call these.
    function registerControl(editor, name, description, execute, properties = {}) {
      editor.add({
        name: `framework_session_${name}`, description,
        input: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
        async execute(input, context) {
          requireGate(!managed(context.agent) && !managedExecutor(context.sessionID)
            && !isRegisteredOrchestrator(root, context.sessionID),
          'POLICY_DENIED', 'Session control belongs to the ordinary user session');
          return { content: JSON.stringify(await execute(input, context)) };
        },
      });
    }

    async function child({ sessionID, parentID, directory, agent, permissions, model, prompt, existing = false }) {
      if (!existing) await ctx.session.create({ id: sessionID, parentID, title: `Framework: ${agent}`, agent, permissions, ...(model ? { model } : {}) });
      const before = await ctx.session.get({ sessionID });
      const location = (before.data ?? before).location.directory;
      if (path.relative(location, directory) !== '') await ctx.session.move({ sessionID, directory, delivery: 'steer' });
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
    const object = (properties, required = Object.keys(properties)) =>
      ({ type: 'object', properties, required, additionalProperties: false });
    const array = (items) => ({ type: 'array', items });
    const artifact = { kind: string, id: string, path: string };
    const planningInput = {
      entry: object({ ...artifact, reference: string }, ['kind']),
      context: array(object(artifact)), repository_context: array(string),
    };
    const recordAttempt = (taskId, key) => {
      const record = ledger(root, taskId).read();
      requireGate(Object.hasOwn(record.attempts, key), 'INVALID_ATTEMPT', key);
      return record.attempts[key];
    };
    const withPlan = (taskId, attempt) => {
      const plan = taskPlan(root, taskId);
      return plan ? { ...attempt, plan_id: plan.id, plan_stale: plan.stale, drift_token: plan.drift_token } : attempt;
    };
    async function status(taskId, key) {
      markOverdue(root);
      const attempt = recordAttempt(taskId, key);
      if (attempt.review) {
        if (attempt.review.status !== 'pending') return withPlan(taskId, attempt);
        const response = await ctx.session.get({ sessionID: attempt.review.sessionID });
        const session = response.data ?? response;
        if (session.outcome && !(session.time?.busy > (session.time?.idle ?? 0))) {
          const context = await ctx.session.context({ sessionID: session.id });
          const messages = context.data ?? context;
          return ledger(root, taskId).update((record) => {
            const current = record.attempts[key];
            current.review.status = session.outcome;
            current.review.messages = messages.map(({ id }) => id);
            return withPlan(taskId, current);
          });
        }
        return withPlan(taskId, attempt);
      }
      const response = await ctx.session.get({ sessionID: attempt.sessionID });
      const session = response.data ?? response;
      return withPlan(taskId, reconcileStatus(root, taskId, key, session));
    }

    async function startOrchestratorSession(parentID) {
      const { context, context_hash } = buildOrchestratorContext(root);
      const sessionID = `ses_${randomUUID().replaceAll('-', '')}`;
      const requested = config.orchestrator?.model;
      const model = requested && { ...requested, ...(config.orchestrator.variant ? { variant: config.orchestrator.variant } : {}) };
      registerOrchestratorSession(root, { sessionID, parentID,
        agent: orchestrator, model: model ?? null,
        variant: config.orchestrator?.variant ?? null, context_hash });
      await ctx.session.create({ id: sessionID, title: 'Framework Orchestrator', agent: orchestrator,
        permissions: [...reviewPermissions, ...[...operations, 'skill'].map((action) => ({ action, resource: '*', effect: 'allow' }))],
        ...(model ? { model } : {}) });
      await ctx.session.prompt({ sessionID, id: `msg_${sessionID.slice(4)}`,
        text: orchestratorPrompt({ context, context_hash }) });
      return { sessionID, context_hash, ready: context.ready ?? orchestrationSnapshot(root).ready };
    }

    async function runAttempt(taskId, key, attempt, profile, prompt, existing = false) {
      try {
        await child({ ...attempt, directory: attempt.workspace.directory, agent: profile.agent, existing,
          model: profile.model ? { ...profile.model, ...(attempt.model?.variant ? { variant: attempt.model.variant } : {}) } : profile.model,
          permissions: executorPermissions(attempt.workspace.files),
          prompt: `Execute only the approved task below. Write scope: ${attempt.workspace.files.join(', ')}. Allocation: ${attempt.allocation?.reason ?? profile.id}; model=${JSON.stringify(attempt.model?.requested ?? profile.model ?? 'agent-default')}; variant=${attempt.model?.variant ?? 'none-declared'}; deadline=${attempt.deadline_at}${attempt.plan_id ? `; plan=${attempt.plan_id}` : ''}. Leave Git and verification to the coordinator. Report actual changed files and unresolved checks.\n\n${prompt}` });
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

    async function dispatch({ taskId, key }, context, expectedPlanId) {
      const record = ledger(root, taskId).read();
      const directory = taskAuthorization(root, taskId, record).approval?.directory;
      const { attempt, profile, prompt, duplicate } = prepare(root, {
        taskId, key, profiles: await discover(), directory, parentID: context.sessionID, expectedPlanId,
        engineeringProfile: config.engineeringProfile,
        verificationBindings: config.verificationBindings, protectedVerificationPaths: config.protectedVerificationPaths,
      });
      return duplicate ? attempt : runAttempt(taskId, key, attempt, profile, prompt);
    }

    const engineering = (input) => runAttemptEngineering(root, { ...input, profileRef: config.engineeringProfile,
      verificationBindings: config.verificationBindings });

    async function review({ taskId, key }, context) {
      const { task, prompt, revision } = taskPackage(root, taskId);
      const selection = config.orchestrator ? selectProfile({
        ...task, execution: { allocation: { role: 'review', required_capabilities: ['review'] } },
      }, await discover()) : null;
      const { attempt, start } = ledger(root, taskId).update((record) => {
        const current = record.attempts[record.current];
        requireGate(record.status === 'review' && current?.key === key && current.taskRevision === revision,
          'POLICY_DENIED', 'Review requires a successful current attempt');
        requireGate(!existsSync(path.join(root, 'execution-history', 'opencode', `${taskId}.engineering.lock`)),
          'DISPATCH_CONFLICT', 'Wait for the engineering operation to finish');
        if (current.review) return { attempt: current, start: false };
        const output = snapshot(root, task, current);
        current.review = { sessionID: `ses_${randomUUID().replaceAll('-', '')}`, status: 'pending',
          outputRevision: output.revision, files: output.files, allocation: selection?.allocation ?? null };
        return { attempt: current, start: true };
      });
      if (start) {
        await child({ sessionID: attempt.review.sessionID, parentID: context.sessionID,
          directory: attempt.workspace.directory, agent: reviewer, permissions: reviewPermissions,
          model: selection?.profile.model && { ...selection.profile.model,
            ...(selection.allocation.resolved_variant ? { variant: selection.allocation.resolved_variant } : {}) },
          prompt: `Review revision ${attempt.review.outputRevision}. Read these changed files: ${attempt.review.files.map(({ file }) => file).join(', ')}.${attempt.plan_id ? ` Plan ${attempt.plan_id} drift at review start: ${taskPlan(root, taskId)?.stale.length ? taskPlan(root, taskId).stale.join('; ') : 'none'}. Report any material drift; do not edit.` : ''} Report findings and checks still owed; do not edit.\n\n${prompt}` });
      }
      return attempt.review;
    }

    await ctx.tool.transform((editor) => {
      register(editor, 'capabilities', 'Discover configured OpenCode executor profiles', {}, discover);
      register(editor, 'plan_inspect', 'Inspect canonical input and observed references. request: {entry:{kind,id,path} or {kind:"external",reference}, context:[{kind,id,path}]}',
        { request: object(planningInput, ['entry']) }, ({ request }) => inspectPlanning(root, request));
      register(editor, 'plan_propose', 'Persist a proposal for operator review. request: inspect arguments plus basis, summary, findings:[{kind,detail}], changes:[{kind,id,path,body,reason}], tasks:[TASK IDs]. Unresolved conflict or ambiguity blocks approval.',
        { request: object({ ...planningInput, basis: string, summary: string,
          findings: array(object({ kind: string, detail: string })),
          changes: array(object({ ...artifact, body: string, reason: string })), tasks: array(string),
        }, ['entry', 'basis', 'summary']) }, ({ request }) => proposePlan(root, request));
      register(editor, 'deliver', 'Deliver an accepted Task mechanically (commit|push|pr); requires ledger status done',
        { action: { type: 'string', enum: ['commit', 'push', 'pr'] }, taskId: string, packet: object({
          message: string, paths: array(string), branch: string, remote: string, base: string, title: string, body: string, draft: { type: 'boolean' },
        }, []), dryRun: { type: 'boolean' } },
        ({ action, taskId, packet, dryRun }) => action === 'commit' ? deliverCommit(root, taskId, packet) :
          action === 'push' ? deliverPush(root, taskId, packet) : deliverPr(root, taskId, packet, { dryRun }),
        ['action', 'taskId', 'packet']);
      register(editor, 'plan_status', 'Read a persisted plan, exact revisions and current drift',
        { id: string }, ({ id }) => planStatus(root, id));
      register(editor, 'engineering', 'Run a managed engineering capability bound to the current attempt (check|start|wait-ready|capture-ui|stop); profile argv only, no free-form shell',
        { taskId: string, key: string, operation: string, checkId: { type: 'string' } },
        engineering, ['taskId', 'key', 'operation']);
      registerControl(editor, 'start', 'Start the dedicated Framework Orchestrator session (separate from this chat), seeded from persisted ledger state',
        async (input, context) => {
          const { current } = orchestratorRegistry(root).read();
          if (current?.status === 'active') return { existing: true, ...current };
          return startOrchestratorSession(context.sessionID);
        });
      registerControl(editor, 'inspect', 'Inspect persisted orchestration state and the dedicated Orchestrator session registry (read-only)',
        () => ({ snapshot: orchestrationSnapshot(root), overdue: overdueAttempts(root),
          orchestrator: orchestratorRegistry(root).read().current }));
      registerControl(editor, 'resume', 'Queue a bounded operator instruction in the dedicated Orchestrator session',
        async ({ instruction }) => {
          const { current } = orchestratorRegistry(root).read();
          requireGate(current, 'INVALID_ATTEMPT', 'Start the dedicated Orchestrator session first');
          requireGate(instruction.trim(), 'INVALID_ATTEMPT', 'Supply a Task instruction');
          await ctx.session.prompt({ sessionID: current.sessionID, text: instruction, delivery: 'queue' });
          return { sessionID: current.sessionID, queued: true };
        }, { instruction: { ...string, maxLength: 2000 } });
      registerControl(editor, 'recover', 'Mark the current Orchestrator session lost and recreate it from persisted ledger state (session-loss recovery)',
        async (input, context) => {
          const { current } = orchestratorRegistry(root).read();
          const lost = current ? markOrchestratorLost(root, 'superseded by explicit session recovery', current.sessionID) : null;
          return { lost, ...(await startOrchestratorSession(context.sessionID)) };
        });
      register(editor, 'dispatch', 'Dispatch one approved framework task; reuse the same key for duplicate requests', identity, dispatch);
      register(editor, 'recover', 'Recover uncertain prompt admission for the same OpenCode session and message IDs', identity,
        async ({ taskId, key }) => {
          const previous = recordAttempt(taskId, key);
          requireGate(previous.status === 'unknown', 'INVALID_ATTEMPT', 'Only uncertain admissions may be recovered');
          const response = await ctx.session.get({ sessionID: previous.sessionID });
          const session = response.data ?? response;
          requireGate(!session.outcome && !session.time?.busy, 'INVALID_ATTEMPT', 'Session has already run; reconcile instead');
          requireGate(!previous.deadline_at || Date.parse(previous.deadline_at) > Date.now(),
            'INVALID_ATTEMPT', 'Attempt deadline expired; cancel and reconcile before retrying');
          const profiles = await discover();
          const { attempt, profile, prompt } = dispatchLock(root, () => ledger(root, taskId).update((record) => {
            const current = record.attempts[key];
            const { task, revision, prompt } = taskPackage(root, taskId);
            const { approval, plan } = taskAuthorization(root, taskId, record);
            requireGate(!plan?.stale.length, 'PLAN_STALE', plan?.stale.join('; '));
            requireGate(record.current === key && current.status === 'unknown' && current.taskRevision === revision &&
              approval?.revision === revision && current.plan_id === approval?.plan_id &&
               (current.managedWorktree ? Boolean(approval.worktree) : current.workspace.directory === approval.directory),
             'DISPATCH_CONFLICT', 'Attempt or approval changed');
            const required = task.execution.allocation.required_capabilities ?? [];
            const profile = profiles.find(({ id, capabilities }) => id === current.profile &&
              required.every((item) => capabilities.includes(item)));
            requireGate(profile, 'CAPABILITY_UNAVAILABLE', current.profile);
             dependencyBaseline(root, task, current.workspace.directory, current.managedWorktree);
            snapshot(root, task, current, true);
            current.status = 'reserved';
            return { attempt: current, profile, prompt };
          }));
          return runAttempt(taskId, key, attempt, profile, prompt, true);
        });
      register(editor, 'advance', 'Advance one persisted transition of the specified approved Plan after an operator requests execution', { planId: string },
        async ({ planId }, context) => {
          requireGate(config.orchestrator, 'POLICY_DENIED', 'Advance requires dedicated Orchestrator mode');
          const guard = path.join(root, 'execution-history', 'opencode', 'advance.lock');
          try { mkdirSync(path.dirname(guard), { recursive: true }); mkdirSync(guard); } catch (error) {
            if (error.code === 'EEXIST') return { action: 'yield', reason: 'another advance step is in progress' };
            throw error;
          }
          try {
            const selected = selectAdvanceAction(root, planId);
            if (selected.action === 'yield') return selected;
            if (selected.action === 'dispatch') {
              return { ...selected, attempt: await dispatch(selected, context, planId) };
            }
            const record = ledger(root, selected.taskId).read();
            const current = record.attempts[selected.key];
            if (selected.action === 'verify-review' && current?.status === 'succeeded') {
              if (current.review) {
                const reviewed = await status(selected.taskId, selected.key);
                return { action: 'yield', taskId: selected.taskId, key: selected.key,
                  reason: `review ${reviewed.review?.status ?? 'pending'}; explicit lifecycle disposition required` };
              }
              const { task, revision } = taskPackage(root, selected.taskId);
              requireGate(revision === current.taskRevision && taskAuthorization(root, selected.taskId, record).approval?.revision === revision,
                'TASK_NOT_APPROVED', 'Task changed or approval is stale; explicit operator disposition required');
              const output = snapshot(root, task, current);
              const checks = new Set([...task.verification.required ?? [], ...task.verification.conditional ?? []]);
              for (const checkId of checks) {
                const latest = current.engineering?.findLast((entry) => entry.check === checkId && entry.output_revision === output.revision);
                if (latest?.passed) continue;
                if (latest) return { ...selected, action: 'yield', checkId, reason: 'verification failed; operator repair disposition required' };
                const routes = current.verificationIntegrity?.approvedDefinition.definition.routes[checkId];
                if (routes?.length !== 1 || routes[0].kind !== 'check') {
                  return { ...selected, action: 'yield', checkId, reason: 'no single approved direct check; use the configured verification workflow' };
                }
                return { ...selected, action: 'check', checkId, ...(await engineering({ ...selected, operation: 'check', checkId })) };
              }
              return { ...selected, action: 'review', review: await review(selected, context) };
            }
            const result = await status(selected.taskId, selected.key);
            return { action: selected.action, taskId: selected.taskId, key: selected.key, status: result.status,
              review_status: result.review?.status ?? null };
          } finally { rmdirSync(guard); }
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
      register(editor, 'review', 'Start an independent read-only child review of the current output', identity, review);
    });
  },
};
