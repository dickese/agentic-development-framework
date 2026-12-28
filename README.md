# Agentic Development Framework

A reusable, human-governed framework for planning and orchestrating software development work across multiple projects and execution runtimes.

## Project status

Framework Core defines runtime-neutral policies, reusable workflows, and canonical skills. OpenCode is the first integration target; LoopForge is an optional future adapter.

## Design principles

1. **Human-owned planning:** the user owns requirement discovery, brainstorming, solution design, task decomposition, and approval.
2. **Orchestrate approved work only:** the orchestrator manages dependencies, context handoff, executor allocation, execution, and verification after approval.
3. **Reuse existing infrastructure:** use each runtime's native agents, sessions, permissions, workspaces, and execution facilities. Add only framework-specific integration logic.
4. **Runtime independence:** task definitions describe capabilities and outcomes, not a hard-coded executor.
5. **Adaptive task granularity:** split work only when deliverables, ownership, context, risk, or parallelism justify independent tasks. Keep small operations as steps.
6. **Dynamic allocation:** choose an available executor profile from required capabilities and operational constraints.
7. **Risk-based verification:** scale evidence and review to impact, probability, and uncertainty.
8. **Git-backed knowledge:** requirements, task specifications, decisions, project constraints, and reusable skills are versioned.
9. **Bounded context:** compile task-specific context packages; pass artifacts and concise handoffs rather than entire conversations.
10. **Evidence before acceptance:** a successful runtime execution is not equivalent to an accepted task.

## Repository map

- specifications/architecture: framework architecture, skill governance, selection, and policy.
- specifications/schemas: machine-readable task, context, execution, feature, and skill contracts.
- workflow-templates: reusable workflows, independent of task instances.
- skills/global: framework-owned canonical skills (discovery, planning, implementation, delivery, and quality).
- skills/adapters: runtime/platform-specific integration guidance.
- skills/registry.yaml: canonical skill inventory; detailed metadata lives once in each skill's YAML frontmatter.
- templates: canonical durable artifact templates, including Feature Manifest, feature design, repository implementation spec, requirements, ADRs, tasks, and context packages.

## Git and workspace lifecycle

Git delivery is task- and feature-aware: a verified/reviewed task receives a coherent commit, parallel task branches integrate serially into a feature branch, and a feature-level PR is the default merge boundary. Merge eligibility is risk-based. Mechanical delivery revalidates the accepted file hashes against the registered worktree before commit and requires the accepted base commit to remain an ancestor of HEAD. After commit, the ledger records the exact delivery commit; push and PR operations are bound to that SHA, and PR creation verifies the remote branch SHA. A PR dry-run still requires accepted status and a recorded commit, but skips remote/network checks.

Managed Git worktrees have an explicit lifecycle. The orchestrator owns registration, integration coordination, cleanup eligibility, and removal. Dirty, active, unmerged, persistent, or ambiguous worktrees are retained rather than force-removed.

See [Git Delivery Policy](specifications/architecture/git-delivery.md), [Worktree Lifecycle Policy](specifications/architecture/worktree-lifecycle.md), and the [commit](templates/commit-message.md) and [PR](templates/pull-request.md) templates.

## GitHub Issue integration

GitHub Issues are the work-tracking and discussion layer; framework artifacts remain the source of truth for approved requirements, design, decisions, task scope, and acceptance criteria. Issues link to Feature Manifests, task IDs, PRs, and commits without replacing the canonical artifact chain. The optional `feature.tracking.github` field in a Feature Manifest records issue references.

The dedicated `github-issue-workflow` skill handles intake, classification, artifact linking, lifecycle synchronization, context handoff, drift, and closure. It is loaded only when an issue is part of the work; it is not an always-on skill. Issue mutations require explicit authorization or an approved delegated workflow.

See [GitHub Issue Integration Policy](specifications/architecture/github-issue-integration.md).

## Skill system

The framework uses **canonical skills**, not wholesale upstream skill installations. External sources inform framework-owned procedures; they do not override framework rules.

