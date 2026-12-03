import { describe, expect, it } from 'vitest';
import { normaliseAnswers, JevAnswerError } from '@/domain/routing/jev';
import { thresholds } from './fixtures';

const ok = {
  known_issue_match: { type: 'boolean', probability: 0.2 },
  user_caused_damage: { type: 'boolean', probability: 0.97 },
  recommended_decision: { type: 'choice', probabilities: { accept: 0.1, reject: 0.85, partial_refund: 0.05 } },
  next_step: { type: 'choice', probabilities: { auto: 0.5, human: 0.5, ask_info: 0 } },
} as const;

describe('Jev normalisation (ADR-001 §3.7)', () => {
  it('boolean p = 0.2 with threshold 0.8 → value no, confidence 0.8, certain', () => {
    const [kim] = normaliseAnswers(ok, thresholds, {});
    expect(kim).toMatchObject({ id: 'known_issue_match', value: false, confidence: 0.8, probability: 0.8, certain: true });
    expect(kim.distribution).toEqual({ true: 0.2, false: 0.8 });
  });

  it('choice → argmax with its probability', () => {
    const j = normaliseAnswers(ok, thresholds, { recommended_decision: 0.7 });
    expect(j[2]).toMatchObject({ value: 'reject', probability: 0.85, certain: true, providerConfidence: 0.7 });
  });

  it('tie → first option in criteria order, uncertain', () => {
    const j = normaliseAnswers(ok, thresholds, {});
    expect(j[3]).toMatchObject({ value: 'auto', confidence: 0.5, certain: false });
  });

  it('missing answer or option outside the criteria → JevAnswerError', () => {
    const missing: Record<string, unknown> = { ...ok };
    delete missing.next_step;
    expect(() => normaliseAnswers(missing as never, thresholds, {})).toThrow(JevAnswerError);
    expect(() =>
      normaliseAnswers(
        { ...ok, recommended_decision: { type: 'choice', probabilities: { approve: 1 } } } as never,
        thresholds,
        {},
      ),
    ).toThrow(JevAnswerError);
    expect(() =>
      normaliseAnswers({ ...ok, known_issue_match: { type: 'boolean', probability: 1.4 } } as never, thresholds, {}),
    ).toThrow(JevAnswerError);
  });
});
