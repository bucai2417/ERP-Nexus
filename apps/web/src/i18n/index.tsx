import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type Locale = 'zh-CN' | 'en-US';

const STORAGE_KEY = 'nx_locale';

const zh: Record<string, string> = {
  'brand.sub': '现代简约版',
  'nav.group.workbench': '工作台',
  'nav.group.business': '业务管理',
  'nav.group.finance': '财务分析',
  'nav.group.ext': '扩展业务',
  'nav.group.system': '系统',
  'nav.dashboard': '经营驾驶舱',
  'nav.alerts': '预警中心',
  'nav.automation': '自动化中心',
  'nav.workflow': '审批中心',
  'nav.ai': '智能助手',
  'nav.masterdata': '主数据中心',
  'nav.portal': '供应链门户',
  'nav.salesRoot': '销售与 CRM',
  'nav.salesOrders': '销售订单',
  'nav.crmLeads': '线索管理',
  'nav.crmOpportunities': '商机管理',
  'nav.crmActivities': '客户活动',
  'nav.supplyRoot': '采购与库存',
  'nav.purchaseOrders': '采购订单',
  'nav.inventory': '库存管理',
  'nav.finance': '财务管理',
  'nav.funds': '资金管理',
  'nav.expense': '费用报销',
  'nav.reports': '报表中心',
  'nav.extBiz': '商务与项目',
  'nav.contracts': '合同管理',
  'nav.projects': '项目管理',
  'nav.budgets': '预算管理',
  'nav.extMfg': '生产与质量',
  'nav.boms': 'BOM 物料清单',
  'nav.productionOrders': '生产工单',
  'nav.quality': '质量检验',
  'nav.extHr': '人力与资产',
  'nav.hr': '人力资源',
  'nav.assets': '固定资产',
  'nav.extCommerce': '零售与电商',
  'nav.retail': '零售门店',
  'nav.ecommerce': '电商订单',
  'nav.settings': '系统设置',
  'nav.data': '数据管理',
  'nav.attachments': '附件中心',
  'header.workspace': '工作台',
  'header.search': '搜索',
  'header.askAi': '问 AI',
  'header.mfa': '账号安全（两步验证）',
  'header.logout': '退出登录',
  'header.notifications': '通知',
  'login.platform': 'INTELLIGENT ENTERPRISE PLATFORM',
  'login.headline1': '让经营更简单，',
  'login.headline2': '让决策更清晰。',
  'login.desc': '从主数据、订单、库存、审批到收付款与智能问答，一套统一、可信、现代化的企业经营管理平台。',
  'login.tag1': '主数据统一',
  'login.tag2': '审批可追溯',
  'login.tag3': '库存实时',
  'login.tag4': 'AI 助手',
  'login.welcome': '欢迎回来',
  'login.subtitle': '请使用您的企业账号登录',
  'login.username': '用户名',
  'login.password': '密码',
  'login.passwordPlaceholder': '至少 8 位',
  'login.totp': '动态验证码',
  'login.totpPlaceholder': '身份验证器中的 6 位数字',
  'login.submit': '登录',
  'login.demo': '演示账号：admin / Admin@123456（seed 数据，生产环境务必修改）',
  'login.error': '登录失败，请稍后重试',
  'password.title': '修改密码',
  'password.required': '请先修改初始密码，完成后才能使用业务功能。',
  'password.notice': '修改成功后所有旧会话失效，请使用新密码重新登录。',
  'password.current': '当前密码',
  'password.currentRequired': '请输入当前密码',
  'password.new': '新密码',
  'password.length': '新密码须为 8–128 位',
  'password.different': '新密码不能与当前密码相同',
  'password.confirm': '确认新密码',
  'password.confirmRequired': '请再次输入新密码',
  'password.mismatch': '两次新密码不一致',
  'password.cancel': '取消',
  'password.submit': '保存并重新登录',
  'password.changed': '密码已修改，请重新登录',
  'password.failed': '操作失败，请稍后重试',
};

