import type { Prisma, PrismaClient } from '@prisma/client';

export async function notifyBranchUsers(
  db: PrismaClient | Prisma.TransactionClient,
  input: {
    restaurantId: string;
    branchId: string;
    type: string;
    title: string;
    body: string;
    metadataJson?: Prisma.InputJsonValue;
  }
): Promise<number> {
  const assignments = await db.userBranchAssignment.findMany({
    where: {
      restaurantId: input.restaurantId,
      branchId: input.branchId,
      status: 'ACTIVE',
    },
    select: { userId: true },
  });

  const uniqueUserIds = Array.from(new Set(assignments.map((a) => a.userId)));
  if (uniqueUserIds.length === 0) {
    return 0;
  }

  await db.notification.createMany({
    data: uniqueUserIds.map((userId) => ({
      restaurantId: input.restaurantId,
      branchId: input.branchId,
      userId,
      type: input.type,
      title: input.title,
      body: input.body,
      metadataJson: input.metadataJson,
    })),
  });

  return uniqueUserIds.length;
}
