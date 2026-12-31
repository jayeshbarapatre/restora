import { Prisma, type PrismaClient } from '@prisma/client';

const DEFAULT_TIMEZONE = 'Asia/Kolkata';

/** The restaurant's own timezone, or the default if the saved value is not a real timezone. */
export async function getRestaurantTimezone(
  prisma: PrismaClient,
  restaurantId: string
): Promise<string> {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    select: { timezone: true },
  });
  const timezone = restaurant?.timezone || DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: timezone });
    return timezone;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

/** Calendar date (YYYY-MM-DD) at the given moment in a timezone. */
export function localDateString(timezone: string, at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/**
 * Revenue from online orders for an inclusive range of local dates.
 *
 * An order counts once it is both completed and payment-verified, on the local day the later of
 * the two happened. Refunds count on the day they were recorded (never before the order itself
 * counted) and never exceed the order total. Price and item adjustments are not included because
 * they do not record whether the amount went up or down.
 */
export async function computeOnlineRevenue(
  prisma: PrismaClient,
  restaurantId: string,
  branchId: string,
  startDate: string,
  endDate: string
): Promise<{ gross: Prisma.Decimal; refunds: Prisma.Decimal }> {
  const timezone = await getRestaurantTimezone(prisma, restaurantId);
  const [row] = await prisma.$queryRaw<
    Array<{ gross: Prisma.Decimal; refunds: Prisma.Decimal }>
  >`
    WITH counted AS (
      SELECT o.id, o.total_amount,
             GREATEST(COALESCE(done.at, o.updated_at), paid.at) AS counted_at
      FROM orders o
      JOIN LATERAL (
        SELECT MAX(p.verified_at) AS at FROM payment_transactions p
        WHERE p.order_id = o.id AND p.status = 'VERIFIED'
      ) paid ON paid.at IS NOT NULL
      LEFT JOIN LATERAL (
        SELECT MAX(h.changed_at) AS at FROM order_status_histories h
        WHERE h.order_id = o.id AND h.to_status = 'COMPLETED'
      ) done ON TRUE
      WHERE o.restaurant_id = ${restaurantId}::uuid
        AND o.branch_id = ${branchId}::uuid
        AND o.order_channel = 'ONLINE'
        AND o.status = 'COMPLETED'
        AND o.payment_status IN ('VERIFIED', 'ADJUSTED')
    ),
    refunded AS (
      SELECT GREATEST(c.created_at, counted.counted_at) AS refunded_at,
             c.amount,
             counted.total_amount
               - (SUM(c.amount) OVER (PARTITION BY c.order_id ORDER BY c.created_at, c.id) - c.amount)
               AS still_refundable
      FROM order_corrections c
      JOIN counted ON counted.id = c.order_id
      WHERE c.correction_type = 'REFUND'
    )
    SELECT
      (SELECT COALESCE(SUM(total_amount), 0) FROM counted
        WHERE (counted_at AT TIME ZONE ${timezone})::date
              BETWEEN ${startDate}::date AND ${endDate}::date) AS gross,
      (SELECT COALESCE(SUM(GREATEST(0, LEAST(amount, still_refundable))), 0) FROM refunded
        WHERE (refunded_at AT TIME ZONE ${timezone})::date
              BETWEEN ${startDate}::date AND ${endDate}::date) AS refunds
  `;
  return {
    gross: new Prisma.Decimal(row?.gross ?? 0),
    refunds: new Prisma.Decimal(row?.refunds ?? 0),
  };
}

/** Live counts of online orders for the branch dashboard. Contains no amounts. */
export async function countOnlineOrders(
  prisma: PrismaClient,
  restaurantId: string,
  branchId: string,
  today: string,
  timezone: string
): Promise<{ pending: number; completedToday: number; completedAwaitingPayment: number }> {
  const [row] = await prisma.$queryRaw<
    Array<{ pending: number; completedToday: number; completedAwaitingPayment: number }>
  >`
    SELECT
      COUNT(*) FILTER (WHERE o.status <> 'COMPLETED')::int AS "pending",
      COUNT(*) FILTER (
        WHERE o.status = 'COMPLETED'
          AND (COALESCE(done.at, o.updated_at) AT TIME ZONE ${timezone})::date = ${today}::date
      )::int AS "completedToday",
      COUNT(*) FILTER (
        WHERE o.status = 'COMPLETED' AND o.payment_status NOT IN ('VERIFIED', 'ADJUSTED')
      )::int AS "completedAwaitingPayment"
    FROM orders o
    LEFT JOIN LATERAL (
      SELECT MAX(h.changed_at) AS at FROM order_status_histories h
      WHERE h.order_id = o.id AND h.to_status = 'COMPLETED'
    ) done ON TRUE
    WHERE o.restaurant_id = ${restaurantId}::uuid
      AND o.branch_id = ${branchId}::uuid
      AND o.order_channel = 'ONLINE'
  `;
  return row ?? { pending: 0, completedToday: 0, completedAwaitingPayment: 0 };
}
