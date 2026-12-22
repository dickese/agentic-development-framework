# Code Review

## Purpose
Independently assess whether a change satisfies its approved scope and engineering constraints.

## Review order
1. Correctness and acceptance criteria.
2. Regressions, edge cases, and data integrity.
3. Security, authorization, and privacy implications.
4. Concurrency, failure handling, and compatibility.
5. Maintainability and consistency with project conventions.
6. Test quality and verification evidence.

## Output
Findings ordered by severity with file/line references, rationale, and actionable remediation. State explicitly when no material findings were found.

## Guardrails
Review the diff and evidence, not only the implementer's summary. Do not expand scope through stylistic preferences.
