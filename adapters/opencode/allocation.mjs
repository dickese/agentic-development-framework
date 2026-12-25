// Dynamic executor allocation (Orchestrator-owned; Core supplies task facts).
// Spec: specifications/architecture/agent-allocation.md, runtime-capability-model.md.
// Model IDs/provider config live in project framework.json profiles, never in Core task semantics.
import { requireGate } from './artifacts.mjs';

export const DEFAULT_ATTEMPT_TIMEOUT_MS = 30 * 60_000;
const SEVERITY = { low: 0, medium: 1, high: 2, critical: 3 };

const TYPE_ROLE = { visual: 'visual', investigation: 'investigation' };

// Preferred profile family per role. agent-heavy is mandatory for critical work.
function preferredFamily(role, complexity, risk) {
  const critical = SEVERITY[complexity] >= 2 || SEVERITY[risk] >= 2;
  switch (role) {
    case 'architecture':
    case 'coordination': return 'agent-heavy';
    case 'review': return 'agent-review';
    case 'visual': return 'agent-vision';
    case 'docs': return 'agent-docs';
    case 'investigation': return critical ? 'agent-heavy' : 'agent-fast';
    case 'implementation':
    default: return critical ? 'agent-heavy' : 'agent-build';
  }
}

const defaultVariant = (role, complexity) =>
  role === 'architecture' || SEVERITY[complexity] >= 2 ? 'high' : 'medium';

// Roles whose independence is a hard constraint: never silently fall back.
const HARD_ROLES = new Set(['review', 'visual']);

export function taskFacts(task) {
  const allocation = task.execution?.allocation ?? {};
  const role = allocation.role ?? TYPE_ROLE[task.type] ?? 'implementation';
  const complexity = allocation.complexity ?? task.verification?.risk_level ?? 'medium';
  requireGate(['architecture', 'implementation', 'review', 'investigation', 'visual', 'docs', 'coordination'].includes(role),
    'INVALID_TASK', `Unknown allocation role: ${role}`);
  return { role, complexity, risk_level: task.verification?.risk_level ?? 'medium',
    required_capabilities: allocation.required_capabilities ?? [] };
}

/**
 * Select one executor profile. Hard filters first (capabilities, hard-role
 * independence), then role preference, then declared order. Returns the
 * profile plus an auditable allocation record. Variant resolution records
 * requested vs resolved: a variant the model does not declare is dropped
 * (resolved_variant=null), never invented.
 */
export function selectProfile(task, profiles) {
  const facts = taskFacts(task);
  const eligible = (profiles ?? []).filter((p) =>
    facts.required_capabilities.every((c) => (p.capabilities ?? []).includes(c)));
  requireGate(eligible.length > 0, 'CAPABILITY_UNAVAILABLE', facts.required_capabilities.join(', '));

  const family = preferredFamily(facts.role, facts.complexity, facts.risk_level);
  const matchesFamily = (p) => (p.family ?? p.id) === family;
  let candidates = eligible.filter(matchesFamily);
  let fallback = false;
  if (!candidates.length) {
    requireGate(family !== 'agent-heavy' && !HARD_ROLES.has(facts.role), 'CAPABILITY_UNAVAILABLE',
      `No eligible ${family} profile for ${facts.role}`);
    candidates = eligible.filter((p) => p.roles?.includes(facts.role) ||
      (!p.roles && facts.role === 'implementation'));
    requireGate(candidates.length, 'CAPABILITY_UNAVAILABLE', `No eligible profile for ${facts.role}`);
    fallback = true;
  }
  const profile = candidates[0];

  const requestedVariant = profile.variant ?? defaultVariant(facts.role, facts.complexity);
  const declared = profile.variants ?? profile.model?.variants;
  const resolvedVariant = Array.isArray(declared)
    ? (declared.includes(requestedVariant) ? requestedVariant : null)
    : null;

  const reasons = [
    `role=${facts.role}`, `complexity=${facts.complexity}`, `risk=${facts.risk_level}`,
    `preferred=${family}`,
    fallback ? `fallback: no ${family} profile eligible; hard constraints still satisfied` : `selected=${profile.id}`,
  ];
  return {
    profile,
    allocation: {
      role: facts.role, complexity: facts.complexity, risk_level: facts.risk_level,
      required_capabilities: facts.required_capabilities,
      preferred_family: family, fallback,
      profile_id: profile.id, agent: profile.agent ?? null,
      model: profile.model ?? null,
      requested_variant: requestedVariant, resolved_variant: resolvedVariant,
      variant_resolution: resolvedVariant === requestedVariant ? 'resolved'
        : declared ? 'unavailable-not-declared' : 'not-declared-by-model-config',
      reason: reasons.join('; '),
    },
  };
}

export function attemptTimeoutMs(task, profile) {
  const value = task?.execution?.timeout_ms ?? profile?.timeout_ms ?? DEFAULT_ATTEMPT_TIMEOUT_MS;
  requireGate(Number.isInteger(value) && value > 0, 'INVALID_TASK', 'timeout_ms must be a positive integer');
  return value;
}

export function attemptDeadline(task, profile, now = new Date()) {
  return new Date(now.getTime() + attemptTimeoutMs(task, profile)).toISOString();
}
