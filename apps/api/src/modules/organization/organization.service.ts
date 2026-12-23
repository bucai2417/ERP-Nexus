import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, ilike, or, sql } from 'drizzle-orm';
import type { LegalEntityCreateInput, LegalEntityUpdateInput, OrgUnitCreateInput, OrgUnitUpdateInput } from '@nexus/shared';
import { ERROR_CODES } from '@nexus/shared';
import type { PageQuery, Paged } from '../../common/pagination';
import { isUniqueViolation } from '../../common/zod';
import type { Database } from '../../db/client';
import { journalEntry, legalEntity, orgUnit } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { ensureDefaultAccounts } from '../finance/ledger-posting';
import { resolveAccessibleLegalEntities } from '../identity/access';
import { t } from '../../common/i18n';

export interface RequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

type OrgUnitRow = typeof orgUnit.$inferSelect;
type LegalEntityRow = typeof legalEntity.$inferSelect;

@Injectable()
export class OrganizationService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  async listLegalEntities(tenantId: string): Promise<LegalEntityRow[]> {
    return withTenant(this.database, tenantId, (tx) =>
      tx.select().from(legalEntity).where(eq(legalEntity.tenantId, tenantId)).orderBy(legalEntity.entityCode),
    );
  }

  /** 当前用户可切换的账套列表：共享账套 + 已授权且启用的法人账套。 */
  async listAccessibleLegalEntities(tenantId: string, userId: string, currentLegalEntityId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const books = await resolveAccessibleLegalEntities(tx, tenantId, userId);
      const items = [
        { id: null, entityCode: '', entityName: t('org.sharedBook'), baseCurrency: null, shared: true },
        ...(books?.items ?? []).map((row) => ({ ...row, shared: false })),
      ];
      return { currentLegalEntityId, defaultLegalEntityId: books?.defaultEntityId ?? null, items };
    });
  }

  async createLegalEntity(
    tenantId: string,
    actorId: string,
    input: LegalEntityCreateInput,
    meta: RequestMeta,
  ): Promise<LegalEntityRow> {
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const [row] = await tx
          .insert(legalEntity)
          .values({
            tenantId,
            entityCode: input.entityCode,
            entityName: input.entityName,
            baseCurrency: input.baseCurrency,
            countryCode: input.countryCode,
          })
          .returning();
        // 新法人账套初始化独立科目表
        await ensureDefaultAccounts(tx, tenantId, row.id);
        await this.audit.record(tx, {
          tenantId,
          userId: actorId,
          action: 'org.legal_entity.create',
          resourceType: 'legal_entity',
          resourceId: row.id,
          payload: { entityCode: row.entityCode, entityName: row.entityName, baseCurrency: row.baseCurrency },
          ...meta,
        });
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.legalEntity.codeExists') });
      }
      throw err;
    }
  }

  async updateLegalEntity(
    tenantId: string,
    actorId: string,
    id: string,
    input: LegalEntityUpdateInput,
    meta: RequestMeta,
  ): Promise<LegalEntityRow> {
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const [current] = await tx.select().from(legalEntity)
          .where(and(eq(legalEntity.tenantId, tenantId), eq(legalEntity.id, id))).for('update');
        if (!current) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.legalEntity.notFound') });
        if (input.baseCurrency && input.baseCurrency !== current.baseCurrency) {
          const [posted] = await tx.select({ id: journalEntry.id }).from(journalEntry)
            .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.legalEntityId, id), eq(journalEntry.status, 'POSTED')))
            .limit(1);
          if (posted) throw new BadRequestException({
            code: ERROR_CODES.VALIDATION_FAILED, message: t('err.legalEntity.currencyLocked'),
          });
        }
        const [row] = await tx
          .update(legalEntity)
          .set({ ...input, updatedAt: new Date() })
          .where(and(eq(legalEntity.tenantId, tenantId), eq(legalEntity.id, id)))
          .returning();
        await this.audit.record(tx, {
          tenantId,
          userId: actorId,
          action: 'org.legal_entity.update',
          resourceType: 'legal_entity',
          resourceId: id,
          payload: { before: { entityName: current.entityName, baseCurrency: current.baseCurrency, status: current.status }, input },
          ...meta,
        });
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.legalEntity.codeExists') });
      }
      throw err;
    }
  }

  async listOrgUnits(tenantId: string, query: PageQuery): Promise<Paged<OrgUnitRow>> {
    return withTenant(this.database, tenantId, async (tx) => {
      const where = query.keyword
        ? and(
            eq(orgUnit.tenantId, tenantId),
            or(ilike(orgUnit.orgCode, `%${query.keyword}%`), ilike(orgUnit.orgName, `%${query.keyword}%`)),
          )
        : eq(orgUnit.tenantId, tenantId);

      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(orgUnit)
        .where(where);

      const items = await tx
        .select()
        .from(orgUnit)
        .where(where)
        .orderBy(orgUnit.orgCode)
        .limit(query.size)
        .offset((query.page - 1) * query.size);

      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async createOrgUnit(
    tenantId: string,
    actorId: string,
    input: OrgUnitCreateInput,
    meta: RequestMeta,
  ): Promise<OrgUnitRow> {
    if (input.parentId) {
      await this.assertOrgExists(tenantId, input.parentId);
    }
    if (input.legalEntityId) {
      await this.assertLegalEntityInTenant(tenantId, input.legalEntityId);
    }
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const [row] = await tx
          .insert(orgUnit)
          .values({
            tenantId,
            orgCode: input.orgCode,
            orgName: input.orgName,
            orgType: input.orgType,
            parentId: input.parentId ?? null,
            legalEntityId: input.legalEntityId ?? null,
          })
          .returning();
        await this.audit.record(tx, {
          tenantId,
          userId: actorId,
          action: 'org.unit.create',
          resourceType: 'org_unit',
          resourceId: row.id,
          payload: { ...input },
          ...meta,
        });
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.the-organization-code-already-exists') });
      }
      throw err;
    }
  }

  async updateOrgUnit(
    tenantId: string,
    actorId: string,
    id: string,
    input: OrgUnitUpdateInput,
    meta: RequestMeta,
  ): Promise<OrgUnitRow> {
    if (input.parentId) {
      if (input.parentId === id) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-parent-organization-cannot-be-itself') });
      }
      await this.assertOrgExists(tenantId, input.parentId);
    }
    if (input.legalEntityId) {
      await this.assertLegalEntityInTenant(tenantId, input.legalEntityId);
    }
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const [row] = await tx
          .update(orgUnit)
          .set({ ...input, updatedAt: new Date() })
          .where(and(eq(orgUnit.tenantId, tenantId), eq(orgUnit.id, id)))
          .returning();
        if (!row) {
          throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-organization-does-not-exist') });
        }
        await this.audit.record(tx, {
          tenantId,
          userId: actorId,
          action: 'org.unit.update',
          resourceType: 'org_unit',
          resourceId: row.id,
          payload: { ...input },
          ...meta,
        });
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.the-organization-code-already-exists') });
      }
      throw err;
    }
  }

  private async assertOrgExists(tenantId: string, orgId: string): Promise<void> {
    const [row] = await withTenant(this.database, tenantId, (tx) =>
      tx
        .select({ id: orgUnit.id })
        .from(orgUnit)
        .where(and(eq(orgUnit.tenantId, tenantId), eq(orgUnit.id, orgId)))
        .limit(1),
    );
    if (!row) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-parent-organization-does-not-exist') });
    }
  }

  private async assertLegalEntityInTenant(tenantId: string, legalEntityId: string): Promise<void> {
    const [row] = await withTenant(this.database, tenantId, (tx) =>
      tx
        .select({ id: legalEntity.id })
        .from(legalEntity)
        .where(and(eq(legalEntity.tenantId, tenantId), eq(legalEntity.id, legalEntityId)))
        .limit(1),
    );
    if (!row) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.legalEntity.notInTenant') });
    }
  }
}
