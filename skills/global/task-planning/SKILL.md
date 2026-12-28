---
id: task-planning
version: 1.1.0
category: planning
purpose: Convert a human-approved feature design into an adaptive, dependency-aware task graph with traceable source artifacts.
description: "Convert a human-approved solution into an adaptive, dependency-aware framework task graph with independently acceptable deliverables."
triggers: [approved-solution-needs-task-graph]
exclusions: [planning-not-requested]
prerequisites: [skill:solution-design]
outputs: [framework-task-specifications, dependency-graph, feature-manifest-update, dispatch-proposal]
conflicts: []
context:
  priority: conditional
  estimated_tokens: 1700
sources:
  - repo: https://github.com/mattpocock/skills
    concepts: [to-tickets, implementation-planning]
  - repo: https://github.com/obra/superpowers
    concepts: [writing-plans, dependency-aware-execution]
  - repo: https://github.com/addyosmani/agent-skills
    concepts: [planning, task-breakdown]
---

# Task Planning

## Preconditions

The requirement and solution direction are approved by the human, and the human has asked for planning. Do not infer permission to plan from a brainstorming conversation.

## Procedure

1. Read the Feature Manifest and resolve its approved requirements, feature design, and relevant ADRs. If the feature spans repositories, identify each repository that owns an implementation boundary.
2. Create or update one repository-scoped Implementation Specification per participating repository using `templates/implementation-spec.md`. Keep it focused on how that repository realizes the approved cross-repository design.
3. Define task boundaries from independently acceptable deliverables, ownership/capability, dependencies, context, risk, release, and parallelism. Do not mechanically create one task per implementation document or component.
4. Each task must identify its feature (when applicable), owning repository, relevant requirement IDs, design references, implementation-spec reference, ADR references, acceptance criteria, dependencies, and write ownership.
5. Detect dependency cycles and unsafe concurrent writes. Select workflow templates and capability requirements; keep executor assignment dynamic unless explicitly fixed by the human.
6. Estimate risk and verification requirements. Integration remains a phase unless it is independently acceptable.
7. Generate task files with `templates/task.yaml` and validate against `specifications/schemas/task.schema.json`. Preserve established project task IDs and paths.
8. Update the Feature Manifest with the implementation specs and task references. Check that every task can trace back to a requirement and a relevant implementation/design source.
9. Present the graph, task-boundary rationale, dependencies, risks, and dispatch proposal for human approval.

## Guardrails

Do not dispatch before explicit approval. Do not create a task per file, function, test, or upstream plan bullet. Do not duplicate full requirements/design text into task files; use stable references and concise task-specific acceptance criteria. Do not let an upstream planner override framework granularity or approval gates.
