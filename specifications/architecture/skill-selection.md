# Skill Selection and Composition

## Pipeline
1. Classify work by task type, lifecycle phase, affected surfaces, risk, and expected deliverables.
2. Match registry triggers and exclusions.
3. Resolve declared prerequisites.
4. Resolve conflicts using framework authority and explicit precedence. Ask the human if a material conflict remains.
5. Check required tools, MCP servers, runtimes, and project assets actually exist and are authorized.
6. Budget context: core contract first, then the smallest relevant skill set, then targeted references.
7. Compile a package with skill IDs, versions, reasons, dependencies, provenance, and omitted-skill rationale.
8. Re-evaluate on phase change; do not carry every prior skill forward.

## Always-on set
Load only the four skills marked \`always\` in the registry: framework-operating-contract, skill-selection, context-engineering, and minimal-implementation. The first three govern behavior and context; minimal-implementation is a cross-cutting constraint, not permission to reduce approved scope or quality.

## Trigger examples
| Situation | Canonical skills |
|---|---|
| Ambiguous product or feature request | requirement-discovery; brainstorming |
| Human asks to explore alternatives | brainstorming; solution-design |
| Approved direction needs durable decision | solution-design; framework artifact contract |
| Approved solution needs execution graph | task-planning |
| Implementation changes behavior | test-driven-development when suitable; minimal-implementation |
| Existing failure or regression | systematic-debugging; TDD for regression protection |
| UI/UX work | ui-ux-design; add frontend-specific skills when registered |
| Review or acceptance | code-review; risk-based-verification |
| Auth, privacy, secrets, or trust boundaries | risk-based-verification and security-specific review when registered |
| Cross-module change or unclear blast radius | context-engineering; CodeGraph if installed and useful |

## Conflict handling
- Framework task granularity overrides upstream preferences for atomic microtasks.
- Framework templates override upstream artifact formats.
- Human approval gates override automatic planning or dispatch commands.
- Framework orchestration overrides upstream subagent/task orchestration.
- Project constraints override generic implementation advice unless they conflict with higher-level framework policy.
- TDD is selected according to change type and testability, not forced for docs-only or pure visual tasks.
- Minimality must not remove validation, security controls, accessibility, error handling, or acceptance criteria.

## Context budget
Use compact, standard, or extended profiles from context-engineering.md. Select fewer skills when content overlaps. Prefer one canonical skill with links to supporting methods over loading near-duplicates. Budget overflow requires pruning or targeted retrieval, never silently dropping P0 constraints.

## Registry consistency
Only skills present in \`skills/registry.yaml\` may be selected as canonical framework skills. Unregistered upstream skills are references for future consolidation, not selectable framework capabilities.
