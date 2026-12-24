# OpenCode Adapter Guidance

OpenCode is the first runtime adapter. Follow the [Runtime Adapter Contract](../../../specifications/architecture/runtime-adapter-contract.md), [Runtime Capability Model](../../../specifications/architecture/runtime-capability-model.md), and [Execution Governance](../../../specifications/architecture/execution-governance.md). Reuse native agents, sessions, permissions, and worktrees.

Treat OpenCode as an executor behind a runtime-neutral capability profile. Configure endpoint, model, authentication, and permissions outside Git. Validate workspace access, shell/tool behavior, timeouts, cancellation, and artifact capture. Record actual profile and runtime session per attempt.

The first verified path uses OpenCode through a local 9Router OpenAI-compatible endpoint. Endpoint and model identifiers remain environment configuration, not framework constants. Never commit credentials. Fallback only to a profile satisfying the same hard constraints.

## Canonical skill loading

The framework is the source of truth for skill selection and policy. At task start, load the four always-on framework skills and only the specialized skills selected in the context package. Prefer the skill-discovery mechanism supported by the installed OpenCode version; verify its actual directory and frontmatter conventions before configuring it. If native discovery cannot load a framework skill, inject its content through the task context package rather than assuming an undocumented path.

Do not auto-install the entire upstream skill catalog. Preserve skill ID/version/provenance in the attempt record. Treat slash commands as optional user intent, not mandatory workflow entry points.
