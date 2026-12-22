# LoopForge Adapter Guidance

Audit the exact installed version/tag and matching API before implementation. Verify issues/tasks, workflows, runs, streams/events, artifacts, approvals, agents, executors, and workspaces. Do not assume current-main APIs exist in older releases.

Map framework tasks to issues/tasks where supported, templates to reusable workflows, steps to supported nodes, attempts to run IDs, and evidence to artifact references. Keep framework task, LoopForge run, and executor session states distinct. Use idempotent dispatch, event updates where available, and periodic reconciliation.

Prefer documented HTTP/MCP APIs; avoid direct database coupling. Do not rebuild process, session, sandbox/workspace, scheduler, or dashboard infrastructure without an audited capability gap.