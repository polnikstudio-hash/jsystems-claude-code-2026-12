import { AnalyticsChat } from '@/components/analytics/AnalyticsChat';
import { S } from '@/ui/strings.pl';

export const dynamic = 'force-dynamic';

export default function AnalyticsPage() {
  return (
    <section>
      <h1 className="mb-4 text-[30px] font-light">{S.analytics.title}</h1>
      <AnalyticsChat />
    </section>
  );
}
