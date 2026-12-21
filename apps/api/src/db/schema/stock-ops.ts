import { pgTable, index, uniqueIndex, varchar, uuid, timestamp, numeric, integer, date, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';
import { material } from './masterdata';
import { warehouse } from './inventory';

export const stockTransfer = pgTable(
  'stock_transfer',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    documentNo: varchar('document_no', { length: 50 }).notNull(),
    fromWarehouseId: uuid('from_warehouse_id').notNull().references(() => warehouse.id),
    toWarehouseId: uuid('to_warehouse_id').notNull().references(() => warehouse.id),
    transferDate: date('transfer_date').notNull(),
    remark: text('remark'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_stock_transfer_no').on(t.tenantId, t.documentNo)],
);

export const stockTransferLine = pgTable(
  'stock_transfer_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    transferId: uuid('transfer_id').notNull().references(() => stockTransfer.id),
    lineNo: integer('line_no').notNull(),
    materialId: uuid('material_id').notNull().references(() => material.id),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_stock_transfer_line').on(t.tenantId, t.transferId, t.lineNo)],
);

export const stockCount = pgTable(
  'stock_count',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    documentNo: varchar('document_no', { length: 50 }).notNull(),
    warehouseId: uuid('warehouse_id').notNull().references(() => warehouse.id),
    countDate: date('count_date').notNull(),
    remark: text('remark'),
    status: varchar('status', { length: 30 }).notNull().default('APPROVED'),
    reviewedBy: uuid('reviewed_by'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: varchar('review_note', { length: 500 }),
    createdBy: uuid('created_by'),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_stock_count_no').on(t.tenantId, t.documentNo)],
);

export const stockCountLine = pgTable(
  'stock_count_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    countId: uuid('count_id').notNull().references(() => stockCount.id),
    lineNo: integer('line_no').notNull(),
    materialId: uuid('material_id').notNull().references(() => material.id),
    systemQty: numeric('system_qty', { precision: 20, scale: 6 }).notNull(),
    countedQty: numeric('counted_qty', { precision: 20, scale: 6 }).notNull(),
    diffQty: numeric('diff_qty', { precision: 20, scale: 6 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_stock_count_line').on(t.tenantId, t.countId, t.lineNo)],
);
