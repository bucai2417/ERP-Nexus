import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, numeric, integer, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

export const customer = pgTable(
  'customer',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    customerCode: varchar('customer_code', { length: 50 }).notNull(),
    customerName: varchar('customer_name', { length: 200 }).notNull(),
    customerType: varchar('customer_type', { length: 30 }).notNull().default('ENTERPRISE'),
    contactName: varchar('contact_name', { length: 100 }),
    contactPhone: varchar('contact_phone', { length: 50 }),
    email: varchar('email', { length: 200 }),
    address: varchar('address', { length: 500 }),
    taxNo: varchar('tax_no', { length: 50 }),
    creditLimit: numeric('credit_limit', { precision: 20, scale: 6 }).notNull().default('0'),
    currency: varchar('currency', { length: 3 }).notNull().default('CNY'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_customer_code').on(t.tenantId, t.customerCode),
    index('idx_customer_name').on(t.tenantId, t.customerName),
  ],
);

export const supplier = pgTable(
  'supplier',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    supplierCode: varchar('supplier_code', { length: 50 }).notNull(),
    supplierName: varchar('supplier_name', { length: 200 }).notNull(),
    supplierType: varchar('supplier_type', { length: 30 }).notNull().default('ENTERPRISE'),
    contactName: varchar('contact_name', { length: 100 }),
    contactPhone: varchar('contact_phone', { length: 50 }),
    email: varchar('email', { length: 200 }),
    address: varchar('address', { length: 500 }),
    taxNo: varchar('tax_no', { length: 50 }),
    bankName: varchar('bank_name', { length: 200 }),
    bankAccount: varchar('bank_account', { length: 100 }),
    riskLevel: varchar('risk_level', { length: 30 }).notNull().default('LOW'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_supplier_code').on(t.tenantId, t.supplierCode),
    index('idx_supplier_name').on(t.tenantId, t.supplierName),
  ],
);

export const material = pgTable(
  'material',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    materialCode: varchar('material_code', { length: 50 }).notNull(),
    materialName: varchar('material_name', { length: 200 }).notNull(),
    materialType: varchar('material_type', { length: 30 }).notNull().default('RAW'),
    category: varchar('category', { length: 100 }),
    spec: varchar('spec', { length: 200 }),
    uomCode: varchar('uom_code', { length: 20 }).notNull().default('PCS'),
    trackingType: varchar('tracking_type', { length: 30 }).notNull().default('NONE'),
    shelfLifeDays: integer('shelf_life_days'),
    standardPrice: numeric('standard_price', { precision: 20, scale: 6 }).notNull().default('0'),
    taxRate: numeric('tax_rate', { precision: 9, scale: 6 }).notNull().default('0'),
    leadTimeDays: integer('lead_time_days').notNull().default(0),
    safetyStock: numeric('safety_stock', { precision: 20, scale: 6 }).notNull().default('0'),
    minOrderQty: numeric('min_order_qty', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    remark: text('remark'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_material_code').on(t.tenantId, t.materialCode),
    index('idx_material_name').on(t.tenantId, t.materialName),
  ],
);
