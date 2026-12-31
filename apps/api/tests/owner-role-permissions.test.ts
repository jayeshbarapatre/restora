import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, type TestContext } from './helpers/test-harness.js';

/**
 * A branch may be run by one person using a single Owner login, so the Owner
 * role must always include every permission held by the branch staff roles.
 */
const STAFF_ROLE_CODES = [
  'BRANCH_MANAGER',
  'BRANCH_ACCOUNTANT',
  'CASHIER',
  'KITCHEN_STAFF',
  'DELIVERY_RIDER',
] as const;

describe('Owner role covers all branch staff permissions', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx?.prisma.$disconnect();
  });

  async function permissionsOf(roleCode: string): Promise<string[]> {
    const role = await ctx.prisma.role.findFirstOrThrow({
      where: { code: roleCode, restaurantId: null },
      include: { permissions: { include: { permission: true } } },
    });
    return role.permissions.map((rp) => rp.permission.code).sort();
  }

  it.each(STAFF_ROLE_CODES)(
    'BRANCH_OWNER includes every %s permission',
    async (staffRoleCode) => {
      const ownerPermissions = new Set(await permissionsOf('BRANCH_OWNER'));
      const staffPermissions = await permissionsOf(staffRoleCode);

      // Guards against passing only because a role was seeded empty
      expect(staffPermissions.length).toBeGreaterThan(0);

      const missingFromOwner = staffPermissions.filter(
        (code) => !ownerPermissions.has(code)
      );
      expect(missingFromOwner).toEqual([]);
    }
  );
});
