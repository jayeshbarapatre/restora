-- CreateEnum
CREATE TYPE "DeliveryPartnerCode" AS ENUM ('PORTER', 'RAPIDO', 'UBER', 'SELF', 'OTHER');

-- CreateEnum
CREATE TYPE "OrderCorrectionType" AS ENUM ('REFUND', 'PRICE_ADJUSTMENT', 'ITEM_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "ReminderStatus" AS ENUM ('PENDING', 'SENT', 'DISMISSED');

-- AlterTable
ALTER TABLE "order_status_histories" ADD COLUMN     "actor_user_id" UUID;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "is_advance_order" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "scheduled_for" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "payment_transactions" ADD COLUMN     "rejection_reason" VARCHAR(300),
ADD COLUMN     "verified_by_user_id" UUID;

-- CreateTable
CREATE TABLE "order_delivery_dispatches" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "delivery_partner" "DeliveryPartnerCode" NOT NULL,
    "booking_reference" VARCHAR(120) NOT NULL,
    "rider_name" VARCHAR(120),
    "rider_phone" VARCHAR(20),
    "tracking_url" VARCHAR(500),
    "estimated_partner_cost" DECIMAL(12,2),
    "notes" VARCHAR(300),
    "dispatched_by_user_id" UUID,
    "dispatched_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_delivery_dispatches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_corrections" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "correction_type" "OrderCorrectionType" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" VARCHAR(400) NOT NULL,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advance_order_reminders" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "remind_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "ReminderStatus" NOT NULL DEFAULT 'PENDING',
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "advance_order_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "order_delivery_dispatches_order_id_key" ON "order_delivery_dispatches"("order_id");

-- CreateIndex
CREATE INDEX "order_delivery_dispatches_restaurant_id_branch_id_dispatche_idx" ON "order_delivery_dispatches"("restaurant_id", "branch_id", "dispatched_at" DESC);

-- CreateIndex
CREATE INDEX "order_corrections_order_id_created_at_idx" ON "order_corrections"("order_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "advance_order_reminders_status_remind_at_idx" ON "advance_order_reminders"("status", "remind_at");

-- CreateIndex
CREATE INDEX "orders_restaurant_id_branch_id_is_advance_order_scheduled_f_idx" ON "orders"("restaurant_id", "branch_id", "is_advance_order", "scheduled_for");

-- AddForeignKey
ALTER TABLE "order_delivery_dispatches" ADD CONSTRAINT "order_delivery_dispatches_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_delivery_dispatches" ADD CONSTRAINT "order_delivery_dispatches_restaurant_id_branch_id_fkey" FOREIGN KEY ("restaurant_id", "branch_id") REFERENCES "branches"("restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_delivery_dispatches" ADD CONSTRAINT "order_delivery_dispatches_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_corrections" ADD CONSTRAINT "order_corrections_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_corrections" ADD CONSTRAINT "order_corrections_restaurant_id_branch_id_fkey" FOREIGN KEY ("restaurant_id", "branch_id") REFERENCES "branches"("restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_corrections" ADD CONSTRAINT "order_corrections_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advance_order_reminders" ADD CONSTRAINT "advance_order_reminders_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advance_order_reminders" ADD CONSTRAINT "advance_order_reminders_restaurant_id_branch_id_fkey" FOREIGN KEY ("restaurant_id", "branch_id") REFERENCES "branches"("restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advance_order_reminders" ADD CONSTRAINT "advance_order_reminders_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
