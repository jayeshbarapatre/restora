import type { PrismaClient } from '@prisma/client';
import type { PermissionCode } from '@restora/shared-types';
import type { AppLogger } from '../../config/logger.js';
import type { PushMessage, PushSender } from './fcm.sender.js';

export class PushService {
  constructor(
    private readonly prisma: PrismaClient,
    /** Null when Firebase is not configured; push is then switched off. */
    private readonly sender: PushSender | null,
    private readonly logger: AppLogger
  ) {}

  public get isEnabled(): boolean {
    return this.sender !== null;
  }

  /**
   * Ties the phone to the login it registered from, so logging out or
   * resetting the password also stops its notifications.
   */
  public async registerDevice(
    userId: string,
    sessionId: string,
    token: string
  ): Promise<void> {
    const { tokenFamilyId } = await this.prisma.refreshSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { tokenFamilyId: true },
    });
    await this.prisma.$transaction([
      this.prisma.pushDevice.deleteMany({
        where: { tokenFamilyId, token: { not: token } },
      }),
      this.prisma.pushDevice.upsert({
        where: { token },
        update: { userId, tokenFamilyId },
        create: { userId, tokenFamilyId, token },
      }),
    ]);
  }

  /**
   * Sends in the background. Call it after the transaction commits; it never
   * throws, so a Firebase problem cannot fail a customer's order.
   */
  public notifyBranch(input: {
    restaurantId: string;
    branchId: string;
    permission: PermissionCode;
    message: PushMessage;
  }): void {
    if (!this.sender) return;
    void this.deliver(this.sender, input).catch((err: unknown) => {
      this.logger.error({ err, branchId: input.branchId }, 'Push notification failed');
    });
  }

  private async deliver(
    sender: PushSender,
    input: Parameters<PushService['notifyBranch']>[0]
  ): Promise<void> {
    const devices = await this.prisma.pushDevice.findMany({
      where: {
        user: {
          status: 'ACTIVE',
          branchAssignments: {
            some: {
              restaurantId: input.restaurantId,
              OR: [{ branchId: input.branchId }, { branchId: null }],
              status: 'ACTIVE',
              role: {
                permissions: { some: { permission: { code: input.permission } } },
              },
            },
          },
        },
      },
      select: { id: true, token: true, tokenFamilyId: true },
    });
    if (devices.length === 0) return;

    const liveSessions = await this.prisma.refreshSession.findMany({
      where: {
        tokenFamilyId: { in: devices.map((d) => d.tokenFamilyId) },
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { tokenFamilyId: true },
    });
    const liveFamilies = new Set(liveSessions.map((s) => s.tokenFamilyId));

    await Promise.all(
      devices
        .filter((d) => liveFamilies.has(d.tokenFamilyId))
        .map(async (device) => {
          try {
            const result = await sender.send(device.token, input.message);
            if (result === 'UNREGISTERED') {
              await this.prisma.pushDevice.deleteMany({
                where: { id: device.id, token: device.token },
              });
            }
          } catch (err) {
            this.logger.error({ err, deviceId: device.id }, 'Push to device failed');
          }
        })
    );
  }
}
