---
id: api-interface-design
version: 1.0.0
category: planning
purpose: Define stable, explicit interfaces and API contracts that minimize coupling between modules and consumers.
triggers: [new-api, api-change, module-boundary-change, service-integration]
exclusions: [internal-local-change-with-no-interface-impact]
prerequisites: [condition:approved-solution]
outputs: [interface-contract, compatibility-analysis]
conflicts: []
context:
  priority: conditional
  estimated_tokens: 1400
sources:
  - repo: https://github.com/addyosmani/agent-skills
    concepts: [api-and-interface-design, stable-contracts]
  - repo: https://github.com/mattpocock/skills
    concepts: [codebase-design, deep-modules, clean-seams]
---

# API and Interface Design

1. Identify consumers, provider, ownership, trust boundaries, and lifecycle of the interface.
2. Define operations, inputs, outputs, errors, invariants, idempotency, and authorization semantics.
3. Prefer a small, cohesive interface with implementation details hidden behind it.
4. Check naming, data types, nullability, pagination, filtering, versioning, and compatibility with existing conventions.
5. Consider timeouts, retries, duplicate requests, concurrency, partial failure, and observability where relevant.
6. Evaluate backward/forward compatibility and migration impact for existing consumers.
7. Define contract tests or examples that make the interface behavior unambiguous.
8. Present material trade-offs and obtain human approval for architecture-level changes.

## Artifact rules
Persist an API contract only in the project's established contract location or approved task output. ADRs require a material decision and human approval; use templates/adr.md.
