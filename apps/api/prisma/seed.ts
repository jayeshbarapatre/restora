import 'dotenv/config';
import { PrismaClient, ScopeLevel, UserStatus } from '@prisma/client';
import argon2 from 'argon2';
import {
  PERMISSION_DEFINITIONS,
  type PermissionCode,
  type RoleCode,
} from '@restora/shared-types';

const ROLE_DEFINITIONS: Array<{
  code: RoleCode;
  name: string;
  scopeLevel: ScopeLevel;
  description: string;
  permissions: PermissionCode[];
}> = [
  {
    code: 'SUPER_ADMIN',
    name: 'Platform Super Admin',
    scopeLevel: 'PLATFORM',
    description:
      'Restora platform administrator. Can manage restaurants and non-financial platform configuration; requires explicit grant for branch financials.',
    permissions: [
      'platform.restaurant:manage',
      'restaurant.profile:manage',
      'branch:create_manage',
      'branch.settings:delivery_upi',
      'user.branch:manage',
      'notification:read',
      'audit_log:read',
      'backup.platform:manage',
    ],
  },
  {
    code: 'RESTAURANT_ADMIN',
    name: 'Restaurant Admin',
    scopeLevel: 'RESTAURANT',
    description:
      'Shared non-financial restaurant coordinator for profile, shared menu, and customer directory.',
    permissions: [
      'restaurant.profile:manage',
      'branch:create_manage',
      'user.branch:manage',
      'customer:read_manage',
      'menu.catalog:manage',
      'reports.operational:export',
      'notification:read',
      'audit_log:read',
    ],
  },
  {
    code: 'BRANCH_OWNER',
    name: 'Branch Owner',
    scopeLevel: 'BRANCH',
    description:
      'Full operational and financial owner of assigned branch only.',
    permissions: [
      'restaurant.profile:manage',
      'branch:create_manage',
      'branch.settings:delivery_upi',
      'user.branch:manage',
      'grant.cross_branch:manage',
      'grant.financial:manage',
      'customer:read_manage',
      'menu.catalog:manage',
      'menu.branch_override:manage',
      'order.online:read',
      'order.walkin:create',
      'order.status:accept_dispatch',
      'order.kitchen:progress',
      'order.advance:manage',
      'order.correction:create_approve',
      'delivery.assign_track',
      'payment.upi:verify',
      'daily_sales:read_close',
      'expense:manage',
      'staff:manage',
      'attendance:manage',
      'payroll:manage',
      'inventory:manage',
      'recipe.costing:read_manage',
      'supplier:manage',
      'purchase:manage',
      'financial.pnl:read',
      'reports.operational:export',
      'reports.financial:export',
      'notification:read',
      'audit_log:read',
      'backup.branch:export',
    ],
  },
  {
    code: 'BRANCH_MANAGER',
    name: 'Branch Manager',
    scopeLevel: 'BRANCH',
    description:
      'Operational branch manager without default access to P&L or payroll.',
    permissions: [
      'restaurant.profile:manage',
      'branch.settings:delivery_upi',
      'customer:read_manage',
      'menu.branch_override:manage',
      'order.online:read',
      'order.walkin:create',
      'order.status:accept_dispatch',
      'order.kitchen:progress',
      'order.advance:manage',
      'delivery.assign_track',
      'staff:manage',
      'attendance:manage',
      'inventory:manage',
      'supplier:manage',
      'reports.operational:export',
      'notification:read',
    ],
  },
  {
    code: 'BRANCH_ACCOUNTANT',
    name: 'Branch Accountant',
    scopeLevel: 'BRANCH',
    description: 'Branch financial specialist for assigned branch only.',
    permissions: [
      'restaurant.profile:manage',
      'customer:read_manage',
      'order.online:read',
      'order.advance:manage',
      'order.correction:create_approve',
      'payment.upi:verify',
      'daily_sales:read_close',
      'expense:manage',
      'payroll:manage',
      'recipe.costing:read_manage',
      'purchase:manage',
      'financial.pnl:read',
      'reports.operational:export',
      'reports.financial:export',
      'notification:read',
      'audit_log:read',
    ],
  },
  {
    code: 'CASHIER',
    name: 'Cashier',
    scopeLevel: 'BRANCH',
    description:
      'Counter POS staff for walk-in orders and manual UPI verification.',
    permissions: [
      'restaurant.profile:manage',
      'customer:read_manage',
      'order.online:read',
      'order.walkin:create',
      'order.status:accept_dispatch',
      'order.advance:manage',
      'delivery.assign_track',
      'payment.upi:verify',
      'daily_sales:read_close',
      'notification:read',
    ],
  },
  {
    code: 'KITCHEN_STAFF',
    name: 'Kitchen Staff',
    scopeLevel: 'BRANCH',
    description: 'Own-branch kitchen display queue and item stock toggles.',
    permissions: [
      'restaurant.profile:manage',
      'menu.branch_override:manage',
      'order.online:read',
      'order.kitchen:progress',
      'order.advance:manage',
      'inventory:manage',
      'notification:read',
    ],
  },
  {
    code: 'DELIVERY_RIDER',
    name: 'Delivery Rider',
    scopeLevel: 'BRANCH',
    description: 'Own-branch delivery assignment fulfillment.',
    permissions: [
      'restaurant.profile:manage',
      'customer:read_manage',
      'order.online:read',
      'order.status:accept_dispatch',
      'delivery.assign_track',
      'notification:read',
    ],
  },
];

