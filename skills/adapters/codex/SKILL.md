# Codex Adapter Guidance

## Status
Integration is pending validation. Do not claim native LoopForge/Codex execution is available until tested in the target environment.

## Validation
Confirm supported execution mode and versions; subscription authentication and policy compatibility; workspace mapping and permissions; tools and approvals; event/session lifecycle; timeout and cancellation; artifact collection; context handoff; retry and recovery behavior.

Evaluate the built-in executor first. If it lacks required lifecycle control, compare Codex App Server for interactive/session integration with an SDK-based path for bounded automated jobs. Choose after a working proof of concept. Never commit auth state or tokens.

## Canonical skill loading

The framework is the source of truth for skill selection and policy. Load the four always-on framework skills and only the specialized skills selected in the context package. Verify the installed Codex surface's supported skill discovery locations and precedence before configuring project/global skill loading. If native discovery is unavailable for the chosen execution mode, inject selected skill bodies through the bounded context package.

Do not install the full upstream skill catalog by default. Preserve skill ID/version/provenance per attempt. Treat user-invoked slash commands as optional intent, not mandatory framework workflows.
