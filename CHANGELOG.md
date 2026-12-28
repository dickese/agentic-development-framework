# Changelog

All notable framework changes are recorded here.

## Unreleased

- Issue #9 (Core artifact-first planning and stage-independent external references, branch `feature/issue-9-artifact-planning`, stacked on Issue #7): provider-neutral external reference observations with immutable snapshots and many-to-many typed (`source`/`context`/`evidence`) links (`planning.mjs`, `external-reference.schema.json`); planning from Requirement, Feature Specification, Design, Task, or external reference with persisted proposals, exact unpublished drafts, dependency-aware Task DAG, conflict/ambiguity findings that block approval, and revision-drift detection; operator-only plan approval (`per-task` default or configurable `plan` mode, high/critical risk always per-task) and explicit drift disposition for stale completed attempts; read-only GitHub Issue observation via `reference-github`. Core never writes canonical artifacts. See `specifications/architecture/artifact-first-planning.md`.

- Bootstrap this repository as an OpenCode workspace and document revision-based resource installation for other projects. Project profiles and capability bindings are configured separately from canonical resources. Execution history stays local.

- Issue #7 (operational implementation, branch `feature/issue-7-operational-orchestrator`): dynamic Orchestrator allocation (`allocation.mjs` — role/complexity/risk → profile+variant, agent-heavy for critical work, hard review/visual independence, recorded reasons), dedicated Orchestrator session lifecycle with persisted registry and context reconstruction from ledger state (`orchestrator.mjs`, `framework_session_start|inspect|recover`, `framework-orchestrator` agent), attempt deadlines with overdue→`unknown` reconciliation and retry keys, managed `framework_engineering` invocation bound to the current attempt, additive task allocation hints (`role`, `complexity`, `timeout_ms`), six 9Router executor profiles in the Photo App project config, ADR-001, and orchestrator/allocation tests (23 passing). Runtime success still never implies Core acceptance.

- Define the runtime adapter contract, capability model, and execution governance; target OpenCode first and keep LoopForge optional.
- Add an OpenCode 2.6.7 adapter with guarded dispatch, native child reviews, filesystem-backed attempt reconciliation, and operator-controlled evidence acceptance.

- Add skill governance and skill-selection specifications with explicit authority, conflict, dependency, artifact, and context rules.
- Add a versioned skill metadata schema, a single-source skill inventory, and provenance-aware context-package schema/template.
- Replace shallow brainstorming, requirement discovery, task planning, context engineering, code review, and risk-based verification guidance with canonical procedures.
- Add framework operating contract, solution design, domain modeling, technical research, codebase understanding, API design, incremental implementation, TDD, debugging, refactoring, frontend, UI/UX, accessibility, security, performance, visual verification, and minimal implementation skills.
- Record upstream source provenance and classify CodeGraph as a tool/provider and Fragma-UI as a component reference rather than treating all sources as skills. Add skill-selection acceptance scenarios.
- Preserve human-owned design and approval, framework artifact templates, and adaptive task granularity.
- Defer demo-project application until skill coverage and selection behavior are further audited.

## Initial foundation

- Initialize repository foundation, architecture specifications, schemas, workflow templates, reusable skills, and starter templates.
- Define human approval as a boundary between planning and execution.
- Select LoopForge as the preferred execution backbone; keep executor integration runtime-neutral.
