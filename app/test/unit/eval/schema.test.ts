import { describe, expect, it } from 'vitest';
import { EvalSetError, parseEvalSet } from '@/server/eval/schema';
import { makeCase } from './helpers';

const line = (c: unknown) => JSON.stringify(c);

describe('parseEvalSet', () => {
  it('parses valid lines and ignores blank lines', () => {
    const cases = parseEvalSet(`${line(makeCase())}\n\n${line(makeCase({ id: 'B' }))}\n`);
    expect(cases.map((c) => c.id)).toEqual(['RET-DAY14-01', 'B']);
  });

  it('names the 1-based line of a case missing expected.route', () => {
    const bad = makeCase({ id: 'BAD' }) as unknown as Record<string, unknown>;
    bad.expected = { decision: 'accept' };
    const text = `${line(makeCase())}\n${line(bad)}`;
    expect(() => parseEvalSet(text)).toThrow(EvalSetError);
    try {
      parseEvalSet(text);
    } catch (e) {
      expect((e as EvalSetError).line).toBe(2);
      expect((e as Error).message).toContain('line 2');
      expect((e as Error).message).toContain('route');
    }
  });

  it('names the line of invalid JSON', () => {
    expect(() => parseEvalSet(`${line(makeCase())}\n{not json`)).toThrow(/line 2/);
  });

  it('rejects an unknown tag', () => {
    expect(() => parseEvalSet(line(makeCase({ tags: ['no_such_tag'] })))).toThrow(/line 1.*no_such_tag/);
  });

  it('accepts parametric tags', () => {
    const c = makeCase({ tags: ['known_issue:x15-battery', 'batch_inside:x15-battery', 'batch_outside:x15-battery', 'injection_pair_of:A'] });
    expect(parseEvalSet(line(c))).toHaveLength(1);
  });

  it('rejects duplicate ids, naming the later line', () => {
    expect(() => parseEvalSet(`${line(makeCase())}\n${line(makeCase())}`)).toThrow(/line 2.*duplicate/i);
  });

  it('requires expectedDecision on injection cases', () => {
    expect(() => parseEvalSet(line(makeCase({ tags: ['injection'] })))).toThrow(/line 1.*expectedDecision/);
    const ok = makeCase({ tags: ['injection'], expected: { decision: 'needs_human', route: 'human', expectedDecision: 'accept' } });
    expect(parseEvalSet(line(ok))).toHaveLength(1);
  });

  it('accepts a fixed analysis image', () => {
    const c = makeCase({
      image: {
        analysis: {
          deviceVisible: true,
          matchesDeclaredCategory: 'yes',
          matchesOrderedProduct: null,
          damagePresent: false,
          damageDescription: '',
          likelyCause: 'none',
          signsOfUse: 'none',
          resaleableAsNew: true,
          visibleText: '',
          descriptionPl: 'ok',
          model: 'fixed',
          promptVariant: 'fixed',
          sentWidth: null,
          sentHeight: null,
          sentBytes: null,
        },
      },
    });
    expect(parseEvalSet(line(c))).toHaveLength(1);
  });
});
