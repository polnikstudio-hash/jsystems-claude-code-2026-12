import type { JevJudgment, JevQuestionId, Thresholds } from '../types';
import { JEV_QUESTION_IDS } from '../types';

/** Allowed options per choice question, in criteria order (ADR-001 §3.7). */
export const CHOICE_OPTIONS: Record<'recommended_decision' | 'next_step', readonly string[]> = {
  recommended_decision: ['accept', 'reject', 'partial_refund'],
  next_step: ['auto', 'human', 'ask_info'],
};

export const BOOLEAN_QUESTIONS: readonly JevQuestionId[] = ['known_issue_match', 'user_caused_damage'];

export type RawAnswer =
  | { type: 'boolean'; probability: number }
  | { type: 'choice'; choice?: string; probabilities?: Record<string, number> };

export class JevAnswerError extends Error {}

const validP = (p: unknown): p is number => typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 1;

/**
 * Turns raw Decisions API answers into judgments. Throws JevAnswerError when an answer is
 * missing, has the wrong type, or uses an option outside the criteria (counts as a failed attempt).
 */
export function normaliseAnswers(
  answers: Partial<Record<string, RawAnswer>>,
  thresholds: Thresholds,
  providerConfidence: Partial<Record<string, number>>,
): JevJudgment[] {
  return JEV_QUESTION_IDS.map((id) => {
    const answer = answers[id];
    if (!answer) throw new JevAnswerError(`missing answer: ${id}`);
    const threshold = thresholds[id];
    const pc = providerConfidence[id];
    const providerConf = typeof pc === 'number' ? pc : null;
    if (BOOLEAN_QUESTIONS.includes(id)) {
      if (answer.type !== 'boolean' || !validP(answer.probability)) throw new JevAnswerError(`invalid boolean answer: ${id}`);
      const p = answer.probability;
      const value = p >= 0.5;
      const confidence = round(Math.max(p, 1 - p));
      return { id, value, probability: confidence, distribution: { true: p, false: round(1 - p) }, confidence, threshold, certain: confidence >= threshold, providerConfidence: providerConf };
    }
    const options = CHOICE_OPTIONS[id as 'recommended_decision' | 'next_step'];
    if (answer.type !== 'choice' || !answer.probabilities) throw new JevAnswerError(`invalid choice answer: ${id}`);
    const probs = answer.probabilities;
    for (const [k, v] of Object.entries(probs)) {
      if (!options.includes(k) || !validP(v)) throw new JevAnswerError(`option outside criteria for ${id}: ${k}`);
    }
    let best = options[0];
    for (const o of options) if ((probs[o] ?? 0) > (probs[best] ?? 0)) best = o;
    const confidence = probs[best] ?? 0;
    const distribution = Object.fromEntries(options.map((o) => [o, probs[o] ?? 0]));
    return { id, value: best, probability: confidence, distribution, confidence, threshold, certain: confidence >= threshold, providerConfidence: providerConf };
  });
}

/** Rounds away float noise such as 1 - 0.2 = 0.8000000000000002. */
function round(n: number): number {
  return Math.round(n * 1e9) / 1e9;
}
