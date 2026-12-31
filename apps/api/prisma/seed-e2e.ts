import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/modules/auth/password.service.js';
import { seedRbacCatalog } from './seed.js';
import { resetTestDatabase } from '../tests/helpers/test-harness.js';

async function main() {
  const url = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL or TEST_DATABASE_URL required');

  const prisma = new PrismaClient({ datasources: { db: { url } } });
  await prisma.$connect();
  try {
    await resetTestDatabase(prisma);
    await seedRbacCatalog(prisma);
    await prisma.user.create({
      data: {
        fullName: 'Jayesh',
        email: 'jayesh@restora.local',
        phone: '9999900001',
        passwordHash: await hashPassword('Restora@2026Strong!'),
        isSuperAdmin: true,
      },
    });
    console.log('E2E test DB seeded cleanly');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