export async function seedRbacCatalog(prisma: PrismaClient): Promise<void> {
  const permissionMap = new Map<string, string>();

  for (const def of PERMISSION_DEFINITIONS) {
    const perm = await prisma.permission.upsert({
      where: { code: def.code },
      update: {
        module: def.module,
        action: def.action,
        isFinancial: def.isFinancial,
        description: def.description,
      },
      create: {
        code: def.code,
        module: def.module,
        action: def.action,
        isFinancial: def.isFinancial,
        description: def.description,
      },
    });
    permissionMap.set(def.code, perm.id);
  }

  for (const roleDef of ROLE_DEFINITIONS) {
    let existingRole = await prisma.role.findFirst({
      where: {
        restaurantId: null,
        code: roleDef.code,
      },
    });

    if (!existingRole) {
      existingRole = await prisma.role.create({
        data: {
          restaurantId: null,
          code: roleDef.code,
          name: roleDef.name,
          scopeLevel: roleDef.scopeLevel,
          isSystem: true,
          description: roleDef.description,
        },
      });
    } else {
      existingRole = await prisma.role.update({
        where: { id: existingRole.id },
        data: {
          name: roleDef.name,
          scopeLevel: roleDef.scopeLevel,
          description: roleDef.description,
        },
      });
    }

    await prisma.rolePermission.deleteMany({
      where: { roleId: existingRole.id },
    });

    const rolePermInputs = roleDef.permissions
      .map((code) => permissionMap.get(code))
      .filter((id): id is string => Boolean(id))
      .map((permissionId) => ({
        roleId: existingRole.id,
        permissionId,
      }));

    if (rolePermInputs.length > 0) {
      await prisma.rolePermission.createMany({
        data: rolePermInputs,
        skipDuplicates: true,
      });
    }
  }
}

async function main() {
  const prisma = new PrismaClient();
  try {
    await seedRbacCatalog(prisma);

    const seedEmail = process.env.SEED_SUPER_ADMIN_EMAIL?.trim();
    const seedPassword = process.env.SEED_SUPER_ADMIN_PASSWORD?.trim();
    const seedName = process.env.SEED_SUPER_ADMIN_NAME?.trim() || 'Jayesh';

    if (seedEmail && seedPassword) {
      if (
        seedPassword.includes('CHANGE_ME') ||
        seedPassword.length < 10
      ) {
        throw new Error(
          'SEED_SUPER_ADMIN_PASSWORD must be replaced with a strong password (min 10 chars) before seeding.'
        );
      }

      const existingSuperAdmin = await prisma.user.findUnique({
        where: { email: seedEmail.toLowerCase() },
      });

      if (!existingSuperAdmin) {
        const passwordHash = await argon2.hash(seedPassword, {
          type: argon2.argon2id,
          memoryCost: 65536,
          timeCost: 3,
          parallelism: 1,
        });
        await prisma.user.create({
          data: {
            fullName: seedName,
            email: seedEmail.toLowerCase(),
            passwordHash,
            isSuperAdmin: true,
            status: UserStatus.ACTIVE,
          },
        });
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('seed.ts')) {
  main().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}
