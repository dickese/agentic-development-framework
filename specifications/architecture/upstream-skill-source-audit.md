# Upstream Skill and Tool Source Audit

- Review date: 2026-12-22
- Purpose: identify reusable methods and tools for the framework's canonical skill library.
- Policy: adapt capabilities into framework-owned skills; do not wholesale-install upstream workflows or copy large source bodies.

## Source decisions

### obra/superpowers
- Type: development methodology and workflow skill collection.
- Useful capabilities: brainstorming, approved-plan execution, TDD, systematic debugging, review, verification-before-completion, Git worktree and branch hygiene.
- Canonical destinations: brainstorming, solution-design, task-planning, incremental-implementation, test-driven-development, systematic-debugging, code-review, risk-based-verification, collaboration adapters.
- Adopt: clear procedures, short feedback loops, evidence-based completion, root-cause debugging, inspect existing context before asking, and skip heavyweight design/planning artifacts for a tiny self-contained change.
- Exclude: upstream orchestration and subagent delegation as the framework already assigns orchestration to LoopForge; one-microtask-per-step decomposition; mandatory upstream command sequence; universal mandatory brainstorming/design docs for trivial changes.
- Procedure-level review completed for brainstorming, TDD, systematic-debugging, and verification-before-completion. TDD remains conditional by change/testability; verification requires fresh evidence but uses project-pinned checks.
- Review: source skills may be revised independently; re-audit before importing further methods.

### mattpocock/skills
- Type: mixed user-invoked workflow entry points and model-invoked reusable disciplines.
- Useful capabilities: grilling, grilling with documentation, domain modeling, codebase design, TDD, diagnosing bugs, research, code review, writing for agents.
- Canonical destinations: brainstorming, requirement-discovery, domain-modeling, solution-design, technical-research, codebase-understanding, test-driven-development, systematic-debugging, code-review, context-engineering.
- Adopt: progressive questioning; documentation-backed interrogation; shared domain vocabulary; deep modules and clear seams (small interface, meaningful behavior behind it, leverage, locality, deletion test).
- Exclude: requiring slash commands for a capability the framework can auto-select; writing glossary/ADR artifacts in upstream-specific locations or formats; upstream subagent review orchestration.
- Important distinction: user-invoked commands are optional entry points; model-invoked skills contain reusable behavior. The framework adopts the latter behavior into automatic selection. A user typing an upstream command is treated as intent, not as a bypass of framework governance.
- Procedure-level review completed for grilling, domain-modeling, and codebase-design. The framework deliberately uses progressive one-question-at-a-time discovery instead of mechanically asking every decision-tree frontier in one round, and does not auto-write GLOSSARY.md/ADRs.

### addyosmani/agent-skills
- Type: lifecycle-oriented engineering skill collection plus reference checklists.
- Useful capabilities: idea refinement, spec-driven work, planning, incremental implementation, source-driven development, context engineering, frontend engineering, API/interface design, testing, debugging, review, security, performance, accessibility, browser verification, documentation, observability, shipping.
- Canonical destinations: discovery, planning, implementation, frontend, quality, documentation, and release skills as justified by framework needs.
- Adopt: actionable procedures, explicit verification gates, primary-source research, quality checklists, incremental vertical slices, stable interface contracts, threat modeling, five-axis quality review, and frontend/accessibility separation.
- Exclude: upstream artifact formats, command lifecycle, and task granularity where they conflict with framework templates and adaptive task model. Do not adopt fixed task size, mandatory commit-per-slice, or hard-coded coverage thresholds as universal rules.
- Procedure-level review completed for using-agent-skills, planning-and-task-breakdown, incremental-implementation, context-engineering, frontend-ui-engineering, api-and-interface-design, security-and-hardening, code-review-and-quality, source-driven-development, and accessibility-engineering. The framework separates frontend construction from explicit accessibility audit/remediation and retrieves checklists only for matching risk/surface.
- Review: do not copy every checklist into every task context.

