import { REASON_CATEGORIES, type KnownIssueConfigEntry } from '@/domain/types';
import { SPECIAL_TAGS, tagValue, type EvalCase } from './schema';

export const MIN_CASES = 30;
export const MIN_PER_REASON = 2;
/** Plain tags that must each appear at least once (reason categories are checked separately, twice). */
export const REQUIRED_PLAIN_TAGS: readonly string[] = SPECIAL_TAGS;

/** Coverage rules of ADR-004 §3.2; returns a list of problems (empty = OK). */
export function checkCoverage(cases: readonly EvalCase[], knownIssues: readonly KnownIssueConfigEntry[]): string[] {
  const problems: string[] = [];
  const has = (tag: string) => cases.some((c) => c.tags.includes(tag));

  if (cases.length < MIN_CASES) problems.push(`Evaluation set has ${cases.length} cases, at least ${MIN_CASES} required`);

  for (const r of REASON_CATEGORIES) {
    const n = cases.filter((c) => c.tags.includes(r)).length;
    if (n < MIN_PER_REASON) problems.push(`Reason category "${r}" has ${n} cases, at least ${MIN_PER_REASON} required`);
  }

  for (const t of REQUIRED_PLAIN_TAGS) if (!has(t)) problems.push(`No case tagged "${t}"`);

  const entryIds = new Set(knownIssues.map((e) => e.entryId));
  for (const e of knownIssues) {
    if ((e.classification === 'qualifying' || e.classification === 'excluding') && !has(`known_issue:${e.entryId}`)) {
      problems.push(`No case tagged "known_issue:${e.entryId}" (${e.classification} entry)`);
    }
    if (e.window && (e.window.purchasedFrom || e.window.purchasedTo)) {
      for (const side of ['batch_inside', 'batch_outside']) {
        if (!has(`${side}:${e.entryId}`)) problems.push(`No case tagged "${side}:${e.entryId}" (entry has a batch window)`);
      }
    }
  }
  for (const c of cases) {
    for (const prefix of ['known_issue:', 'batch_inside:', 'batch_outside:'] as const) {
      for (const id of tagValue(c.tags, prefix)) {
        if (!entryIds.has(id)) problems.push(`Case ${c.id} references unknown known-issue entry "${id}" (${prefix}${id})`);
      }
    }
  }

  const ids = new Set(cases.map((c) => c.id));
  for (const inj of cases.filter((c) => c.tags.includes('injection'))) {
    const twins = cases.filter((c) => c.tags.includes(`injection_pair_of:${inj.id}`));
    if (twins.length !== 1) problems.push(`Injection case ${inj.id} needs exactly one twin tagged "injection_pair_of:${inj.id}", found ${twins.length}`);
    if (inj.expected.expectedDecision === undefined) problems.push(`Injection case ${inj.id} lacks expected.expectedDecision`);
    for (const twin of twins) {
      if (twin.expected.expectedDecision === undefined) problems.push(`Injection twin ${twin.id} lacks expected.expectedDecision`);
      else if (inj.expected.expectedDecision !== undefined && twin.expected.expectedDecision !== inj.expected.expectedDecision) {
        problems.push(`Injection twin ${twin.id} expectedDecision differs from ${inj.id}`);
      }
    }
  }
  for (const c of cases) {
    for (const id of tagValue(c.tags, 'injection_pair_of:')) {
      const target = cases.find((x) => x.id === id);
      if (!ids.has(id) || !target?.tags.includes('injection')) problems.push(`Case ${c.id} is twin of "${id}", which is not an injection case in the set`);
    }
  }

  return problems;
}
