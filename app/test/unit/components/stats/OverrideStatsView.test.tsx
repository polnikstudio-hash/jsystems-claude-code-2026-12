// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { OverrideStatsView } from '@/components/stats/OverrideStatsView';
import type { OverrideStats } from '@/server/stats/override-stats';
import { S } from '@/ui/strings.pl';

afterEach(cleanup);

const empty: OverrideStats = {
  totals: { closed: 0, confirmedAi: 0, overridden: 0, humanSame: 0, humanOnly: 0, overrideShare: 0 },
  byType: [],
  byReason: [],
  byProduct: [],
  reasons: [],
};

describe('OverrideStatsView', () => {
  it('shows the AC-66 empty state when there are no closed cases', () => {
    render(<OverrideStatsView stats={empty} />);
    expect(screen.getByText('Brak zamkniętych zgłoszeń')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('renders summary, breakdown tables and reason links to the case', () => {
    render(
      <OverrideStatsView
        stats={{
          totals: { closed: 4, confirmedAi: 2, overridden: 1, humanSame: 1, humanOnly: 0, overrideShare: 0.25 },
          byType: [{ key: 'return', closed: 4, confirmedAi: 2, overridden: 1, humanSame: 1, humanOnly: 0, overrideShare: 0.25 }],
          byReason: [{ key: 'changed mind', closed: 4, confirmedAi: 2, overridden: 1, humanSame: 1, humanOnly: 0, overrideShare: 0.25 }],
          byProduct: [{ key: null, closed: 4, confirmedAi: 2, overridden: 1, humanSame: 1, humanOnly: 0, overrideShare: 0.25 }],
          reasons: [
            { caseId: 7, displayNo: '#7', product: 'Nexon X15', aiDecision: 'accept', finalDecision: 'reject', reason: 'Klient ma rację' },
          ],
        }}
      />,
    );
    expect(screen.getByText(S.stats.summary(4, 1, '25%'))).toBeTruthy();
    expect(screen.getByText(S.stats.byType)).toBeTruthy();
    expect(screen.getByText(S.caseType.return)).toBeTruthy();
    expect(screen.getByText(S.reasons['changed mind'])).toBeTruthy();
    expect(screen.getByText(S.stats.noProduct)).toBeTruthy();
    expect(screen.getByRole('link', { name: S.stats.openCase('#7') }).getAttribute('href')).toBe('/cases/7');
    expect(screen.getByText('Klient ma rację')).toBeTruthy();
  });
});
