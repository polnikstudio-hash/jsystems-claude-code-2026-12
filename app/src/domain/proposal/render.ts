import { S } from '@/ui/strings.pl';
import type { GuardedProposal } from './guard';

/**
 * First chat message (and revision messages) rendered by code from guarded fields
 * (ADR-001 §3.10, PRD AC-30). The AI note is always appended here.
 */
export function renderFirstMessage(p: GuardedProposal, opts: { revision?: boolean } = {}): string {
  const out: string[] = [];
  const reasons = p.routing.reasons.map((r) => r.labelPl).join('; ');
  if (opts.revision) out.push(`**${S.firstMessage.updated}**`, '');
  out.push(S.firstMessage.greeting, '');
  out.push(`## ${S.firstMessage.decision}`, '', `**${S.decision[p.decision] ?? p.decision}**`);
  if (p.headlinePl.trim()) out.push('', p.headlinePl.trim());
  if (p.routing.route === 'human' && p.decision === 'reject') {
    out.push('', S.firstMessage.requiresEmployee(reasons));
  } else if (p.routing.route !== 'auto' && reasons) {
    out.push('', S.firstMessage.why(reasons));
  }

  out.push('', `## ${S.firstMessage.justification}`, '', p.justificationPl.trim());
  out.push('', S.firstMessage.basis(p.citedRuleIds.join(', ')));
  if (p.knownIssue) {
    out.push('', S.firstMessage.knownIssueFrom(p.knownIssue.cardTitle), '', `> ${p.knownIssue.quote}`);
  }

  const conflicts = [...p.routing.conflicts.map((c) => c.labelPl), ...p.conflictsPl];
  if (conflicts.length) {
    out.push('', `## ${S.firstMessage.conflicts}`, '', ...conflicts.map((c) => `- ${c}`));
  }

  const steps = p.decision === 'needs_info' || p.routing.route === 'more_info' ? [...p.missingInfo, ...p.nextStepsPl] : [...p.nextStepsPl, ...p.missingInfo];
  // One entry per step: routing and agent may phrase the same step with other case or a final period.
  const stepKey = (s: string) => s.toLocaleLowerCase('pl').replace(/[\s.;:!]+$/u, '').replace(/\s+/gu, ' ');
  const seen = new Set<string>();
  const uniqueSteps = steps
    .map((s) => s.trim())
    .filter((s) => s && !seen.has(stepKey(s)) && seen.add(stepKey(s)));
  if (!uniqueSteps.length) uniqueSteps.push(S.firstMessage.defaultNextStep);
  out.push('', `## ${S.firstMessage.nextSteps}`, '', ...uniqueSteps.map((s) => `- ${s}`));

  out.push('', '---', '', S.aiNote);
  return out.join('\n');
}
