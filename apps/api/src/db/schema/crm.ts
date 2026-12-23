import { pgTable, uniqueIndex, varchar, uuid, timestamp, numeric, date, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

function baseCols() {
  return {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  };
}

export const crmLead = pgTable(
  'crm_lead',
  {
    ...baseCols(),
    leadCode: varchar('lead_code', { length: 50 }).notNull(),
    leadName: varchar('lead_name', { length: 200 }).notNull(),
    companyName: varchar('company_name', { length: 200 }),
    contactName: varchar('contact_name', { length: 100 }),
    phone: varchar('phone', { length: 50 }),
    email: varchar('email', { length: 200 }),
    source: varchar('source', { length: 30 }).notNull().default('OTHER'),
    status: varchar('status', { length: 20 }).notNull().default('NEW'),
    convertedCustomerId: uuid('converted_customer_id'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_crm_lead_code').on(t.tenantId, t.legalEntityId, t.leadCode)],
);

export const crmOpportunity = pgTable(
  'crm_opportunity',
  {
    ...baseCols(),
    opportunityCode: varchar('opportunity_code', { length: 50 }).notNull(),
    opportunityName: varchar('opportunity_name', { length: 200 }).notNull(),
    customerName: varchar('customer_name', { length: 200 }),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull().default('0'),
    stage: varchar('stage', { length: 30 }).notNull().default('INITIAL'),
    expectedCloseDate: date('expected_close_date'),
    ownerName: varchar('owner_name', { length: 100 }),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_crm_opportunity_code').on(t.tenantId, t.legalEntityId, t.opportunityCode)],
);

export const crmActivity = pgTable(
  'crm_activity',
  {
    ...baseCols(),
    activityCode: varchar('activity_code', { length: 50 }).notNull(),
    activityType: varchar('activity_type', { length: 20 }).notNull().default('CALL'),
    subject: varchar('subject', { length: 200 }).notNull(),
    customerName: varchar('customer_name', { length: 200 }),
    ownerName: varchar('owner_name', { length: 100 }),
    activityDate: date('activity_date'),
    status: varchar('status', { length: 20 }).notNull().default('PLANNED'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_crm_activity_code').on(t.tenantId, t.legalEntityId, t.activityCode)],
);
