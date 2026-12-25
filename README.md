# Agentic Development Framework

A reusable, human-governed framework for planning and coordinating software development work across projects and execution runtimes.

## Project status

**Foundation / specification stage.** This repository defines framework concepts, contracts, reusable workflows, and canonical skills. The current working architecture separates logical Core and Orchestrator responsibilities inside the Framework from the agent/session/model/tool execution environment supplied by an external Runtime. This ownership model remains under evaluation; the Orchestrator engine and deployment topology are undecided.

## Design principles

1. **Human-governed planning:** the user owns requirement discovery, brainstorming, solution design, material scope approval, and acceptance when required.
2. **Framework-owned workflow semantics:** Core owns approved artifacts, Task definitions/dependencies/lifecycle, context and skill policy, governance, verification criteria, and acceptance authority.
3. **Framework-owned execution coordination:** Orchestrator schedules approved work, allocates executors, manages Attempts, concurrency, dispatch, retry/recovery/reconciliation, and workspace/Git coordination under Core policy.
4. **Runtime independence:** runtime adapters implement a stable contract; runtimes own native sessions, agents/subagents, model/tool execution, and runtime permissions.
5. **Reuse-first, minimal implementation:** reuse runtime capabilities where useful, but do not delegate Framework workflow ownership to a runtime or duplicate capabilities without a demonstrated need.
6. **Adaptive task granularity:** split work only when deliverables, ownership, context, risk, or parallelism justify independent tasks. Keep small operations as steps.
7. **Dynamic allocation:** choose an available executor profile from required capabilities and operational constraints.
8. **Risk-based verification:** scale evidence and review to impact, probability, and uncertainty.
9. **Git-backed knowledge:** requirements, task specifications, decisions, project constraints, and reusable skills are versioned.
10. **Bounded context:** compile task-specific context packages; pass artifacts and concise handoffs rather than entire conversations.
11. **Evidence before acceptance:** successful runtime execution is not equivalent to an accepted Task.

## Architecture baseline

See [Architecture Baseline: Ownership and Engineering Capabilities](specifications/architecture/architecture-baseline.md) for the current working baseline covering Core/Orchestrator/Runtime ownership and the Capability-first direction. It is a specification baseline, not an implementation decision or final ADR; the Orchestrator engine and implementation technology remain undecided.

See [Ownership Boundaries and Issue #5 Migration](specifications/architecture/ownership-and-issue-5-migration.md) for the detailed responsibility mapping and migration assessment of the OpenCode runtime work.

See [Engineering Capability Architecture](specifications/architecture/engineering-capability-architecture.md) for the Hybrid capability contract, provider discovery/integration, environment lifecycle, workflow composition, and evidence model for the MVP vertical slice.

## Repository map

- specifications/architecture: framework architecture, ownership, skill governance, selection, and policy.
- specifications/schemas: machine-readable task, context, execution, feature, and skill contracts.
- workflow-templates: reusable workflow descriptions, independent of runtime-specific execution mechanisms.
- skills/global: framework-owned canonical skills (discovery, planning, implementation, delivery, and quality).
- skills/adapters: runtime/platform-specific integration guidance.
- skills/registry.yaml: canonical skill inventory; detailed metadata lives once in each skill's YAML frontmatter.
- templates: canonical durable artifact templates, including Feature Manifest, feature design, repository implementation spec, requirements, ADRs, tasks, and context packages.

## Git and workspace lifecycle

Git delivery is task- and feature-aware: a verified/reviewed task receives a coherent commit, parallel task branches integrate serially into a feature branch, and a feature-level PR is the default merge boundary. Merge eligibility is risk-based.

The Orchestrator coordinates managed Git worktrees, integration, cleanup eligibility, and removal under Framework policy. Dirty, active, unmerged, persistent, or ambiguous worktrees are retained rather than force-removed.

See [Git Delivery Policy](specifications/architecture/git-delivery.md), [Worktree Lifecycle Policy](specifications/architecture/worktree-lifecycle.md), and the [commit](templates/commit-message.md) and [PR](templates/pull-request.md) templates.

## GitHub Issue integration

GitHub Issues are the work-tracking and discussion layer; framework artifacts remain the source of truth for approved requirements, design, decisions, task scope, and acceptance criteria. Issues link to Feature Manifests, task IDs, PRs, and commits without replacing the canonical artifact chain. Optional GitHub tracking metadata in a Feature Manifest records issue references.

The dedicated `github-issue-workflow` skill handles intake, classification, artifact linking, lifecycle synchronization, context handoff, drift, and closure. It is loaded only when an issue is part of the work; it is not an always-on skill. Issue mutations require explicit authorization or an approved delegated workflow.

See [GitHub Issue Integration Policy](specifications/architecture/github-issue-integration.md).

## Skill system

The framework uses **canonical skills**, not wholesale upstream skill installations. External sources inform framework-owned procedures; they do not override framework rules.

- Always-on core skills: framework operating contract, skill selection, context engineering, and minimal implementation.
- Specialized skills load conditionally from task intent and lifecycle phase.
- Skill metadata declares triggers, exclusions, prerequisites, outputs, conflicts, context cost, and source provenance.
- Slash commands are optional; the agent should automatically load the canonical skill when the request matches.
- Runtime-specific subagent orchestration is not inherited when it conflicts with Core governance or Framework-owned scheduling and Attempt management.
- Durable requirement briefs, ADRs, Tasks, context packages, and handoffs use framework templates and schemas.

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

A `feature.yaml` manifest is the index connecting these artifacts and task files; it does not duplicate their content. Optional GitHub Issue references provide external tracking links, not a new authority layer. Small changes may omit feature-level documents when they add no value. See [Artifact Traceability](specifications/architecture/artifact-traceability.md) and the templates for [Feature Manifest](templates/feature.yaml), [Feature Design](templates/feature-design.md), and [Implementation Specification](templates/implementation-spec.md).

## Core concepts

- **Initiative (optional):** groups related outcomes.
- **Task:** a Core-owned, independently acceptable deliverable.
- **Execution Attempt:** an Orchestrator-owned concrete execution try associated with a Task.
- **Runtime session/run:** a Runtime-owned execution resource referenced by an Attempt.
- **Agent role:** a reusable responsibility profile.
- **Executor profile:** a runtime/model/tool configuration capable of fulfilling a role.
- **Context package:** a bounded, versioned set of task-relevant instructions, references, constraints, and artifacts.
- **Verification profile:** checks selected according to Task risk.

## Initial runtime integration

OpenCode is the first Runtime integration target through a Framework-owned adapter. LoopForge is an optional future adapter. The Framework owns Task semantics and execution coordination independently of either runtime.

## Governance boundary

The Framework must not autonomously change approved scope, acceptance criteria, architecture decisions, or Task decomposition. Material changes are proposed for human approval before execution continues. Runtime success does not imply Task acceptance.

## Roadmap

1. Establish specifications, schemas, templates, and canonical skills.
2. Align Core, Orchestrator, and Runtime ownership and contracts.
3. Define the smallest Orchestrator implementation that satisfies scheduling, Attempt lifecycle, and recovery requirements.
4. Integrate OpenCode through its Runtime Adapter and validate behavior against the installed version.
5. Add other adapters only when a concrete project needs them.
6. Validate the Framework against a demo project with UI and backend work, dependencies, review, and visual verification.

## Contributing

Keep framework-level policy separate from project-specific constraints. Prefer small, versioned changes with explicit rationale. Do not commit credentials, provider tokens, private execution logs, or bulky generated artifacts.
