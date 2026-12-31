-- A menu item can belong to one branch. NULL keeps today's meaning: shared by all branches.
-- Existing items stay shared; no existing row is changed.
ALTER TABLE "menu_items" ADD COLUMN "branch_id" UUID;

-- Names are unique among shared items, and separately within each branch.
DROP INDEX "menu_items_restaurant_id_name_key";
CREATE UNIQUE INDEX "menu_items_restaurant_id_branch_id_name_key" ON "menu_items"("restaurant_id", "branch_id", "name") NULLS NOT DISTINCT;

ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_restaurant_id_branch_id_fkey" FOREIGN KEY ("restaurant_id", "branch_id") REFERENCES "branches"("restaurant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
