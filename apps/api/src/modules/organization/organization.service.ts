import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, ilike, or, sql } from 'drizzle-orm';
import type { OrgUnitCreateInput, OrgUnitUpdateInput } from '@nexus/shared';
import { ERROR_CODES } from '@nexus/shared';
import type { PageQuery, Paged } from '../../common/pagination';
import { isUniqueViolation } from '../../common/zod';
import type { Database } from '../../db/client';
import { legalEntity, orgUnit } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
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
}
