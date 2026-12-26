---
id: implementation-planning
version: 1.0.0
category: planning
purpose: Translate an approved feature design into repository-scoped implementation specifications without duplicating the feature design or fragmenting work into microtasks.
description: "Translate an approved feature design into repository-scoped implementation specifications without duplicating the feature design or fragmenting work into microtasks."
triggers: [approved-feature-needs-repository-implementation-plan, multi-repository-feature]
exclusions: [small-self-contained-change, implementation-already-fully-specified]
prerequisites: [skill:solution-design, condition:approved-feature-design]
outputs: [repository-implementation-specifications, feature-manifest-update]
conflicts: []
context:
  priority: conditional
  estimated_tokens: 1600
sources:
  - repo: https://github.com/addyosmani/agent-skills
    concepts: [spec-driven-development, implementation-planning]
  - repo: https://github.com/mattpocock/skills
    concepts: [to-tickets, repository-aware-planning]
---

# Implementation Planning

## Purpose

Specify how each participating repository realizes its part of an approved feature design. This is a translation layer, not a second architecture document and not a task list.

## Procedure

1. Read the Feature Manifest and approved Feature Design. Resolve only the relevant requirements and accepted ADRs.
2. Identify participating repositories and their ownership boundaries from the design. Do not assume repository names or responsibilities.
3. Create one Implementation Specification per participating repository using `templates/implementation-spec.md` and validate against `specifications/schemas/implementation-spec.schema.json`.
4. Record repository-local components, interfaces, data/state, behavior, security/reliability constraints, and validation. Link shared contracts; do not fork or copy their canonical definitions.
5. Check that each repository spec is consistent with the feature design. If a local implementation detail requires changing a cross-repository contract or approved architecture, propose a design/ADR change instead of silently diverging.
6. Update the Feature Manifest with stable repository identity and implementation-spec path/status.
7. Hand off to task planning. Do not turn every component or file into a task.

## Guardrails

A repository spec is scoped to one repository and one feature. It is not a generic repository architecture document. Keep task acceptance criteria in task specs; keep feature-level acceptance in the feature design/requirements. Do not dispatch implementation from an unapproved spec.
