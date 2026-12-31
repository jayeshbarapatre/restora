-- Stage 1: customers and customer addresses belong to one branch.
--
-- Ownership is taken only from evidence in existing orders:
--   * customer with orders at one branch    -> that branch
--   * customer with orders at many branches -> one independent record per branch
--   * customer with no orders               -> moved to customer_branch_migration_issues
--   * address of a multi-branch customer    -> branch whose delivery orders used that
--                                              exact address; otherwise reported as an issue
-- Every row that cannot be placed is kept in full (record_json). Nothing is guessed.
-- Prisma runs this file as a single transaction: any failed check undoes all of it.

-- 1. Release the restaurant-wide constraints
ALTER TABLE "orders" DROP CONSTRAINT "orders_customer_id_fkey";
ALTER TABLE "customer_addresses" DROP CONSTRAINT "customer_addresses_customer_id_fkey";
DROP INDEX "customers_restaurant_id_phone_key";
ALTER TABLE "customers" ADD COLUMN "branch_id" UUID;
ALTER TABLE "customer_addresses" ADD COLUMN "branch_id" UUID;

CREATE TABLE "customer_branch_migration_issues" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "record_type" VARCHAR(32) NOT NULL,
    "record_id" UUID NOT NULL,
    "reason" VARCHAR(64) NOT NULL,
    "record_json" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_branch_migration_issues_pkey" PRIMARY KEY ("id")
);

CREATE TEMP TABLE "_stage1_before" AS
SELECT
  (SELECT count(*) FROM "customers") AS customers,
  (SELECT count(*) FROM "customer_addresses") AS addresses,
  (SELECT count(*) FROM "orders") AS orders,
  (SELECT count(*) FROM "orders" WHERE "customer_id" IS NOT NULL) AS linked_orders;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "orders" o JOIN "customers" c ON c."id" = o."customer_id"
    WHERE c."restaurant_id" <> o."restaurant_id"
  ) OR EXISTS (
    SELECT 1 FROM "customer_addresses" a JOIN "customers" c ON c."id" = a."customer_id"
    WHERE c."restaurant_id" <> a."restaurant_id"
  ) THEN
    RAISE EXCEPTION 'Stage 1: a customer is linked across restaurants; resolve this before migrating';
  END IF;
END $$;

-- 2. Decide which customer record each branch gets. The earliest branch keeps the original ID.
CREATE TEMP TABLE "_stage1_map" AS
SELECT
  b."customer_id" AS old_id,
  b."branch_id",
  CASE WHEN b.position = 1 THEN b."customer_id" ELSE gen_random_uuid() END AS new_id,
  b.first_order_at,
  b.latest_name,
  count(*) OVER (PARTITION BY b."customer_id") AS branch_count
FROM (
  SELECT
    o."customer_id",
    o."branch_id",
    min(o."created_at") AS first_order_at,
    (array_agg(o."customer_name_snapshot" ORDER BY o."created_at" DESC, o."id"))[1] AS latest_name,
    row_number() OVER (
      PARTITION BY o."customer_id" ORDER BY min(o."created_at"), o."branch_id"
    ) AS position
  FROM "orders" o
  WHERE o."customer_id" IS NOT NULL
  GROUP BY o."customer_id", o."branch_id"
) b;

-- 3. Match addresses. Single-branch customers are unambiguous.
CREATE TEMP TABLE "_stage1_address" AS
SELECT a."id" AS address_id, m."branch_id", m.new_id
FROM "customer_addresses" a
JOIN "_stage1_map" m ON m.old_id = a."customer_id" AND m.branch_count = 1;

INSERT INTO "_stage1_address" (address_id, "branch_id", new_id)
SELECT matched.address_id, m."branch_id", m.new_id
FROM (
  SELECT a."id" AS address_id, a."customer_id", (array_agg(DISTINCT o."branch_id"))[1] AS branch_id
  FROM "customer_addresses" a
  JOIN "orders" o
    ON o."customer_id" = a."customer_id"
   AND jsonb_typeof(o."delivery_address_snapshot" -> 'latitude') = 'number'
   AND jsonb_typeof(o."delivery_address_snapshot" -> 'longitude') = 'number'
  WHERE a."customer_id" IN (SELECT old_id FROM "_stage1_map" WHERE branch_count > 1)
    AND round((o."delivery_address_snapshot" ->> 'latitude')::numeric, 6) = a."latitude"
    AND round((o."delivery_address_snapshot" ->> 'longitude')::numeric, 6) = a."longitude"
    AND left(concat_ws(', ',
          nullif(o."delivery_address_snapshot" ->> 'addressLine1', ''),
          nullif(o."delivery_address_snapshot" ->> 'addressLine2', ''),
          concat(o."delivery_address_snapshot" ->> 'city', ', ',
                 o."delivery_address_snapshot" ->> 'state', ' ',
                 o."delivery_address_snapshot" ->> 'postalCode')
        ), 300) = a."address_line"
  GROUP BY a."id", a."customer_id"
  HAVING count(DISTINCT o."branch_id") = 1
) matched
JOIN "_stage1_map" m ON m.old_id = matched."customer_id" AND m."branch_id" = matched.branch_id;

