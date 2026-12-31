import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PrismaClient } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const run = promisify(execFile);
const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js');
const migrationsDir = fileURLToPath(new URL('../prisma/migrations', import.meta.url));
const STAGE1 = '20261231120000_stage1_branch_customers';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const R1 = id(1);
const R2 = id(2);
const BRANCH_A = id(11);
const BRANCH_B = id(12);
const BRANCH_OTHER = id(21);
const SINGLE = id(101);
const SPLIT = id(102);
const NO_ORDERS = id(103);

const HOME = { addressLine1: '1 Home Rd', city: 'Ahmedabad', state: 'Gujarat', postalCode: '380001', latitude: 23.01, longitude: 72.51 };
const WORK = { ...HOME, addressLine1: '2 Work Rd', latitude: 23.02 };
const SHARED = { ...HOME, addressLine1: '3 Shared Rd', latitude: 23.03 };
const line = (a: typeof HOME) => `${a.addressLine1}, ${a.city}, ${a.state} ${a.postalCode}`;

/** Runs in its own throwaway PostgreSQL schema, so no other test data is touched. */
describe('Stage 1 migration: customers move from restaurant to branch', () => {
  let schema: string;
  let url: string;
  let workDir: string;
  let db: PrismaClient;

  const execute = async (sql: string) => {
    const file = path.join(workDir, 'run.sql');
    await writeFile(file, sql);
    await run(process.execPath, [prismaCli, 'db', 'execute', '--url', url, '--file', file]);
  };
  const applyStage1 = async () =>
    execute(await readFile(path.join(migrationsDir, STAGE1, 'migration.sql'), 'utf8'));

  const addOrder = (
    n: number,
    o: { restaurant?: string; branch: string; customer: string | null; name: string; day: number; address?: object }
  ) =>
    db.$executeRawUnsafe(
      `INSERT INTO orders (id, restaurant_id, branch_id, order_number, tracking_token, customer_id,
         customer_name_snapshot, customer_phone_snapshot, order_channel, order_type, payment_method,
         subtotal_amount, total_amount, delivery_address_snapshot, created_at, updated_at)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $4, $5::uuid, $6, '9000000002', 'ONLINE', 'DELIVERY', 'UPI',
         100, 100, $7::jsonb, $8::timestamptz, $8::timestamptz)`,
      id(n), o.restaurant ?? R1, o.branch, `ORD-${n}`, o.customer, o.name,
      o.address ? JSON.stringify(o.address) : null, `2026-01-0${o.day}T00:00:00Z`
    );
  const addAddress = (n: number, customer: string, a: typeof HOME) =>
    db.$executeRawUnsafe(
      `INSERT INTO customer_addresses (id, restaurant_id, customer_id, address_line, latitude, longitude)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6)`,
      id(n), R1, customer, line(a), a.latitude, a.longitude
    );
  const ordersSnapshot = () =>
    db.$queryRawUnsafe<Array<{ row: Record<string, unknown> }>>(
      `SELECT to_jsonb(o) - 'customer_id' AS row FROM orders o ORDER BY id`
    );

  beforeEach(async () => {
    const base = new URL((process.env.TEST_DATABASE_URL || process.env.DATABASE_URL)!);
    schema = `stage1_test_${Date.now()}`;
    base.searchParams.set('schema', schema);
    url = base.toString();
    workDir = await mkdtemp(path.join(tmpdir(), 'restora-stage1-'));
    db = new PrismaClient({ datasources: { db: { url } } });
    await db.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);

    const earlier = (await readdir(migrationsDir)).filter((d) => /^\d+_/.test(d) && d < STAGE1).sort();
    await execute(
      (await Promise.all(earlier.map((d) => readFile(path.join(migrationsDir, d, 'migration.sql'), 'utf8')))).join('\n')
    );

    for (const [rid, code] of [[R1, 'R1'], [R2, 'R2']]) {
      await db.$executeRawUnsafe(
        `INSERT INTO restaurants (id, name, slug, code, updated_at) VALUES ($1::uuid, $2, $2, $2, now())`, rid, code
      );
    }
    for (const [bid, rid, code] of [[BRANCH_A, R1, 'A'], [BRANCH_B, R1, 'B'], [BRANCH_OTHER, R2, 'O']]) {
      await db.$executeRawUnsafe(
        `INSERT INTO branches (id, restaurant_id, name, slug, code, address_line1, city, state, postal_code, latitude, longitude, phone, updated_at)
         VALUES ($1::uuid, $2::uuid, $3, $3, $3, 'x', 'x', 'x', '1', 23, 72, '1', now())`, bid, rid, code
      );
    }
    for (const [cid, name, phone] of [
      [SINGLE, 'Single', '9000000001'],
      [SPLIT, 'Latest Name', '9000000002'],
      [NO_ORDERS, 'Never Ordered', '9000000003'],
    ]) {
      await db.$executeRawUnsafe(
        `INSERT INTO customers (id, restaurant_id, full_name, phone, updated_at) VALUES ($1::uuid, $2::uuid, $3, $4, now())`,
        cid, R1, name, phone
      );
    }
  });

  afterEach(async () => {
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await db.$disconnect();
    await rm(workDir, { recursive: true, force: true });
  });

  it('splits by order history, keeps orders intact and reports what it cannot place', async () => {
    await addOrder(201, { branch: BRANCH_A, customer: SINGLE, name: 'Single', day: 1, address: HOME });
    await addOrder(202, { branch: BRANCH_A, customer: SPLIT, name: 'Name At A', day: 2, address: HOME });
    await addOrder(203, { branch: BRANCH_B, customer: SPLIT, name: 'Name At B', day: 3, address: WORK });
    await addOrder(204, { branch: BRANCH_A, customer: SPLIT, name: 'Name At A', day: 4, address: SHARED });
    await addOrder(205, { branch: BRANCH_B, customer: SPLIT, name: 'Latest Name', day: 5, address: SHARED });
    await addOrder(206, { branch: BRANCH_A, customer: null, name: 'Guest', day: 6 });
    await addAddress(301, SINGLE, WORK); // single branch: no order match needed
    await addAddress(302, SPLIT, HOME); // used only at A
    await addAddress(303, SPLIT, WORK); // used only at B
    await addAddress(304, SPLIT, SHARED); // used at both
    await addAddress(305, NO_ORDERS, HOME);
    const before = await ordersSnapshot();

    await applyStage1();

    expect(await ordersSnapshot()).toEqual(before);

    const customers = await db.customer.findMany({ orderBy: [{ phone: 'asc' }, { branchId: 'asc' }] });
    expect(customers.map((c) => [c.fullName, c.phone, c.branchId])).toEqual([
      ['Single', '9000000001', BRANCH_A],
      ['Name At A', '9000000002', BRANCH_A],
      ['Latest Name', '9000000002', BRANCH_B],
    ]);
    const [single, atA, atB] = customers;
    expect(single!.id).toBe(SINGLE);
    expect(atA!.id).toBe(SPLIT);
    expect(atB!.id).not.toBe(SPLIT);

    const links = await db.order.findMany({ orderBy: { orderNumber: 'asc' }, select: { customerId: true } });
    expect(links.map((o) => o.customerId)).toEqual([SINGLE, SPLIT, atB!.id, SPLIT, atB!.id, null]);

    const addresses = await db.customerAddress.findMany({ orderBy: { id: 'asc' } });
    expect(addresses.map((a) => [a.id, a.branchId, a.customerId])).toEqual([
      [id(301), BRANCH_A, SINGLE],
      [id(302), BRANCH_A, SPLIT],
      [id(303), BRANCH_B, atB!.id],
    ]);

    const issues = await db.customerBranchMigrationIssue.findMany({ orderBy: { recordId: 'asc' } });
    expect(issues.map((i) => [i.recordType, i.recordId, i.reason])).toEqual([
      ['customer', NO_ORDERS, 'NO_ORDERS'],
      ['customer_address', id(304), 'AMBIGUOUS_BRANCH'],
      ['customer_address', id(305), 'CUSTOMER_HAS_NO_ORDERS'],
    ]);
    expect(issues[0]!.recordJson).toMatchObject({ full_name: 'Never Ordered', phone: '9000000003' });
    expect(issues[1]!.recordJson).toMatchObject({ address_line: line(SHARED), customer_id: SPLIT });
  });

  it('changes nothing when a check fails part-way', async () => {
    await addOrder(201, { restaurant: R2, branch: BRANCH_OTHER, customer: SINGLE, name: 'Cross', day: 1 });

    await expect(applyStage1()).rejects.toThrow(/linked across restaurants/);

    const columns = await db.$queryRawUnsafe<unknown[]>(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'customers' AND column_name = 'branch_id'`, schema
    );
    expect(columns).toEqual([]);
    const [row] = await db.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM customers`);
    expect(row!.n).toBe(3);
  });
});
