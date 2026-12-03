import { OverrideStatsView } from '@/components/stats/OverrideStatsView';
import { getAppDb } from '@/server/db';
import { overrideStats } from '@/server/stats/override-stats';
import { S } from '@/ui/strings.pl';

export const dynamic = 'force-dynamic';

export default function StatsPage() {
  return (
    <section>
      <h1 className="mb-4 text-[30px] font-light">{S.stats.title}</h1>
      <OverrideStatsView stats={overrideStats(getAppDb())} />
    </section>
  );
}
