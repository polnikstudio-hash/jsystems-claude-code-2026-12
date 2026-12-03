import { getEnv } from '@/server/env';
import { S } from '@/ui/strings.pl';

/** Server component: shows the configured business date (AC-49). */
export function BusinessDate() {
  return <span data-testid="business-date">{S.businessDate(getEnv().BUSINESS_DATE)}</span>;
}
