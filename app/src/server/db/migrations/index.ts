import { sql001 } from './001_app_tables';
import { sql002 } from './002_analytics';

export interface Migration {
  version: string;
  name: string;
  sql: string;
}

/** Ordered list; add new migrations at the end. */
export const MIGRATIONS: Migration[] = [
  { version: '001', name: 'app_tables', sql: sql001 },
  { version: '002', name: 'analytics', sql: sql002 },
];