- Always-on core skills: framework operating contract, skill selection, context engineering, and minimal implementation.
- Specialized skills load conditionally from task intent and lifecycle phase.
- Skill metadata declares triggers, exclusions, prerequisites, outputs, conflicts, context cost, and source provenance.
- The framework does not require slash commands such as upstream grilling commands. The agent should automatically load the canonical brainstorming/solution-design skill when the request matches.
- Upstream workflows remain subject to human approval, execution governance, framework task granularity, and artifact contracts.
- Durable requirement briefs, ADRs, tasks, context packages, and handoffs must use framework templates and schemas.

See:
- [Skill governance](specifications/architecture/skill-governance.md)
- [Skill selection](specifications/architecture/skill-selection.md)
- [Skill source map](specifications/architecture/skill-source-map.md)
- [Upstream source audit](specifications/architecture/upstream-skill-source-audit.md)
- [Skill selection acceptance cases](specifications/tests/skill-selection-cases.yaml)
- [Skill registry](skills/registry.yaml)

## Artifact traceability

Feature work uses a small, linked artifact chain rather than a separate document for every phase:

`Requirement (WHAT/WHY) → Feature Design + relevant ADRs (cross-repository HOW) → Implementation Specification per repository (repo-local HOW) → Task (bounded executable outcome)`.

A `feature.yaml` manifest is the index connecting these artifacts and task files; it does not duplicate their content. Optional GitHub Issue references live under `feature.tracking.github`; they provide external tracking links, not a new authority layer. Small changes may omit the feature-level documents when they add no value. See [Artifact Traceability](specifications/architecture/artifact-traceability.md) and the templates for [Feature Manifest](templates/feature.yaml), [Feature Design](templates/feature-design.md), and [Implementation Specification](templates/implementation-spec.md).

## Core concepts

- **Initiative (optional):** groups related outcomes.
- **Task:** an independently acceptable deliverable.
- **Phase:** a major stage in a task workflow.
- **Step:** a bounded operation within a phase.
- **Agent role:** a reusable responsibility profile.
- **Executor profile:** a runtime/model/tool configuration capable of fulfilling a role.
- **Execution attempt:** one concrete run of a step or task, with its own context manifest and evidence.
- **Context package:** a bounded, versioned set of task-relevant instructions, references, constraints, and artifacts.
- **Verification profile:** checks selected according to task risk.

## Initial integration target

Framework Core hands execution to runtime-specific adapters through the [Runtime Adapter Contract](specifications/architecture/runtime-adapter-contract.md). The [Runtime Capability Model](specifications/architecture/runtime-capability-model.md) describes profiles; [Execution Governance](specifications/architecture/execution-governance.md) defines mandatory controls.

See the [OpenCode adapter setup and limitations](adapters/opencode/README.md).

For local operation or adoption in another workspace, use the [OpenCode installation and synchronization guide](adapters/opencode/README.md#install-and-synchronize). Open OpenCode at the workspace containing the installed resources. The ordinary session controls a separate Orchestrator session; approval and acceptance remain operator actions. Artifact-first planning and stage-independent external references ([Issue #9](https://github.com/dickese/agentic-development-framework/issues/9)) are implemented by the adapter: the installer ships the planning runtime (`planning.mjs`, `github-reference.mjs`), the feature and implementation-spec schemas planning loads, and the external-reference schema, so they are available as soon as the adapter is installed. See [Artifact-first planning and external references](adapters/opencode/README.md#artifact-first-planning-and-external-references-issue-9).

## Governance boundary

The framework must not autonomously change approved scope, acceptance criteria, architecture decisions, or task decomposition. Any material change is proposed for human approval before execution continues.

## Roadmap

1. Establish specifications, schemas, templates, and canonical skills.
2. Validate a minimal OpenCode adapter against the installed runtime and the contract.
3. Add capability-based allocation and context compilation.
4. Add risk-based verification, evidence collection, and recovery.
5. Validate the skill system against a demo project only after the canonical library and selection rules are sufficiently stable.

## Contributing

Keep framework-level policy separate from project-specific constraints. Prefer small, versioned changes with explicit rationale. Do not commit credentials, provider tokens, private execution logs, or bulky generated artifacts.
