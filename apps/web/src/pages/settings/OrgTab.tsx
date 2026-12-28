import { useI18n } from '../../i18n';
import { ApartmentOutlined, BankOutlined, PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Form, Input, Modal, Select, Table, Tabs, Tag } from 'antd';
import { useState } from 'react';
import { ORG_TYPE_LABEL, ORG_TYPES, PERMISSIONS, type OrgType } from '@nexus/shared';
import { authApi, orgApi, ApiError, type LegalEntityItem, type OrgUnitItem } from '../../services/api';

interface UnitForm {
  orgCode: string;
  orgName: string;
  orgType: OrgType;
  parentId?: string | null;
  legalEntityId?: string | null;
}

interface EntityForm {
  entityCode: string;
  entityName: string;
  baseCurrency: string;
  countryCode: string;
  status?: 'ACTIVE' | 'DISABLED';
}

function UnitModal({
  unit,
  parentOptions,
  entityOptions,
  onClose,
}: {
  unit: OrgUnitItem | null;
  parentOptions: OrgUnitItem[];
  entityOptions: LegalEntityItem[];
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm<UnitForm>();
  const save = useMutation({
    mutationFn: async (values: UnitForm) => {
      if (unit) {
        return orgApi.updateUnit(unit.id, {
          orgName: values.orgName,
          orgType: values.orgType,
          parentId: values.parentId ?? null,
          legalEntityId: values.legalEntityId ?? null,
        });
      }
      return orgApi.createUnit({
        orgCode: values.orgCode,
        orgName: values.orgName,
        orgType: values.orgType,
        parentId: values.parentId ?? null,
        legalEntityId: values.legalEntityId ?? null,
      });
    },
    onSuccess: async () => {
      message.success(t(unit ? 'org.updated' : 'org.created'));
      await qc.invalidateQueries({ queryKey: ['org-units'] });
      await qc.invalidateQueries({ queryKey: ['org', 'units'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t(unit ? 'org.updateFailed' : 'org.createFailed')),
  });

  return (
    <Modal
      open
      title={unit ? t('org.modalEdit') : t('org.modalNew')}
      width={640}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><ApartmentOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">
            {unit ? t('org.leadUnitEditTitle', { name: unit.orgName }) : t('org.leadUnitCreateTitle')}
          </div>
          {unit ? t('org.leadUnitEdit') : t('org.leadUnitCreate')}
        </div>
      </div>
      <Form<UnitForm>
        form={form}
        layout="vertical"
        initialValues={
          unit
            ? {
                orgCode: unit.orgCode,
                orgName: unit.orgName,
                orgType: unit.orgType as OrgType,
                parentId: unit.parentId,
                legalEntityId: unit.legalEntityId,
              }
            : { orgType: ORG_TYPES.DEPARTMENT }
        }
        onFinish={(values) => save.mutate(values)}
      >
        <div className="nx-modal-section" style={{ marginTop: 14 }}>
          <div className="nx-modal-section-title">{t('org.sectionBasic')}</div>
          <div className="nx-modal-grid">
            <Form.Item label={t('org.column.code')} name="orgCode" rules={[{ required: true, message: t('org.codeRequired') }]}>
              <Input maxLength={50} disabled={Boolean(unit)} />
            </Form.Item>
            <Form.Item label={t('org.column.name')} name="orgName" rules={[{ required: true, message: t('org.nameRequired') }]}>
              <Input maxLength={200} />
            </Form.Item>
            <Form.Item label={t('org.column.type')} name="orgType" rules={[{ required: true }]} style={{ marginBottom: 0 }}>
              <Select options={Object.values(ORG_TYPES).map((v) => ({ value: v, label: ORG_TYPE_LABEL[v] }))} />
            </Form.Item>
          </div>
        </div>
        <div className="nx-modal-section">
          <div className="nx-modal-section-title">{t('org.sectionRelation')}</div>
          <div className="nx-modal-grid">
            <Form.Item label={t('org.parent')} name="parentId" style={{ marginBottom: 0 }}>
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder={t('org.parentNone')}
                options={parentOptions
                  .filter((u) => u.id !== unit?.id)
                  .map((u) => ({ value: u.id, label: `${u.orgCode} ${u.orgName}` }))}
              />
            </Form.Item>
            <Form.Item label={t('org.legalEntity')} name="legalEntityId" style={{ marginBottom: 0 }}>
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder={t('org.legalEntityShared')}
                options={entityOptions.map((e) => ({
                  value: e.id,
                  label: `${e.entityCode} ${e.entityName}`,
                }))}
              />
            </Form.Item>
          </div>
        </div>
        <div className="nx-modal-actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="primary" loading={save.isPending} onClick={() => form.submit()}>
            {t('common.save')}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

function LegalEntityModal({ entity, onClose }: { entity: LegalEntityItem | null; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm<EntityForm>();
  const save = useMutation({
    mutationFn: async (values: EntityForm) => {
      if (entity) {
        return orgApi.updateLegalEntity(entity.id, {
          entityName: values.entityName,
          baseCurrency: values.baseCurrency,
          countryCode: values.countryCode,
          status: values.status,
        });
      }
      return orgApi.createLegalEntity({
        entityCode: values.entityCode,
        entityName: values.entityName,
        baseCurrency: values.baseCurrency,
        countryCode: values.countryCode,
      });
    },
    onSuccess: async () => {
      message.success(t(entity ? 'org.updated' : 'org.entityCreated'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['legal-entities'] }),
        qc.invalidateQueries({ queryKey: ['org', 'accessible-legal-entities'] }),
        qc.invalidateQueries({ queryKey: ['me'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t(entity ? 'org.updateFailed' : 'org.createFailed')),
  });

  return (
    <Modal
      open
      title={entity ? t('org.entityEdit') : t('org.entityNew')}
      width={640}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><BankOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">
            {entity ? t('org.leadEntityEditTitle', { name: entity.entityName }) : t('org.leadEntityCreateTitle')}
          </div>
          {entity ? t('org.leadEntityEdit') : t('org.leadEntityCreate')}
        </div>
      </div>
      <Form<EntityForm>
        form={form}
        layout="vertical"
        initialValues={
          entity
            ? {
                entityCode: entity.entityCode,
                entityName: entity.entityName,
                baseCurrency: entity.baseCurrency,
                countryCode: entity.countryCode ?? 'CN',
                status: entity.status as 'ACTIVE' | 'DISABLED',
              }
            : { baseCurrency: 'CNY', countryCode: 'CN', status: 'ACTIVE' }
        }
        onFinish={(values) => save.mutate(values)}
      >
        <div className="nx-modal-section" style={{ marginTop: 14 }}>
          <div className="nx-modal-section-title">{t('org.sectionBasic')}</div>
          <div className="nx-modal-grid">
            <Form.Item label={t('org.entity.code')} name="entityCode" rules={[{ required: true, message: t('org.codeRequired') }]}>
              <Input maxLength={50} disabled={Boolean(entity)} />
            </Form.Item>
            <Form.Item label={t('org.entity.name')} name="entityName" rules={[{ required: true, message: t('org.nameRequired') }]}>
              <Input maxLength={200} />
            </Form.Item>
          </div>
        </div>
        <div className="nx-modal-section">
          <div className="nx-modal-section-title">{t('org.sectionFinance')}</div>
          <div className="nx-modal-grid">
            <Form.Item
              label={t('org.entity.baseCurrency')}
              name="baseCurrency"
              rules={[{ required: true, pattern: /^[A-Z]{3}$/, message: t('org.currencyRule') }]}
              extra={entity ? t('org.currencyLockHint') : undefined}
            >
              <Input maxLength={3} style={{ textTransform: 'uppercase' }} />
            </Form.Item>
            <Form.Item
              label={t('org.entity.countryCode')}
              name="countryCode"
              rules={[{ required: true, pattern: /^[A-Z]{2}$/, message: t('org.countryRule') }]}
            >
              <Input maxLength={2} style={{ textTransform: 'uppercase' }} />
            </Form.Item>
            {entity && (
              <Form.Item label={t('org.column.status')} name="status" rules={[{ required: true }]} style={{ marginBottom: 0 }}>
                <Select
                  options={[
                    { value: 'ACTIVE', label: t('org.statusActive') },
                    { value: 'DISABLED', label: t('org.statusDisabled') },
                  ]}
                />
              </Form.Item>
            )}
          </div>
        </div>
        <div className="nx-modal-actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="primary" loading={save.isPending} onClick={() => form.submit()}>
            {t('common.save')}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

export function OrgTab() {
  const { t } = useI18n();
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const permissions = new Set(me?.user.permissions ?? []);
  const canViewOrg = permissions.has(PERMISSIONS.PLATFORM_ORG_VIEW);
  const canManageOrg = permissions.has(PERMISSIONS.PLATFORM_ORG_MANAGE);
  const canManageEntity = permissions.has(PERMISSIONS.PLATFORM_LEGAL_ENTITY_MANAGE);

  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [unitEditor, setUnitEditor] = useState<OrgUnitItem | null | undefined>(undefined);
  const [entityEditor, setEntityEditor] = useState<LegalEntityItem | null | undefined>(undefined);

  const legalEntities = useQuery({
    queryKey: ['legal-entities'],
    queryFn: orgApi.legalEntities,
    enabled: canViewOrg || canManageEntity,
  });
  const units = useQuery({
    queryKey: ['org-units', page, keyword],
    queryFn: () => orgApi.units({ page, size: 20, keyword }),
    enabled: canViewOrg,
  });
  // 上级组织下拉需要跨页可选，独立于分页列表
  const allUnits = useQuery({
    queryKey: ['org', 'units', 'all'],
    queryFn: () => orgApi.units({ page: 1, size: 200 }),
    enabled: canViewOrg && canManageOrg,
  });

  const entityNameById = new Map((legalEntities.data ?? []).map((e) => [e.id, e.entityName]));

  return (
    <div className="nx-subtabs-wrap">
      <Tabs
        className="nx-subtabs"
        items={[
          ...(canViewOrg ? [{
            key: 'units', label: t('org.unitsTab'), children: (
              <div>
                <div className="nx-page-toolbar">
                  <Input.Search
                    placeholder={t('org.search')}
                    allowClear
                    style={{ width: 260, maxWidth: '100%' }}
                    onSearch={(v) => {
                      setPage(1);
                      setKeyword(v.trim());
                    }}
                  />
                  <div className="nx-toolbar-spacer" />
                  {canManageOrg && (
                    <Button type="primary" icon={<PlusOutlined />} onClick={() => setUnitEditor(null)}>
                      {t('org.new')}
                    </Button>
                  )}
                </div>
                <Table<OrgUnitItem>
                  className="nx-table"
                  size="small"
                  rowKey="id"
                  loading={units.isLoading}
                  dataSource={units.data?.items ?? []}
                  scroll={{ x: 'max-content' }}
                  pagination={{
                    current: page,
                    pageSize: 20,
                    total: units.data?.total ?? 0,
                    showTotal: (n) => t('common.total', { n }),
                    onChange: setPage,
                  }}
                  columns={[
                    { title: t('org.column.code'), dataIndex: 'orgCode', width: 140 },
                    { title: t('org.column.name'), dataIndex: 'orgName' },
                    { title: t('org.column.type'), dataIndex: 'orgType', width: 100, render: (v: OrgType) => <Tag>{ORG_TYPE_LABEL[v] ?? v}</Tag> },
                    { title: t('org.column.legalEntity'), dataIndex: 'legalEntityId', width: 200, render: (id: string | null) => (id ? (entityNameById.get(id) ?? id) : '—') },
                    { title: t('org.column.status'), dataIndex: 'status', width: 90, render: (s: string) => <Tag color={s === 'ACTIVE' ? 'success' : 'default'}>{t(s === 'ACTIVE' ? 'org.statusActive' : 'org.statusDisabled')}</Tag> },
                    ...(canManageOrg ? [{ title: t('common.actions'), width: 90, render: (_: unknown, record: OrgUnitItem) => (
                      <Button type="link" size="small" onClick={() => setUnitEditor(record)}>{t('org.edit')}</Button>
                    ) }] : []),
                  ]}
                />
              </div>
            ),
          }] : []),
          ...(canViewOrg || canManageEntity ? [{
            key: 'entities', label: t('org.legalEntities'), children: (
        <Table<LegalEntityItem>
          className="nx-table"
          size="small"
          rowKey="id"
          title={() => (
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <div>
                <span style={{ fontWeight: 500 }}>{t('org.legalEntities')}</span>
                <div style={{ fontSize: 12, color: '#64748B', fontWeight: 400 }}>{t('org.legalBooksHint')}</div>
              </div>
              <div style={{ flex: 1 }} />
              {canManageEntity && (
                <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => setEntityEditor(null)}>
                  {t('org.entityNew')}
                </Button>
              )}
            </div>
          )}
          loading={legalEntities.isLoading}
          dataSource={legalEntities.data ?? []}
          pagination={false}
          scroll={{ x: 'max-content' }}
          columns={[
            { title: t('org.entity.code'), dataIndex: 'entityCode', width: 140 },
            { title: t('org.entity.name'), dataIndex: 'entityName' },
            { title: t('org.entity.baseCurrency'), dataIndex: 'baseCurrency', width: 100 },
            { title: t('org.entity.countryCode'), dataIndex: 'countryCode', width: 100, render: (v?: string) => v ?? '—' },
            {
              title: t('org.column.status'),
              dataIndex: 'status',
              width: 90,
              render: (s: string) => <Tag color={s === 'ACTIVE' ? 'success' : 'default'}>{t(s === 'ACTIVE' ? 'org.statusActive' : 'org.statusDisabled')}</Tag>,
            },
            ...(canManageEntity ? [{
              title: t('common.actions'),
              width: 90,
              render: (_: unknown, record: LegalEntityItem) => (
                <Button type="link" size="small" onClick={() => setEntityEditor(record)}>
                  {t('org.edit')}
                </Button>
              ),
            }] : []),
          ]}
        />
          )
          }] : []),
        ]}
      />

      {unitEditor !== undefined && (
        <UnitModal
          unit={unitEditor}
          parentOptions={allUnits.data?.items ?? units.data?.items ?? []}
          entityOptions={legalEntities.data ?? []}
          onClose={() => setUnitEditor(undefined)}
        />
      )}
      {entityEditor !== undefined && (
        <LegalEntityModal entity={entityEditor} onClose={() => setEntityEditor(undefined)} />
      )}
    </div>
  );
}