-- 4. Keep every record that has no provable branch, in full
INSERT INTO "customer_branch_migration_issues"
  ("id", "restaurant_id", "record_type", "record_id", "reason", "record_json")
SELECT gen_random_uuid(), c."restaurant_id", 'customer', c."id", 'NO_ORDERS',
       to_jsonb(c) - 'branch_id'
FROM "customers" c
WHERE NOT EXISTS (SELECT 1 FROM "_stage1_map" m WHERE m.old_id = c."id");

INSERT INTO "customer_branch_migration_issues"
  ("id", "restaurant_id", "record_type", "record_id", "reason", "record_json")
SELECT gen_random_uuid(), a."restaurant_id", 'customer_address', a."id",
       CASE WHEN EXISTS (SELECT 1 FROM "_stage1_map" m WHERE m.old_id = a."customer_id")
            THEN 'AMBIGUOUS_BRANCH' ELSE 'CUSTOMER_HAS_NO_ORDERS' END,
       to_jsonb(a) - 'branch_id'
FROM "customer_addresses" a
WHERE NOT EXISTS (SELECT 1 FROM "_stage1_address" s WHERE s.address_id = a."id");

-- 5. Apply. Names of split customers come from each branch's own latest order.
UPDATE "customers" c
SET "branch_id" = m."branch_id",
    "full_name" = CASE WHEN m.branch_count > 1 THEN m.latest_name ELSE c."full_name" END
FROM "_stage1_map" m
WHERE m.new_id = c."id";

INSERT INTO "customers"
  ("id", "restaurant_id", "branch_id", "full_name", "phone", "created_at", "updated_at")
SELECT m.new_id, c."restaurant_id", m."branch_id", m.latest_name, c."phone", m.first_order_at, c."updated_at"
FROM "_stage1_map" m
JOIN "customers" c ON c."id" = m.old_id
WHERE m.new_id <> m.old_id;

UPDATE "orders" o
SET "customer_id" = m.new_id
FROM "_stage1_map" m
WHERE m.old_id = o."customer_id" AND m."branch_id" = o."branch_id" AND m.new_id <> m.old_id;

UPDATE "customer_addresses" a
SET "branch_id" = s."branch_id", "customer_id" = s.new_id
FROM "_stage1_address" s
WHERE s.address_id = a."id";

DELETE FROM "customer_addresses" WHERE "branch_id" IS NULL;
DELETE FROM "customers" WHERE "branch_id" IS NULL;

-- 6. Refuse to finish if any record would be lost or misplaced
DO $$
DECLARE
  b "_stage1_before"%ROWTYPE;
BEGIN
  SELECT * INTO b FROM "_stage1_before";
  IF (SELECT count(*) FROM "orders") <> b.orders
     OR (SELECT count(*) FROM "orders" WHERE "customer_id" IS NOT NULL) <> b.linked_orders THEN
    RAISE EXCEPTION 'Stage 1: order count or order-customer links changed';
  END IF;
  IF (SELECT count(DISTINCT old_id) FROM "_stage1_map")
     + (SELECT count(*) FROM "customer_branch_migration_issues" WHERE "record_type" = 'customer')
     <> b.customers THEN
    RAISE EXCEPTION 'Stage 1: some customers are unaccounted for';
  END IF;
  IF (SELECT count(*) FROM "customer_addresses")
     + (SELECT count(*) FROM "customer_branch_migration_issues" WHERE "record_type" = 'customer_address')
     <> b.addresses THEN
    RAISE EXCEPTION 'Stage 1: some addresses are unaccounted for';
  END IF;
END $$;

DROP TABLE "_stage1_address";
DROP TABLE "_stage1_map";
DROP TABLE "_stage1_before";

-- 7. Enforce branch ownership from now on
ALTER TABLE "customers" ALTER COLUMN "branch_id" SET NOT NULL;
ALTER TABLE "customer_addresses" ALTER COLUMN "branch_id" SET NOT NULL;

CREATE UNIQUE INDEX "customers_branch_id_phone_key" ON "customers"("branch_id", "phone");
CREATE UNIQUE INDEX "customers_restaurant_id_branch_id_id_key" ON "customers"("restaurant_id", "branch_id", "id");
CREATE INDEX "customer_addresses_customer_id_idx" ON "customer_addresses"("customer_id");
CREATE INDEX "orders_customer_id_idx" ON "orders"("customer_id");

ALTER TABLE "customers" ADD CONSTRAINT "customers_restaurant_id_branch_id_fkey" FOREIGN KEY ("restaurant_id", "branch_id") REFERENCES "branches"("restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_restaurant_id_branch_id_customer_id_fkey" FOREIGN KEY ("restaurant_id", "branch_id", "customer_id") REFERENCES "customers"("restaurant_id", "branch_id", "id") ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE "orders" ADD CONSTRAINT "orders_restaurant_id_branch_id_customer_id_fkey" FOREIGN KEY ("restaurant_id", "branch_id", "customer_id") REFERENCES "customers"("restaurant_id", "branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
