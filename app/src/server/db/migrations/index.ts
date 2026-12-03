import { sql001 } from './001_app_tables';

export interface Migration {
  version: string;
  name: string;
  sql: string;
}

/** Ordered list; add new migrations at the end. */
export const MIGRATIONS: Migration[] = [{ version: '001', name: 'app_tables', sql: sql001 }];
