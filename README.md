# Agentic Development Framework

A reusable, human-governed framework for planning and orchestrating software development work across multiple projects and execution runtimes.

## Project status

**Foundation / specification stage.** This repository currently defines the framework's concepts, contracts, reusable workflows, and skills. It does not implement a standalone agent runtime or replace LoopForge.

## Design principles

1. **Human-owned planning:** the user owns requirement discovery, brainstorming, solution design, task decomposition, and approval.
2. **Orchestrate approved work only:** the orchestrator manages dependencies, context handoff, executor allocation, execution, and verification after approval.
3. **Reuse existing infrastructure:** prefer LoopForge for workflow execution, agents, sessions, workspaces, logs, artifacts, and approvals. Build adapters or missing policy logic only.
4. **Runtime independence:** task definitions describe capabilities and outcomes, not a hard-coded executor such as OpenCode or Codex.
5. **Adaptive task granularity:** split work when deliverables, ownership, context, risk, or parallelism justify independent tasks. Keep small operations as steps.
6. **Dynamic allocation:** choose an available executor profile from required capabilities and operational constraints.
7. **Risk-based verification:** scale evidence and review to impact, probability, and uncertainty.
8. **Git-backed knowledge:** requirements, task specifications, decisions, project constraints, and reusable skills are versioned.
9. **Bounded context:** compile task-specific context packages; pass artifacts and concise handoffs rather than entire conversations.
10. **Evidence before acceptance:** a successful runtime execution is not equivalent to an accepted task.

## Repository map

```text
specifications/
  architecture/       Framework architecture and policy specifications
  schemas/            Machine-readable contracts
workflow-templates/   Reusable workflow definitions, independent of task instances
skills/
  global/             Cross-project planning, engineering, and verification skills
  adapters/           Runtime/platform-specific integration guidance
templates/            Starter artifacts for projects and tasks
```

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

LoopForge is the preferred execution backbone. OpenCode through the existing 9Router configuration is the first verified executor integration. Codex integration remains pending a version- and environment-specific validation; it must not be treated as production-ready until verified.

## Governance boundary

The framework must not autonomously change approved scope, acceptance criteria, architecture decisions, or task decomposition. Any material change is proposed for human approval before execution continues.

## Status and roadmap

See [CHANGELOG.md](CHANGELOG.md) and the architecture specifications. The initial milestones are:

1. Establish specifications, schemas, templates, and reusable skills.
2. Audit the installed LoopForge version and implement a minimal adapter.
3. Add capability-based allocation and context compilation.
4. Add risk-based verification, evidence collection, and recovery.

## Contributing

Keep framework-level policy separate from project-specific constraints. Prefer small, versioned changes with explicit rationale. Do not commit credentials, provider tokens, private execution logs, or bulky generated artifacts.
