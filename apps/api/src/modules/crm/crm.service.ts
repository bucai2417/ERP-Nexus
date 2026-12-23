import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { crmLead, customer } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';
import { legalEntityCond } from '../../common/books';

export interface CrmRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

@Injectable()
export class CrmService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  /** 线索转化客户：创建客户主数据并把线索标记为已转化，保留来源链（convertedCustomerId）。 */
  async convertLead(tenantId: string, actorId: string, leadId: string, meta: CrmRequestMeta, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [lead] = await tx
        .select()
        .from(crmLead)
        .where(and(eq(crmLead.tenantId, tenantId), legalEntityCond(crmLead.legalEntityId, legalEntityId), eq(crmLead.id, leadId)))
        .for('update');
      if (!lead) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-lead-does-not-exist') });
      if (lead.convertedCustomerId) {
        throw new ConflictException({ code: 'CONFLICT_DUPLICATE', message: t('err.this-lead-was-already-converted-to-a-customer') });
      }
      const [existing] = await tx
        .select({ id: customer.id })
        .from(customer)
        .where(and(eq(customer.tenantId, tenantId), eq(customer.customerCode, lead.leadCode)))
        .limit(1);
      if (existing) {
        throw new ConflictException({ code: 'CONFLICT_DUPLICATE', message: t('err.the-customer-code-already-exists-so-automatic-') });
      }
      const [created] = await tx
        .insert(customer)
        .values({
          tenantId,
          customerCode: lead.leadCode,
          customerName: lead.companyName || lead.leadName,
          customerType: 'ENTERPRISE',
          contactName: lead.contactName || lead.leadName,
          contactPhone: lead.phone,
          email: lead.email,
          status: 'ACTIVE',
        })
        .returning();
      await tx
        .update(crmLead)
        .set({ status: 'CONVERTED', convertedCustomerId: created.id, updatedAt: new Date() })
        .where(and(eq(crmLead.tenantId, tenantId), eq(crmLead.id, leadId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'crm.lead.convert',
        resourceType: 'crm_lead',
        resourceId: leadId,
        payload: { leadCode: lead.leadCode, customerId: created.id, customerCode: created.customerCode },
        ...meta,
      });
      return { customerId: created.id, customerCode: created.customerCode, customerName: created.customerName };
    });
  }
}
