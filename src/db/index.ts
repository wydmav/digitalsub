import type { SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgTable } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });

export async function insertReturning<TTable extends PgTable>(
  table: TTable,
  values: Record<string, unknown>
): Promise<TTable['$inferSelect']> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [row] = await (db as any).insert(table).values(values).returning();
  return row as TTable['$inferSelect'];
}

export async function updateReturning<TTable extends PgTable>(
  table: TTable,
  values: Record<string, unknown>,
  whereCond: SQL,
  _selectWhere?: SQL
): Promise<TTable['$inferSelect'][]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (await (db as any).update(table).set(values).where(whereCond).returning()) as TTable['$inferSelect'][];
}

export async function insertIgnore<TTable extends PgTable>(
  table: TTable,
  values: Record<string, unknown>
): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (db as any).insert(table).values(values).onConflictDoNothing();
}
