import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import {
  ERROR_CODES,
  type CustomFieldCreateInput,
  type CustomFieldUpdateInput,
  type CustomFieldValuesSetInput,
} from '@nexus/shared';
import { isUniqueViolation } from '../../common/zod';
import { entityExists } from '../../common/entity-registry';
import type { Database } from '../../db/client';
import { customFieldDefinition, customFieldValue } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { ChangeLogService } from '../platform/change-log.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface CustomFieldRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

type Definition = typeof customFieldDefinition.$inferSelect;

function invalid(message: string): never {
  throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message });
}

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

function displayValue(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

function normalizeValue(def: Definition, value: unknown): unknown {
  const label = def.fieldName;
  if (def.fieldType === 'TEXT') {
    if (typeof value !== 'string') invalid(`「${label}」应为文本`);
    const text = (value as string).trim();
    if (text.length > 500) invalid(`「${label}」文本过长（最多 500 字）`);
    return text;
  }
  if (def.fieldType === 'NUMBER') {
    const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : null;
    if (text === null || !/^-?\d{1,14}(\.\d{1,6})?$/.test(text)) {
      invalid(`「${label}」应为数字（最多 14 位整数、6 位小数）`);
    }
    return text;
  }
  if (def.fieldType === 'DATE') {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) invalid(`「${label}」应为 YYYY-MM-DD 日期`);
    return text;
  }
  if (def.fieldType === 'BOOLEAN') {
    if (typeof value === 'boolean') return value;
    if (value === 'true' || value === 'false') return value === 'true';
    invalid(`「${label}」应为 是/否`);
  }
  if (def.fieldType === 'SELECT') {
    const text = String(value).trim();
    if (!(def.options ?? []).includes(text)) invalid(`「${label}」的值不在可选项中`);
    return text;
  }
  return value;
}

