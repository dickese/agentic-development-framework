# Codex Adapter Guidance

## Status
Integration is pending validation. Do not claim native LoopForge/Codex execution is available until tested in the target environment.

## Validation
Confirm supported execution mode and versions; subscription authentication and policy compatibility; workspace mapping and permissions; tools and approvals; event/session lifecycle; timeout and cancellation; artifact collection; context handoff; retry and recovery behavior.

Evaluate the built-in executor first. If it lacks required lifecycle control, compare Codex App Server for interactive/session integration with an SDK-based path for bounded automated jobs. Choose after a working proof of concept. Never commit auth state or tokens.