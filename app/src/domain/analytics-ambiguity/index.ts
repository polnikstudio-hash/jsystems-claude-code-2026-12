/**
 * Ambiguous period words of the analytics chat (ADR-005 3.1, PRD AC-58). The Polish words are matching
 * data, not UI text. Pure: no I/O.
 */
export const AMBIGUOUS_PERIOD_PHRASES = ['w ostatnim czasie', 'ostatnimi czasy', 'ostatnio', 'niedawno'] as const;

/** UI message part that marks an assistant message as a clarifying question. */
export const CLARIFICATION_PART_TYPE = 'data-clarification';

const matchers = AMBIGUOUS_PERIOD_PHRASES.map((phrase) => ({
  phrase,
  re: new RegExp(`(?<![\\p{L}])${phrase.replace(/ /g, '\\s+')}(?![\\p{L}])`, 'iu'),
}));

/** The first ambiguous period phrase found in `text` (as listed), or null. */
export function findAmbiguousPeriod(text: string): string | null {
  return matchers.find((m) => m.re.test(text))?.phrase ?? null;
}

/** True when an assistant message carries the structural clarification marker. */
export function hasClarification(parts: readonly { type: string }[] | undefined): boolean {
  return parts?.some((p) => p.type === CLARIFICATION_PART_TYPE) ?? false;
}

/**
 * Whether `run_sql` must be refused so that the model asks one clarifying question: the user message
 * holds an ambiguous period word and the previous assistant message was not itself a clarification.
 */
export function needsClarification(userMessage: string, previousAssistantWasClarification: boolean): boolean {
  return !previousAssistantWasClarification && findAmbiguousPeriod(userMessage) !== null;
}
