// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CasesTable } from '@/components/list/CasesTable';
import { S } from '@/ui/strings.pl';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(cleanup);

describe('CasesTable', () => {
  it('shows empty state with link to the form', () => {
    render(<CasesTable items={[]} total={0} page={1} status="" type="" />);
    expect(screen.getByText(S.list.empty)).toBeTruthy();
    expect(screen.getByRole('link', { name: S.list.emptyLink }).getAttribute('href')).toBe('/');
  });

  it('renders rows with Polish labels', () => {
    render(
      <CasesTable
        items={[
          {
            id: 3,
            displayNo: '#3',
            createdAt: '2026-07-01T10:00:00Z',
            type: 'return',
            model: 'Nexon',
            reasonCategory: 'changed mind',
            status: 'closed',
            finalDecision: 'accept',
            decisionSource: 'ai',
          },
        ]}
        total={1}
        page={1}
        status=""
        type=""
      />,
    );
    expect(screen.getByText('#3')).toBeTruthy();
    expect(screen.getByText('01.07.2026')).toBeTruthy();
    expect(screen.getByText(S.reasons['changed mind'])).toBeTruthy();
    expect(screen.getByText(S.finalDecision.accept)).toBeTruthy();
  });
});