### affaan-m/ECC (formerly affaan-m/everything-claude-code)
- Canonical source: https://github.com/affaan-m/ECC. The older repository name supplied for this audit is a legacy path; use the current canonical ECC repository when syncing or pinning versions.
- Type: broad agent-harness optimization bundle, not merely a skill pack.
- The current project describes a large catalog of skills and agents, plus instincts/memory and learning workflows, security scanning, hooks, rules, MCP configuration, and harness-specific adapters. Its skill catalog is much larger than this framework's initial needs.
- Canonical destinations: context-engineering, technical-research, security-review, risk-based-verification, and future project-specific skill candidates.
- Adopt selectively: search-first reuse research; iterative retrieval; context-budget awareness; project-scoped, evidence-backed learning concepts; security practices; verification loops; and portability lessons. Add these behaviors to technical-research, context-engineering, security-review, and risk-based-verification rather than importing a parallel harness.
- Exclude by default: automatic hook installation, global rules, memory persistence, MCP server enablement, agent definitions, and orchestration workflows. Learning/instinct capture must be project-scoped, evidence-backed, confidence-aware, reviewed, and explicitly approved before promotion into canonical skills. Each runtime component requires a separate need, compatibility review, security review, and explicit project-level decision.
- Critical boundary: ECC's harness-specific automation must not override framework human approval, LoopForge execution ownership, or the canonical artifact contract. ECC's 15-minute micro-unit heuristic is not adopted; task boundaries remain governed by task-model.md.
- Individual ECC skills inspected in this pass: search-first, security-review, verification-loop, codebase-onboarding, context-budget, iterative-retrieval, continuous-learning-v2, and agentic-engineering. Reusable concepts are mapped above; harness commands, artifact writers, automatic hooks, model-role assignments, and fixed microtask rules are not copied. Remaining ECC skills and platform adapters are not exhaustively audited. Pin a release/commit before any future import; the upstream catalog and harness support are evolving quickly.

### colbymchenry/codegraph
- Type: local-first code-intelligence tool/provider, not a skill.
- Capability: tree-sitter parsing and a local symbol/relationship graph, exposed through CLI/library/MCP. Its MCP interface centers on codegraph_explore, which returns relevant source, call paths, and impact context.
- Canonical destination: codebase-understanding and context-engineering tool-use guidance.
- Adopt: narrow symbol/call-path/blast-radius retrieval to reduce broad grep/read exploration.
- Guardrails: use only when installed, indexed for the active workspace, and authorized; verify retrieved source against the working tree; do not load the entire graph or treat graph output as authoritative.

### nextlevelbuilder/ui-ux-pro-max-skill
- Type: UI/UX design intelligence skill/reference.
- Capability: searchable patterns and guidance for styles, layout, typography, color, responsive behavior, and accessibility.
- Canonical destination: ui-ux-design, with frontend-engineering/accessibility-engineering as complementary skills.
- Adopt: on-demand reference retrieval for UI tasks only.
- Exclude: always-on loading for backend tasks; overriding the project's approved design system or product requirements.

### DietrichGebert/ponytail
- Type: minimality method.
- Capability: need-first, reuse-first, platform/standard-library preference, dependency restraint.
- Canonical destination: minimal-implementation.
- Adopt: minimal complete solution, reuse existing capability before adding code/dependencies.
- Guardrails: minimality cannot weaken security, privacy, validation, accessibility, error handling, tests, or approved scope.

### minh-kendo25/Fragma-UI
- Type: React/TypeScript interactive component catalogue, not a skill or design system.
- Capability: inspectable component examples and interaction patterns.
- Canonical destination: ui-ux-design as an optional reference; frontend implementation may adapt a specific example after review.
- Adopt: examples as inspiration and implementation references.
- Guardrails: inspect code, dependencies, accessibility, data/service assumptions, license, and integration cost. Do not assume demo data/services are production-ready.

## Cross-source overlap resolution

| Capability | Canonical owner | Supporting sources |
|---|---|---|
| Progressive questioning / grilling | brainstorming | Matt Pocock, Superpowers, Addy |
| Requirements and acceptance | requirement-discovery | Matt Pocock, Addy |
| Domain language and invariants | domain-modeling | Matt Pocock |
| Solution options and trade-offs | solution-design | Superpowers, Matt Pocock, Addy |
| Task graph and granularity | task-planning | Superpowers, Matt Pocock, Addy |
| Codebase map and impact | codebase-understanding | CodeGraph, Matt Pocock |
| Context selection and handoff | context-engineering | Addy, ECC, CodeGraph |
| Framework artifact creation | framework-artifact-authoring | Addy, Matt Pocock |
| Minimality and reuse | minimal-implementation | Ponytail, Addy |
| Test-first behavior change | test-driven-development | Superpowers, Matt Pocock, Addy, ECC |
| Root-cause diagnosis | systematic-debugging | Superpowers, Matt Pocock, Addy |
| UI direction | ui-ux-design | UI UX Pro Max, Addy, Fragma-UI |
| Frontend implementation | frontend-engineering | Addy, UI UX Pro Max |
| Security and performance | security-review / performance-review | Addy, ECC |
| Evidence and acceptance | risk-based-verification | Superpowers, Addy, ECC |

## Remaining audit work
1. Inspect individual ECC skills by category and compare against existing canonical owners.
2. Inspect selected Addy/Matt/Superpowers skill bodies for missing procedural details, not merely README summaries.
3. Review each upstream license before redistributing substantial source text. Current framework approach is to write original concise procedures and preserve attribution.
4. Run selection scenarios against actual agent harnesses (OpenCode/LoopForge first); static YAML cases alone do not prove automatic skill loading works.
