# LoopForge Adapter Guidance

LoopForge is an optional future adapter. Any implementation follows the [Runtime Adapter Contract](../../../specifications/architecture/runtime-adapter-contract.md), [Runtime Capability Model](../../../specifications/architecture/runtime-capability-model.md), and [Execution Governance](../../../specifications/architecture/execution-governance.md). Framework Core retains dispatch and acceptance authority.

Audit the exact installed version/tag and matching API before implementation. Verify issues/tasks, workflows, runs, streams/events, artifacts, approvals, agents, executors, and workspaces. Do not assume current-main APIs exist in older releases.

Map framework tasks to issues/tasks where supported, templates to reusable workflows, steps to supported nodes, attempts to run IDs, and evidence to artifact references. Keep framework task, LoopForge run, and executor session states distinct. Use idempotent dispatch, event updates where available, and periodic reconciliation.

Prefer documented HTTP/MCP APIs; avoid direct database coupling. Do not rebuild process, session, sandbox/workspace, scheduler, or dashboard infrastructure without an audited capability gap.

## Canonical skill selection and context injection

Before dispatching a framework-managed task:
1. Read the framework skill registry and the four always-on canonical skills.
2. Classify task intent, lifecycle phase, affected surfaces, and risk; select specialized skills from their frontmatter triggers/exclusions.
3. Resolve skill dependencies separately from task/runtime conditions. Enforce the context budget; do not load the full skill library.
4. Compile selected skill ID/version/path/reason/provenance into the context package using the framework schema. Include the selected skill bodies or stable accessible references in executor context.
5. Record omitted relevant candidates and why they were not loaded when that helps audit selection.
6. Recompile when the task phase, task version, or relevant project context changes.

Run only work authorized by Framework Core. If dynamic context injection is unavailable, use a supported context/artifact mechanism or refuse work that requires an unsupported capability. Do not patch internal databases or assume an undocumented API.
