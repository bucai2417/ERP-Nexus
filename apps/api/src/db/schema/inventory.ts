import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, numeric, text, date } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';
import { material } from './masterdata';

export const warehouse = pgTable(
  'warehouse',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    warehouseCode: varchar('warehouse_code', { length: 50 }).notNull(),
    warehouseName: varchar('warehouse_name', { length: 200 }).notNull(),
    address: varchar('address', { length: 500 }),
    managerName: varchar('manager_name', { length: 100 }),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_warehouse_code').on(t.tenantId, t.warehouseCode)],
);

export const inventoryBalance = pgTable(
  'inventory_balance',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    warehouseId: uuid('warehouse_id').notNull().references(() => warehouse.id),
    materialId: uuid('material_id').notNull().references(() => material.id),
    qty: numeric('qty', { precision: 20, scale: 6 }).notNull().default('0'),
    reservedQty: numeric('reserved_qty', { precision: 20, scale: 6 }).notNull().default('0'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_inventory_balance').on(t.tenantId, t.warehouseId, t.materialId)],
);

export const inventoryTransaction = pgTable(
  'inventory_transaction',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    warehouseId: uuid('warehouse_id').notNull().references(() => warehouse.id),
    materialId: uuid('material_id').notNull().references(() => material.id),
    businessType: varchar('business_type', { length: 30 }).notNull().default('OTHER'),
    direction: varchar('direction', { length: 10 }).notNull(),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
    unitCost: numeric('unit_cost', { precision: 20, scale: 6 }),
    batchNo: varchar('batch_no', { length: 100 }),
    businessDate: date('business_date').notNull(),
    sourceType: varchar('source_type', { length: 50 }),
    sourceId: varchar('source_id', { length: 100 }),
    remark: text('remark'),
    operatorId: uuid('operator_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_inventory_tx_warehouse_material').on(t.tenantId, t.warehouseId, t.materialId),
    index('idx_inventory_tx_created').on(t.tenantId, t.createdAt),
  ],
);

export const inventoryBatch = pgTable(
  'inventory_batch',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    warehouseId: uuid('warehouse_id').notNull().references(() => warehouse.id),
    materialId: uuid('material_id').notNull().references(() => material.id),
    batchNo: varchar('batch_no', { length: 100 }).notNull(),
    expiryDate: date('expiry_date'),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull().default('0'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_inventory_batch').on(t.tenantId, t.warehouseId, t.materialId, t.batchNo),
    index('idx_inventory_batch_expiry').on(t.tenantId, t.expiryDate),
  ],
);
