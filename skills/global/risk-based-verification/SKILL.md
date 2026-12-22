# Risk-Based Verification

## Purpose
Choose verification proportional to the change's potential impact and uncertainty.

## Procedure
1. Assess impact, probability, uncertainty, blast radius, reversibility, and security/data implications.
2. Assign low, medium, high, or critical risk with a short rationale.
3. Select required checks and conditional checks.
4. Prefer deterministic tests and reproducible commands.
5. Require independent review when implementation self-review is insufficient.
6. Record evidence and unresolved limitations.
7. Keep task in review until acceptance policy is satisfied.

## Guardrails
Do not equate a successful agent run with acceptance. Do not run visual checks when no UI changed unless explicitly required.
