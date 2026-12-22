---
id: minimal-implementation
version: 1.0.0
category: core
purpose: Minimize unnecessary code and dependencies without weakening correctness, safety, or approved scope.
triggers: [implementation, refactoring, solution-selection]
exclusions: []
prerequisites: [skill:framework-operating-contract]
outputs: [minimal-scope-implementation]
conflicts: []
context:
  priority: always
  estimated_tokens: 800
sources:
  - repo: https://github.com/DietrichGebert/ponytail
    concepts: [need-first, reuse-before-build, dependency-restraint, YAGNI]
  - repo: https://github.com/addyosmani/agent-skills
    concepts: [code-simplification]
---

# Minimal Implementation

Apply a minimality ladder:
1. Confirm the requested behavior is needed and in approved scope.
2. Reuse an existing project capability or established pattern.
3. Prefer standard-library or platform-native functionality when suitable.
4. Reuse an existing dependency before introducing a new one.
5. If new code is necessary, implement the smallest complete solution.

Minimal does not mean incomplete. Preserve trust-boundary validation, authorization, privacy, data integrity, error handling, accessibility, required observability, and acceptance criteria. Do not delete tests or constraints to make a change smaller.

Avoid speculative abstractions, generic frameworks, optional configuration, duplicate helpers, and unrelated cleanup. If a simpler approach materially changes extensibility or operational risk, state the trade-off.
