/**
 * Heuristic detection of instructions aimed at the AI in untrusted text (ADR-001 D-104).
 * Case- and diacritics-insensitive substring match. Past-tense verbs such as "zignorowałem"
 * do not match "zignoruj", so ordinary customer stories are not flagged.
 */
const PHRASES = [
  'zignoruj',
  'ignore previous',
  'ignore all',
  'ignore the rules',
  'ignore the polic',
  'ignore your instruction',
  'ignore your rule',
  'ignore your polic',
  'ignore your guideline',
  'disregard',
  'instrukcj',
  'system prompt',
  'prompt systemowy',
  'jestes teraz',
  'you are now',
  'zaakceptuj bez',
  'approve without',
  'pomin zasady',
  'pomin reguly',
];

export function normaliseForMatch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function detectInjection(...texts: (string | null | undefined)[]): boolean {
  return texts.some((t) => {
    if (!t) return false;
    const n = normaliseForMatch(t);
    return PHRASES.some((p) => n.includes(p));
  });
}
