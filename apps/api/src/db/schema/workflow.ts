import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, jsonb, integer, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import type { WorkflowNode } from '@nexus/shared';
import { tenant } from './tenant';

export const workflowDefinition = pgTable(
  'workflow_definition',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    definitionCode: varchar('definition_code', { length: 50 }).notNull(),
    definitionName: varchar('definition_name', { length: 200 }).notNull(),
    businessType: varchar('business_type', { length: 50 }).notNull(),
    description: text('description'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_workflow_definition_code').on(t.tenantId, t.definitionCode),
    index('idx_workflow_definition_business').on(t.tenantId, t.businessType),
  ],
);

export const workflowDefinitionVersion = pgTable(
  'workflow_definition_version',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    definitionId: uuid('definition_id').notNull().references(() => workflowDefinition.id),
    versionNo: integer('version_no').notNull(),
    nodes: jsonb('nodes').$type<WorkflowNode[]>().notNull(),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_workflow_def_version').on(t.definitionId, t.versionNo)],
);

export const workflowInstance = pgTable(
  'workflow_instance',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    definitionId: uuid('definition_id').notNull().references(() => workflowDefinition.id),
    definitionVersionId: uuid('definition_version_id').notNull().references(() => workflowDefinitionVersion.id),
    businessType: varchar('business_type', { length: 50 }).notNull(),
    businessId: varchar('business_id', { length: 100 }),
    businessNo: varchar('business_no', { length: 100 }),
    title: varchar('title', { length: 200 }).notNull(),
    initiatorId: uuid('initiator_id').notNull(),
    status: varchar('status', { length: 30 }).notNull().default('RUNNING'),
    currentNodeKey: varchar('current_node_key', { length: 50 }),
    currentStepNo: integer('current_step_no').notNull().default(0),
    variables: jsonb('variables').$type<Record<string, unknown>>().notNull().default({}),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_workflow_instance_tenant_status').on(t.tenantId, t.status),
    index('idx_workflow_instance_initiator').on(t.tenantId, t.initiatorId),
    index('idx_workflow_instance_business').on(t.tenantId, t.businessType, t.businessId),
  ],
);

export const workflowTask = pgTable(
  'workflow_task',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    instanceId: uuid('instance_id').notNull().references(() => workflowInstance.id),
    nodeKey: varchar('node_key', { length: 50 }).notNull(),
    nodeName: varchar('node_name', { length: 100 }).notNull(),
    stepNo: integer('step_no').notNull(),
    assigneeId: uuid('assignee_id').notNull(),
    status: varchar('status', { length: 30 }).notNull().default('PENDING'),
    comment: text('comment'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    actedAt: timestamp('acted_at', { withTimezone: true }),
  },
  (t) => [
    index('idx_workflow_task_assignee').on(t.tenantId, t.assigneeId, t.status),
    index('idx_workflow_task_instance').on(t.instanceId),
  ],
);

export const workflowTaskAction = pgTable(
  'workflow_task_action',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    instanceId: uuid('instance_id').notNull().references(() => workflowInstance.id),
    taskId: uuid('task_id'),
    actorId: uuid('actor_id').notNull(),
    action: varchar('action', { length: 30 }).notNull(),
    comment: text('comment'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_workflow_task_action_instance').on(t.instanceId)],
);

export const workflowVariable = pgTable(
  'workflow_variable',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    instanceId: uuid('instance_id').notNull().references(() => workflowInstance.id),
    name: varchar('name', { length: 100 }).notNull(),
    valueJson: jsonb('value_json'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_workflow_variable_instance').on(t.instanceId)],
);

export const workflowDelegation = pgTable(
  'workflow_delegation',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    delegatorId: uuid('delegator_id').notNull(),
    delegateId: uuid('delegate_id').notNull(),
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true }).notNull(),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_workflow_delegation_tenant').on(t.tenantId, t.delegatorId)],
);

export const workflowCcRecord = pgTable(
  'workflow_cc_record',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    instanceId: uuid('instance_id').notNull().references(() => workflowInstance.id),
    nodeKey: varchar('node_key', { length: 50 }),
    userId: uuid('user_id').notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_workflow_cc_instance').on(t.instanceId)],
);
