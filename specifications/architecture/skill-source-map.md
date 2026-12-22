# Skill Source Map

This map records how external sources inform framework-owned skills. It is not an instruction to install or load every source repository.

| Source | Classification | Canonical destinations | Adopt | Do not inherit |
|---|---|---|---|---|
| obra/superpowers | Methodology library | brainstorming, solution-design, TDD, systematic-debugging, code-review, verification | deliberate discovery, red-green-refactor, root-cause debugging, evidence before completion | mandatory command sequence, automatic subagent orchestration, microtask granularity |
| mattpocock/skills | Methodology library | brainstorming, solution-design, requirement-discovery, task-planning, domain modeling | progressive grilling, docs-backed questions, domain modeling, implementation/research techniques | requirement to invoke slash commands; upstream artifact shape |
| addyosmani/agent-skills | Engineering skill collection | discovery, planning, implementation, frontend, quality, documentation | spec-driven thinking, constraints, frontend engineering, accessibility, review, security/performance concepts | command lifecycle or task decomposition conflicting with framework |
| affaan-m/everything-claude-code | Agent harness and skill collection | context-engineering, quality, security, implementation, adapters after deeper audit | reusable engineering practices, context/memory hygiene, verification concepts | hooks, rules, memory, MCP, orchestration copied wholesale or enabled without project need |
| colbymchenry/codegraph | Tool/provider | codebase-understanding and context-engineering integration | local code graph, symbol/call relationships, impact/blast-radius retrieval when installed | treating graph output as authoritative or loading full graph into prompt |
| nextlevelbuilder/ui-ux-pro-max-skill | UI design reference skill/tooling | ui-ux-design, design-system, visual-verification | searchable UI patterns, styles, typography, palettes, accessibility guidance | loading for non-UI tasks; treating generated style as product design authority |
| DietrichGebert/ponytail | Minimality method | minimal-implementation | need-first, reuse-first, dependency restraint, YAGNI | removing required security, validation, accessibility, tests, or approved scope |
| minh-kendo25/Fragma-UI | UI component catalogue | ui-ux-design, visual-implementation | inspectable React/TypeScript examples and interaction patterns | treating demo code/data as production-ready or as a design system |

## Source review status
Initial repository-level review completed for source identity and broad capability. Individual skills and versions still require a deeper per-skill audit before claiming complete coverage. Source content is summarized and adapted rather than copied wholesale. Check upstream licenses before redistributing substantial content.
