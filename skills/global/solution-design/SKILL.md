---
id: solution-design
version: 1.1.0
category: planning
purpose: Turn approved requirements into a decision-ready feature design while preserving human ownership and traceable artifacts.
description: "Turn a clarified problem into approved, decision-ready solution options with tradeoff analysis before task planning or implementation."
triggers: [solution-direction-needed, architecture-choice, feature-design]
exclusions: [implementation-only-task-with-approved-design]
prerequisites: [skill:requirement-discovery]
outputs: [feature-design, solution-options, tradeoff-analysis, adr-when-approved, feature-manifest-update]
conflicts: []
context:
  priority: conditional
  estimated_tokens: 1700
sources:
  - repo: https://github.com/obra/superpowers
    concepts: [brainstorming, explore-alternatives-before-implementation]
  - repo: https://github.com/mattpocock/skills
    concepts: [grilling, research-backed-questioning, domain-modeling]
  - repo: https://github.com/addyosmani/agent-skills
    concepts: [spec-driven-development, constraint-driven-design]
---

# Solution Design

Use structured interrogation, alternatives, evidence, domain modeling, and trade-off analysis as appropriate. Do not require a slash command: select this skill automatically when its triggers match.

1. Understand the why: user outcome, actors, workflows, pain points, constraints, and success signals. Inspect supplied project context before asking.
2. Interrogate selectively. Ask one high-value question at a time. Challenge vague terms, hidden assumptions, conflicting goals, missing states, and edge cases. Avoid long questionnaires.
3. Research when useful. For claims about libraries, platform behavior, standards, or current ecosystem choices, inspect authoritative documentation. Distinguish verified facts from assumptions.
4. Model core entities, lifecycle states, invariants, ownership, and relationships only to the depth needed.
5. Generate materially different approaches, including a conservative reuse-first option when reasonable.
6. Compare user value, feasibility, complexity, security, operational cost, reversibility, dependencies, and delivery risk.
7. Recommend a direction with rationale and explain what would change the recommendation.
8. Confirm the human decision. Silence or a request for more analysis is not approval.

## Durable artifact flow

For a feature spanning multiple tasks or repositories, maintain one Feature Manifest using `templates/feature.yaml` as the index:
- Link approved requirement IDs and paths.
- Link the feature-level design document and its version.
- Link only material ADRs that record approved architectural trade-offs.
- Register implementation specifications by repository.
- Register generated task IDs and paths as the task graph is approved.

Create the feature design with `templates/feature-design.md`. It describes the solution across repositories: component responsibilities, interactions, key contracts, data flows, security/reliability constraints, and decisions. It is not a duplicate of repository-specific implementation details.

Use `templates/adr.md` only for material decisions with meaningful alternatives and consequences. Link ADRs from the feature design and manifest; do not create an ADR for every technology or coding choice.

A tiny change that is fully specified may use a requirement/task directly without forcing a feature design or manifest. Create the smallest durable artifact set that preserves traceability.

## Guardrails

No implementation or dispatch during brainstorming unless explicitly authorized. Do not invent requirements or over-model a simple domain. Agents may propose artifact changes but cannot silently rewrite approved requirements, designs, or ADRs.