const en: Record<string, string> = {
  'brand.sub': 'Modern Edition',
  'nav.group.workbench': 'Workspace',
  'nav.group.business': 'Business',
  'nav.group.finance': 'Finance',
  'nav.group.ext': 'Extended',
  'nav.group.system': 'System',
  'nav.dashboard': 'Command Center',
  'nav.alerts': 'Alerts',
  'nav.automation': 'Automation',
  'nav.workflow': 'Approvals',
  'nav.ai': 'AI Assistant',
  'nav.masterdata': 'Master Data',
  'nav.portal': 'Supplier Portal',
  'nav.salesRoot': 'Sales & CRM',
  'nav.salesOrders': 'Sales Orders',
  'nav.crmLeads': 'Leads',
  'nav.crmOpportunities': 'Opportunities',
  'nav.crmActivities': 'Activities',
  'nav.supplyRoot': 'Procurement & Stock',
  'nav.purchaseOrders': 'Purchase Orders',
  'nav.inventory': 'Inventory',
  'nav.finance': 'Finance',
  'nav.funds': 'Treasury',
  'nav.expense': 'Expenses',
  'nav.reports': 'Reports',
  'nav.extBiz': 'Business & Projects',
  'nav.contracts': 'Contracts',
  'nav.projects': 'Projects',
  'nav.budgets': 'Budgets',
  'nav.extMfg': 'Manufacturing & Quality',
  'nav.boms': 'BOM',
  'nav.productionOrders': 'Production Orders',
  'nav.quality': 'Quality',
  'nav.extHr': 'People & Assets',
  'nav.hr': 'HR',
  'nav.assets': 'Fixed Assets',
  'nav.extCommerce': 'Retail & E-commerce',
  'nav.retail': 'Stores',
  'nav.ecommerce': 'E-commerce Orders',
  'nav.settings': 'Settings',
  'nav.data': 'Data',
  'nav.attachments': 'Attachments',
  'header.workspace': 'Workspace',
  'header.search': 'Search',
  'header.askAi': 'Ask AI',
  'header.mfa': 'Account security (2FA)',
  'header.logout': 'Sign out',
  'header.notifications': 'Notifications',
  'login.platform': 'INTELLIGENT ENTERPRISE PLATFORM',
  'login.headline1': 'Simpler operations,',
  'login.headline2': 'clearer decisions.',
  'login.desc': 'One unified, trustworthy and modern platform for master data, orders, inventory, approvals, payments and AI Q&A.',
  'login.tag1': 'Unified master data',
  'login.tag2': 'Traceable approvals',
  'login.tag3': 'Real-time inventory',
  'login.tag4': 'AI assistant',
  'login.welcome': 'Welcome back',
  'login.subtitle': 'Sign in with your enterprise account',
  'login.username': 'Username',
  'login.password': 'Password',
  'login.passwordPlaceholder': 'At least 8 characters',
  'login.totp': 'Verification code',
  'login.totpPlaceholder': '6-digit code from your authenticator',
  'login.submit': 'Sign in',
  'login.demo': 'Demo account: admin / Admin@123456 (seeded; change it in production)',
  'login.error': 'Sign in failed, please try again later',
  'password.title': 'Change password',
  'password.required': 'Change your initial password before using business features.',
  'password.notice': 'All previous sessions expire after this change. Sign in with your new password.',
  'password.current': 'Current password',
  'password.currentRequired': 'Enter your current password',
  'password.new': 'New password',
  'password.length': 'Use 8–128 characters',
  'password.different': 'The new password must differ from the current password',
  'password.confirm': 'Confirm new password',
  'password.confirmRequired': 'Enter the new password again',
  'password.mismatch': 'The new passwords do not match',
  'password.cancel': 'Cancel',
  'password.submit': 'Save and sign in again',
  'password.changed': 'Password changed. Sign in again.',
  'password.failed': 'Operation failed. Try again later.',
};

const DICTS: Record<Locale, Record<string, string>> = { 'zh-CN': zh, 'en-US': en };

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh-CN',
  setLocale: () => undefined,
  t: (key) => key,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'en-US' ? 'en-US' : 'zh-CN';
  });
  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    localStorage.setItem(STORAGE_KEY, next);
  }, []);
  const t = useCallback(
    (key: string) => DICTS[locale][key] ?? zh[key] ?? key,
    [locale],
  );
  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