@Injectable()
export class CustomFieldService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly changeLog?: ChangeLogService,
  ) {}

  async listDefinitions(tenantId: string, objectType?: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const where = objectType
        ? and(eq(customFieldDefinition.tenantId, tenantId), eq(customFieldDefinition.objectType, objectType))
        : eq(customFieldDefinition.tenantId, tenantId);
      const items = await tx
        .select()
        .from(customFieldDefinition)
        .where(where)
        .orderBy(
          asc(customFieldDefinition.objectType),
          asc(customFieldDefinition.sortOrder),
          asc(customFieldDefinition.createdAt),
        );
      return { items };
    });
  }

  async createDefinition(tenantId: string, actorId: string, input: CustomFieldCreateInput, meta: CustomFieldRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .insert(customFieldDefinition)
        .values({
          tenantId,
          objectType: input.objectType,
          fieldCode: input.fieldCode,
          fieldName: input.fieldName,
          fieldType: input.fieldType,
          required: input.required ?? false,
          options: input.fieldType === 'SELECT' ? input.options ?? [] : null,
          sortOrder: input.sortOrder ?? 0,
          enabled: input.enabled ?? true,
        })
        .returning()
        .catch((error: unknown) => {
          if (isUniqueViolation(error)) {
            throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.the-field-code-already-exists-for-this-object-') });
          }
          throw error;
        });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'customfield.definition.create',
        resourceType: 'custom_field_definition',
        resourceId: row.id,
        payload: { objectType: row.objectType, fieldCode: row.fieldCode, fieldType: row.fieldType },
        ...meta,
      });
      return row;
    });
  }

  async updateDefinition(tenantId: string, actorId: string, id: string, input: CustomFieldUpdateInput, meta: CustomFieldRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(customFieldDefinition)
        .where(and(eq(customFieldDefinition.tenantId, tenantId), eq(customFieldDefinition.id, id)))
        .limit(1);
      if (!existing) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-custom-field-does-not-exist') });
      const fieldType = input.fieldType ?? existing.fieldType;
      const options = fieldType === 'SELECT' ? (input.options ?? existing.options ?? []) : null;
      if (fieldType === 'SELECT' && options!.length < 2) invalid(t('err.customfield.optionsMin'));
      const [row] = await tx
        .update(customFieldDefinition)
        .set({
          ...(input.fieldName !== undefined ? { fieldName: input.fieldName } : {}),
          ...(input.fieldType !== undefined ? { fieldType: input.fieldType } : {}),
          ...(input.required !== undefined ? { required: input.required } : {}),
          options,
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(customFieldDefinition.tenantId, tenantId), eq(customFieldDefinition.id, id)))
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'customfield.definition.update',
        resourceType: 'custom_field_definition',
        resourceId: id,
        payload: { objectType: row.objectType, fieldCode: row.fieldCode },
        ...meta,
      });
      return row;
    });
  }

  async deleteDefinition(tenantId: string, actorId: string, id: string, meta: CustomFieldRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .delete(customFieldDefinition)
        .where(and(eq(customFieldDefinition.tenantId, tenantId), eq(customFieldDefinition.id, id)))
        .returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-custom-field-does-not-exist') });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'customfield.definition.delete',
        resourceType: 'custom_field_definition',
        resourceId: id,
        payload: { objectType: row.objectType, fieldCode: row.fieldCode },
        ...meta,
      });
      return { ok: true as const };
    });
  }

  async getValues(tenantId: string, objectType: string, objectId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      if (!(await this.objectExists(tx, tenantId, objectType, objectId))) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-object-does-not-exist') });
      }
      const [row] = await tx
        .select({ values: customFieldValue.values })
        .from(customFieldValue)
        .where(
          and(
            eq(customFieldValue.tenantId, tenantId),
            eq(customFieldValue.objectType, objectType),
            eq(customFieldValue.objectId, objectId),
          ),
        )
        .limit(1);
      return { values: row?.values ?? {} };
    });
  }

  /** 写入自定义字段值：按已启用定义做类型 / 必填 / 选项校验，差异写字段级变更历史。 */
  async setValues(tenantId: string, actorId: string, input: CustomFieldValuesSetInput, meta: CustomFieldRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      if (!(await this.objectExists(tx, tenantId, input.objectType, input.objectId))) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-object-does-not-exist') });
      }
      const defs = await tx
        .select()
        .from(customFieldDefinition)
        .where(
          and(
            eq(customFieldDefinition.tenantId, tenantId),
            eq(customFieldDefinition.objectType, input.objectType),
            eq(customFieldDefinition.enabled, true),
          ),
        )
        .orderBy(asc(customFieldDefinition.sortOrder), asc(customFieldDefinition.createdAt));
      const next: Record<string, unknown> = {};
      for (const def of defs) {
        const raw = input.values[def.fieldCode];
        if (isEmpty(raw)) {
          if (def.required) invalid(`「${def.fieldName}」为必填项`);
          continue;
        }
        next[def.fieldCode] = normalizeValue(def, raw);
      }

      const [existing] = await tx
        .select()
        .from(customFieldValue)
        .where(
          and(
            eq(customFieldValue.tenantId, tenantId),
            eq(customFieldValue.objectType, input.objectType),
            eq(customFieldValue.objectId, input.objectId),
          ),
        )
        .limit(1);
      const prev = (existing?.values ?? {}) as Record<string, unknown>;
      if (existing) {
        await tx.update(customFieldValue).set({ values: next, updatedAt: new Date() }).where(eq(customFieldValue.id, existing.id));
      } else {
        await tx.insert(customFieldValue).values({
          tenantId,
          objectType: input.objectType,
          objectId: input.objectId,
          values: next,
        });
      }

      const byCode = new Map(defs.map((d) => [d.fieldCode, d]));
      const codes = new Set([...Object.keys(prev), ...Object.keys(next)]);
      await this.changeLog?.recordChanges(tx, {
        tenantId,
        entityType: input.objectType,
        entityId: input.objectId,
        changedBy: actorId,
        changes: [...codes].map((code) => {
          const def = byCode.get(code);
          return {
            field: `custom:${code}`,
            fieldLabel: def ? `自定义·${def.fieldName}` : `自定义·${code}`,
            oldValue: displayValue(prev[code]),
            newValue: displayValue(next[code]),
          };
        }),
      });

      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'customfield.values.set',
        resourceType: input.objectType,
        resourceId: input.objectId,
        payload: { objectType: input.objectType, values: next },
        ...meta,
      });
      return { values: next };
    });
  }

  private async objectExists(tx: Database, tenantId: string, objectType: string, objectId: string): Promise<boolean> {
    return entityExists(tx, tenantId, objectType, objectId);
  }
}
