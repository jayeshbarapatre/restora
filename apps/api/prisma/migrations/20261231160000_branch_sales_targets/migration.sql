-- Monthly revenue target per branch. Adds one new table; no existing data is changed.
CREATE TABLE "branch_sales_targets" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "month_start" DATE NOT NULL,
    "target_amount" DECIMAL(12,2) NOT NULL,
    "updated_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "branch_sales_targets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "branch_sales_targets_amount_positive" CHECK ("target_amount" > 0),
    CONSTRAINT "branch_sales_targets_first_of_month" CHECK (EXTRACT(DAY FROM "month_start") = 1)
);

CREATE UNIQUE INDEX "branch_sales_targets_branch_id_month_start_key" ON "branch_sales_targets"("branch_id", "month_start");

ALTER TABLE "branch_sales_targets" ADD CONSTRAINT "branch_sales_targets_restaurant_id_branch_id_fkey" FOREIGN KEY ("restaurant_id", "branch_id") REFERENCES "branches"("restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
