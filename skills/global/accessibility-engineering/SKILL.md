---
id: accessibility-engineering
version: 1.0.0
category: frontend
purpose: Design, implement, and verify accessible interaction patterns appropriate to the target platform.
triggers: [accessibility-requirement, ui-component-change, keyboard-or-screen-reader-flow, accessibility-review]
exclusions: [backend-only, infrastructure-only]
prerequisites: [skill:ui-ux-design]
outputs: [accessibility-requirements, findings, remediation-evidence]
conflicts: []
context:
  priority: conditional
  estimated_tokens: 1200
sources:
  - repo: https://github.com/addyosmani/agent-skills
    concepts: [accessibility-engineering, wcag-checklists]
  - repo: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill
    concepts: [accessibility-guidance]
---

# Accessibility Engineering

1. Identify target platform, input modalities, assistive technology expectations, and applicable project standards.
2. Verify semantic structure, accessible names, roles/states, keyboard operation, focus order/visibility, and error announcements.
3. Check contrast, text scaling, responsive/reflow behavior, touch target size, motion preferences, and non-color-only cues.
4. For forms, verify labels, instructions, validation feedback, error association, and recovery.
5. Use automated accessibility checks as a supplement, not a replacement for keyboard and assistive-technology review.
6. Map findings to concrete components and acceptance criteria; prioritize barriers by user impact.
7. Re-test affected flows after remediation and record what was and was not verified.

## Guardrails
Do not claim WCAG conformance from automated scans alone. Apply the relevant platform standard; do not assume web-specific ARIA patterns apply unchanged to native mobile.
