# NEXUS ERP

现代化智能 ERP 系统。规格基线见 `NEXUS_ERP_MASTER_SPEC.md`（V1.1），设计系统见 `DESIGN.md`，UI 概念图见 `design/`。

## 技术栈

- **前端**：React 19 + TypeScript + Vite + Ant Design 5 + TanStack Query + React Router 7
- **后端**：Node.js + NestJS 11（Fastify）+ Drizzle ORM + PostgreSQL 17
- **AI 助手**：LangChain（`@langchain/core` + `@langchain/openai`），默认本地查询模式，按租户显式启用模型
- **数据库**：生产/私有化用 PostgreSQL（`docker-compose.yml` 提供 PG/Redis）；本地无 Docker 时自动回退 **PGlite**（WASM PostgreSQL，数据存 `apps/api/.data/pglite`，无需安装）
- **会话**：默认内存存储（开发）；生产设置 `SESSION_DRIVER=redis`

## 快速开始

```bash
pnpm install

# 一键构建并启动（单端口：前端 + API 都在 http://localhost:3001）
pnpm start
```

首次启动会自动执行幂等迁移与基础数据初始化（权限点 / DEMO 租户 / admin 管理员），无需手工建表。`pnpm start` 不设置 `DATABASE_URL` 时使用本地持久化 **PGlite**（`apps/api/.data/pglite`），可立即登录使用；管理员可在「初始化向导 → 运行模式与数据库」或「系统设置 → 运维中心 → 数据库管理」配置正式 PostgreSQL 并重启生效。

开发模式（可选，Vite 热更新，5173 代理 /api 到 3001）：

```bash
pnpm dev:api   # 或直接 pnpm start 后用产物
pnpm dev:web
```

> Vite 通过 alias 直接读取 `packages/shared/src/index.ts`，不再依赖运行中可能过期的共享包预构建缓存。

### 数据库配置方式（按分发形态）

| 形态 | 配置方式 | 首次使用 |
|---|---|---|
| 本机零配置（`pnpm start` / `pnpm dev:api`） | 不设 `DATABASE_URL` → 本地 PGlite 持久化库（`PGLITE_DIR` 可改目录）；设置 `DATABASE_URL` 或写入 `apps/api/.env` → PostgreSQL | 启动自动迁移+种子，直接登录；不弹阻断式配置页，继续使用即隐式选择本地库 |
| Docker 生产 compose | `docker-compose.production.yml` 通过 `*_FILE` secrets 注入 `DATABASE_URL` / `REDIS_URL` / `NEXUS_SECRET_KEY` | `bootstrap` 服务先迁移、种子并创建非 owner 应用账号，`api` 等待其完成；不允许跳过 |
| 单端口打包镜像（`Dockerfile`，3001 同时供 web/api） | 同上；离线演示可零配置用 PGlite，正式使用通过 `-e DATABASE_URL` 或 `--secret` 挂载 | 无独立安装器；生产受 `assertProductionSettings` 强校验，必须 PostgreSQL + Redis + HTTPS + ≥32 位密钥 |

> PGlite 是本地磁盘持久化的 WASM PostgreSQL 开发库，**不是临时内存库**；单连接、无 `pg_stat_activity`、不可多实例，生产不可用。生产环境不允许回退或跳过数据库配置。

数据库维护命令（schema 变更后或手工运维）：

```bash
pnpm db:generate   # 生成迁移（RLS 迁移为手写文件）
pnpm db:migrate    # 仅执行迁移
pnpm db:seed       # 幂等：权限点 / 演示租户 / 管理员
```

测试：

```bash
pnpm test          # shared 3 项 + API 190 项（隔离 / 工作流 / 委托 / 超时转办 / 主数据与导入 / 订单 / 库存与批次成本 / 财务 / 总账 / 履约 / 退货 / 费用 / 设置与角色权限 / 数据范围与管理员绕过 / 数据管理与数据源 / 通知与消息通道 / 扩展模块 / CRM / 预警 / 智能预警 / 资金 / 税务 / MRP / 门户 / AI / 变更历史 / 打印 / 附件 / 调度 / 批次追溯 / MFA / 自定义字段 / 报表订阅 / 备份恢复 / 第三方集成 / 业务自动化 / 全局搜索与经营简报）
```

OpenAPI 文档与类型化客户端：

```bash
pnpm openapi:generate   # 生成根目录 openapi.json（内存库，不触碰真实数据）
pnpm openapi:sync       # 生成 apps/web/src/services/generated/{openapi.ts,api-paths.ts}
# 运行后在线文档：http://localhost:3001/api/docs
```

演示账号：`admin / Admin@123456`（seed 数据，生产环境务必修改）。

## 环境变量

复制 `.env.example` 为 `.env`（可选，均有默认值）：

| 变量 | 说明 |
|---|---|
| `PORT` | API 端口，默认 3001 |
| `NEXUS_PUBLIC_ORIGIN` | 生产唯一 HTTPS 来源（协议+域名+可选端口，不含路径）；开发默认允许本机 3001/5173 |
| `NEXUS_TRUST_PROXY` | 逗号分隔的可信代理 IP/CIDR，默认不信任；禁止通配符、true 或全网范围 |
| `DATABASE_URL_FILE / REDIS_URL_FILE / NEXUS_ADMIN_PASSWORD_FILE` | 只读挂载的密钥文件；未提供对应环境变量时读取，避免秘密写入镜像 |
| `DATABASE_URL` | PostgreSQL 连接串；留空用 PGlite |
| `PGLITE_DIR` | PGlite 数据目录（相对 `apps/api`），默认 `.data/pglite`；可用于独立验收库 |
| `SESSION_DRIVER` | `memory`（默认）/ `redis` |
| `REDIS_URL` | Redis 连接串（`SESSION_DRIVER=redis` 时必填） |
| `SESSION_TTL_HOURS` | 会话有效期，默认 12 |
| `NEXUS_ADMIN_PASSWORD` | 首次创建生产管理员时必须提供的初始密码（8–128 位，不得为演示默认值）；不覆盖已有密码 |
| `NEXUS_LOGIN_MAX_ATTEMPTS` | 账号连续失败上限，默认 5；计数与锁定存储在数据库 |
| `NEXUS_LOGIN_LOCK_MINUTES` | 达到失败上限后的锁定时长，默认 15 分钟 |
| `NEXUS_LOGIN_IP_MAX_ATTEMPTS` | 同 IP 在窗口内的登录尝试上限，默认 30（包括参数错误）；改密请求同样受限 |
| `NEXUS_LOGIN_IP_WINDOW_SECONDS` | IP 限流窗口，默认 300 秒；Redis 会话模式下采用 Redis 原子共享计数 |
| `NEXUS_AI_BASE_URL` | 兼容 OpenAI Chat Completions 的 HTTPS 根地址（或本机 http） |
| `NEXUS_AI_MODEL` | 支持工具调用的模型名 |
| `NEXUS_AI_KEY` | 模型 API Key，仅服务端读取 |
| `NEXUS_UPLOAD_DIR` | 附件本地存储目录，默认 `apps/api/.data/uploads`（单文件 ≤ 5MB） |
| `NEXUS_BACKUP_DIR` | 数据备份文件目录，默认 `apps/api/.data/backups` |
| `NEXUS_SECRET_KEY` | 第三方集成凭据加密密钥材料（AES-256-GCM）；留空则使用 `NEXUS_SECRET_KEY_FILE` 或自动生成 `.data/secret.key` |
| `NEXUS_SECRET_KEY_FILE` | 密钥文件路径（默认 `apps/api/.data/secret.key`） |
| `NEXUS_SCHEDULER_TICK_MS` | 作业调度中心 tick 间隔（毫秒），默认 60000，`0` 关闭；`NEXUS_ESCALATION_INTERVAL_MS` 仍可覆盖超时转办周期 |

## 目录

```
apps/api          NestJS 后端（db/schema 按域分文件，modules 按域分目录）
apps/web          React 前端（pages / layouts / theme / services / services/generated）
packages/shared   前后端共享：zod schema、状态枚举、权限点、错误码、agent 契约
migrations        Drizzle 迁移（apps/api/migrations）
design/           UI 概念图（生图参考稿）
scripts/          OpenAPI 同步等脚本
```

### 模块边界与扩展约定

- `apps/api/src/common/` 只放无业务状态的横切能力：鉴权与租户守卫、CSRF/安全响应头、SSRF 出站、密钥加密、SMTP 客户端、幂等、分页与游标、i18n、文件存储、Token 限流、日志与可观测性。业务规则不落在此层。
- `apps/api/src/modules/<业务域>/` 按业务域组织 controller / service / module 三件套：sales、purchase、inventory、finance、manufacturing(planning)、attachments、notifications(platform)、identity、ai 等。新增功能优先归入已有业务域；`platform` 为 `@Global()` 平台底座（审计、通知、Outbox、运维、Token、数据库管理），仅放跨租户平台能力。
- 历史批次目录（`gap-closure-2`、`finance-depth`、`extended`、`platform-extras`）保留原路径以免破坏现有引用；新增端点不继续按批次建目录，按业务域归位。
- 契约单一来源：`apps/api/src/openapi-contracts.ts` 的 `describeContracts()` 校验所有路由，`test/openapi-contract-drift.test.ts` 防止新增路由漏登记；修改路由后运行 `pnpm openapi:generate && pnpm openapi:sync`。后端派生类型集中在 `apps/web/src/services/api.ts`，`generated/` 仅保存 OpenAPI 生成产物，不手写接口。
- 所有新表必须启用 RLS 且查询显式带 `tenant_id`；写操作需 `@RequirePermissions` + 幂等 + 审计；凭据统一经 `common/secret-box.ts` 加密，出站请求统一经 `common/safe-outbound.ts`。

## AI 助手安全边界

- 默认 **本地查询模式**，不调用任何外部模型；`/ai` 页「模型分析」开关仅在服务端完成配置的租户可用。
- 本地与模型模式共用同一套工具注册表和权限判定：每个工具都重新执行租户、成员、法人范围与业务权限校验。
- 模型模式只把脱敏后的问题、授权指标的聚合结果发给模型（不发送订单明细、往来单位、邮箱、手机号、资金账号等）；模型只能请求已注册的白名单工具，未知/超预算工具调用会中止并降级到本地结果。
- 高风险操作（付款、过账、库存调整、提权、自动审批等）直接提示需在业务模块处理，助手不执行任何写动作。
- 写操作仅限「订单草稿」预览：先生成待确认单（15 分钟有效），用户确认时重新校验主数据、价格、权限并锁定确认单，确认后只生成 **草稿** 订单，仍需在订单页手动提交审批；重复确认幂等返回同一张草稿。
- 对话、工具读取、确认/取消均写审计事件；按 `app.tenant_id` + `app.user_id` 双层 RLS 隔离个人会话。

## 当前状态

### Phase A — 平台基础（已完成）

- [x] Monorepo 工程骨架、共享类型包、单测
- [x] **单端口部署**：API 托管前端构建产物 + SPA fallback，统一 `http://localhost:3001`
- [x] 数据库基线表 + RLS 租户策略迁移；认证闭环（argon2id + Session Cookie + `/auth/me`）
- [x] 权限守卫 `@RequirePermissions` + 租户事务 `withTenant`；组织/用户 CRUD；跨租户测试
- [x] Outbox worker 轮询投递审计事件；前端登录、驾驶舱、系统设置三 Tab

### Phase B — 工作流引擎与审批待办（已完成）

- [x] 工作流 8 张表 + RLS；流程定义版本化发布、或签 / 会签、条件路由 DSL、驳回、撤回、时间线
- [x] 待我审批 / summary / 审批中心页面（待我审批 / 我发起的 / 流程定义）
- [x] 订单提交与审批**同事务**关联（订单行锁），审批结果回写订单状态；订单类审批与服务端权限联动、禁止自审

### Phase C — 主数据与核心业务（已完成）

- [x] 主数据中心：客户 / 供应商 / 物料（分页搜索、启停、银行账号脱敏、审计不含敏感字段）
- [x] 销售订单：明细行、服务端 Decimal 重算金额税额、`SO-YYYYMM-NNNN` 编号、提交审批、批准/完成/取消
- [x] 采购订单：同构 `PO-` 编号与服务端重算，提交审批流程
- [x] 库存：仓库、库存余额、库存流水；入库/出库原子条件扣减（不得动用预留）、`Idempotency-Key` 幂等、分单位汇总
- [x] 驾驶舱：本月销售额（已批准/完成订单）、最近销售订单、待审批单据、待我审批实时联动

### Phase D — AI 智能中心（已完成）

- [x] LangChain 工具调用 Agent（可选模型），本地确定性查询引擎兜底
- [x] `/ai` 智能助手页：最近会话、快捷问数、指标卡片与出处、待确认订单草稿
- [x] OpenAPI：`/api/docs`、`openapi.json`、`openapi-typescript` 生成的类型 + `openapi-fetch` 强类型客户端

### Phase E — 财务、报表与界面改版（已完成）

- [x] 财务：`finance_payment` 表 + 收付款登记（RC/PM 编号、超额与方向校验、单据行锁、审计）
- [x] 应收/应付台账由已批准/完成订单派生，实时计算已结、未结与结算状态；汇总回款率
- [x] `/finance` 财务页：应收台账 / 应付台账 / 收付款记录 + 登记收款/付款弹窗
- [x] `/reports` 报表中心：近 6 个月销售/采购柱状图、订单状态分布、库存概览
- [x] **现代简约 UI 改版**：浅色白色侧栏、淡色图标 KPI 卡、渐变柱图、柔和阴影与圆角、全新登录页；驾驶舱全指标接入真实数据（销售额/回款率/待审批/库存预警/最近订单/库存提醒）

### Phase F — 业务闭环深化与系统治理（已完成）

- [x] **采购收货 / 销售发货 → 库存联动**：`goods_receipt` / `delivery_order` 及明细表；支持部分收货/发货、超收/超发拦截、订单自动完成；收货入库存、发货扣可用库存（含预留校验），同一事务行锁；订单详情显示已收/已发与未完成数量；`GET/POST /purchase/orders/:id/receipts`、`GET/POST /sales/orders/:id/deliveries`
- [x] **费用报销**：`expense_claim` / `expense_claim_line`；服务端合计与 `EC-` 编号；提交接工作流（业务类型 `EXPENSE_CLAIM`），审批/驳回/撤回回写；`/expense` 页面（新建、明细、提交、撤回、取消）；权限 `expense:claim:view/manage`
- [x] **角色权限配置**：权限点分组查询、角色权限读取/保存（内置角色保护）、新建角色；`/settings` 角色权限页支持勾选分组配置
- [x] **审计日志查询**：`GET /audit/events`（按租户、关键字、分页）；`/settings` 新增「审计日志」页签，展开查看事件 payload
- [x] 权限点新增 `sales:delivery:manage`、`purchase:receipt:manage`、`expense:claim:view/manage`；OpenAPI 61 paths
- [x] 迁移 0015（6 张新表 + RLS）；设备独立 `PGLITE_DIR` 可用于验收库

### Phase G — 总账、发票、库存作业、通知与扩展业务模块（已完成）

- [x] 总账：`ledger_account` / `journal_entry` / `journal_line`；默认科目初始化；销售发货、采购收货、收付款**自动生成凭证**（借贷平衡校验）；手工凭证；科目余额表；`/finance` 新增 记账凭证 / 科目余额 页签
- [x] 发票：`invoice`；按订单开票（金额取服务端订单）、重复开票 409、作废、重新开具；`/finance` 发票页签
- [x] 库存调拨 / 盘点：`stock_transfer` / `stock_count` 及明细；同事务调出/调入、盘点差异自动盘盈盘亏；`/inventory` 调拨/盘点弹窗
- [x] 通知中心：`notification`；审批派单/审批结果自动通知；顶部铃铛未读数、列表、单条/全部已读
- [x] 扩展业务域（真实数据表 + 权限 + 审计 + 通用 CRUD 页面）：合同管理、项目管理、预算管理、质量检验、固定资产、人力资源、BOM、生产工单、零售门店、电商订单；侧栏「扩展业务」子菜单
- [x] 权限点：`finance:ledger:*`、`finance:invoice:*`、`contract/project/budget/quality/asset/hr/manufacturing/retail/ecommerce` 的 `:view/:manage`；迁移 0016/0017（19 张新表 + RLS）；OpenAPI 75 paths
- [x] 测试 69 项 API（新增 ledger 4 / notifications 1 / extended 4）

### Phase H — CRM、经营预警与审批委托（已完成）

- [x] CRM：`crm_lead` / `crm_opportunity` / `crm_activity` 表（迁移 0018 + RLS）；线索转化客户（同一事务生成客户主数据、回写转化链与状态、编码冲突 / 重复转化拦截、审计 `crm.lead.convert`）；`/crm/leads`、`/crm/opportunities`、`/crm/activities` 页面，线索列表支持「转化客户」
- [x] 预警中心：`GET /alerts` 跨模块聚合六类预警（库存低水位、合同到期、预算超支、审批超时、应收逾期、供应商风险）并按严重级别排序；权限 `alert:view`；`/alerts` 页面（级别卡片筛选、类型筛选、刷新）；驾驶舱「风险预警」卡片接入最新预警
- [x] 工作流委托：委托创建 / 列表 / 撤销 API 与「审批委托」弹窗；生效期内受托人待办显示「代 XX 审批」并可代审（任务处理人归属不变，审计记录 `delegatedFrom`）；审批中心计数含受托待办；同时间段重叠委托 409
- [x] 权限点：`crm:view/manage`、`alert:view`；OpenAPI 79 paths；测试 79 项 API（新增 crm 4 / alerts 2 / workflow-delegation 4）

### Phase I — 销售退货与采购退货闭环（已完成）

- [x] 退货表：`sales_return` / `sales_return_line` / `purchase_return` / `purchase_return_line`（迁移 0019 + RLS）；单据编号 `SR-` / `PRT-`
- [x] 退货规则：仅已批准/已完成订单可退；累计可退数量 = 已发（收）− 已退，超退拦截；订单行返回 `returnedQty`（已退数量）
- [x] 库存与总账联动：销售退货回补库存（`SALES_RETURN` 流水入）、采购退货扣减库存（`PURCHASE_RETURN` 流水出）；同一事务生成红字冲减凭证（销退：借 6001/2221 贷 1122；采退：借 2202 贷 1405/2221）
- [x] `GET/POST /sales/orders/:id/returns`、`GET/POST /purchase/orders/:id/returns`；订单详情新增「已退」列、「销售退货 / 采购退货」弹窗与退货记录表
- [x] OpenAPI 81 paths；测试 82 项 API（新增 returns 3）

### Phase J — 资金管理、批次成本、税务、供应链门户与体验深化（已完成）

- [x] **资金管理（M11）**：`bank_account` / `fund_transfer` / `bank_statement_line` / `exchange_rate`（迁移 0020 + RLS）；账户余额 = 期初 + 收款 − 付款 + 转入 − 转出；内部转账（`FT-` 编号、余额/币种校验）；银行流水导入（CSV 行解析 → 自动匹配：方向一致 / 金额相等 / 日期 ±7 天 / 账户一致或未指定，重复流水号跳过）与手工匹配；资金汇总、近 6 个月现金流与预计结余；收付款登记可选资金账户；`/funds` 页面（账户 / 内部转账 / 银行流水 / 汇率维护）；权限 `funds:view/manage`
- [x] **汇率维护**：`exchange_rate` 按币种 + 生效日期覆盖更新（本位币拦截），`/funds` 汇率页签展示最新参考汇率
- [x] **审批超时自动转办**：`POST /workflow/escalations/run` + 每 10 分钟定时扫描（`NEXUS_ESCALATION_INTERVAL_MS` 可调）；有生效委托 → 提醒受托人；或签节点 → 自动转交给其他有权限成员（标记 `TRANSFER`，受让人可审批）；其余 → 超时提醒；幂等不重复处理；审批中心「超时转办」按钮
- [x] **批次 / 序列号与保质期**：`inventory_batch` 表 + `inventory_transaction.batch_no`（迁移 0021 + RLS）；追踪方式为批次/序列号的物料出入库必须填写批次号、批次不足拦截、入库累计批次与有效期；`GET /inventory/batches` 与 `/inventory` 批次管理页签；批次临期/过期进入预警中心（`BATCH_EXPIRING`）
- [x] **成本核算**：`GET /inventory/valuation` 移动加权平均存货估值（按流水顺序滚动计算平均成本与结存价值）；`/inventory` 成本核算页签
- [x] **期初建账**：`POST /inventory/opening`（仅当仓库+物料无库存流水时允许录入，`OPENING` 业务类型）；`/inventory`「期初建账」弹窗
- [x] **主数据批量导入**：`POST /masterdata/import/:kind`（客户 / 供应商 / 物料，逐条 zod 校验，重复编码跳过并返回错误清单）；主数据页各 Tab「批量导入」弹窗
- [x] **税务测算**：`GET /reports/tax` 销项 / 进项 / 应纳或留抵 + 月度明细（仅已开具发票）；报表中心「税务测算」卡片
- [x] **MRP 供需平衡**：`GET /manufacturing/mrp` 需求（未发销售订单）vs 供给（可用库存 + 采购在途），输出缺口与建议采购量；报表中心「MRP 供需平衡」卡片
- [x] **供应链协同（M19）**：`portal_token` / `portal_record`（迁移 0023 + RLS）；`/portal` 授权管理页（生成受限门户链接、有效期、撤销）；公开门户 `/portal/:token`（供应商确认采购订单并通知创建人、对账确认、质量反馈；仅能访问所属主体单据）；权限 `portal:view/manage`
- [x] **消息通道**：`notification_channel` / `notification_dispatch`（迁移 0022 + RLS）；支持企业微信群机器人 / 钉钉群机器人（加签）/ 通用 Webhook；通知生成时入外发队列，5 秒轮询投递、失败重试 3 次；系统设置「消息通道」页签（保存配置、发送测试）；权限 `notification:channel:manage`
- [x] **PWA**：`manifest.webmanifest`、`icon.svg`、`sw.js`（App Shell 缓存与离线回退），生产环境注册 Service Worker
- [x] **导航与权限视图深化**：侧边栏同类功能子菜单折叠（销售与 CRM / 采购与库存 / 商务与项目 / 生产与质量 / 人力与资产 / 零售与电商），按当前路由自动展开、菜单区域独立滚动，避免溢出；菜单项按权限码显隐（受限账号仅看到有权限的模块）
- [x] **角色权限管理完善**：角色重命名（`PATCH identity/roles/:id`）与删除（`DELETE identity/roles/:id`，系统内置或已分配用户的角色受保护）；角色列表返回用户数；权限配置弹窗按模块分组、支持模块全选与全局全选 / 清空；用户保护（不能修改当前登录账号的角色、至少保留一名启用状态的 ADMIN 管理员）；`GET identity/roles` 允许用户管理或角色管理权限访问
- [x] 权限点：`funds:view/manage`、`notification:channel:manage`、`portal:view/manage`；OpenAPI 105 paths；测试 105 项 API（新增 funds 5 / escalation 3 / inventory-batch 3 / planning-tax 2 / channel-import 4 / portal 4 / 角色权限 2）

### Phase K — 权限入口一致化、部门数据权限与数据管理（已完成）

- [x] **管理员不受限兜底**：`resolvePermissions` 对 `ADMIN` 角色直接返回 `permission` 表全部权限（不依赖 `role_permission` 显式授权）；`/auth/me` 增加 `orgUnitId`；前端新增统一 `usePermissions`（`can/canAny/isAdmin`）
- [x] **前端权限显隐统一**：Dashboard 按权限启用查询与渲染卡片（受限用户不再产生 403 请求）；AlertsPage 增加页面级 403；FinancePage 按 `finance:payment:view` / `finance:ledger:view` / `finance:invoice:view` 动态构建页签（仅总账或发票权限的用户不再整页 403）；LedgerPanels 各自 403 兜底；ExpensePage / FinancePage 无权限按钮不再显示（替代 disabled）；顶栏「问 AI」按钮与菜单 `/ai` 按 `ai:assistant:use` 显隐；ReportsPage 的 MRP 卡片无 `manufacturing:view` 时隐藏
- [x] **部门权限 / 数据范围**：`user_tenant_membership.org_unit_id` 归属部门（迁移 0024）；`role.scope_type` 启用数据范围 `ALL` / `DEPT_AND_SUB` / `DEPT` / `SELF`（历史 `TENANT` 迁移为 `ALL`）；`resolveDataScope` 经 `org_unit` 递归 CTE 计算部门闭包，`createdByScopeCondition` / `canAccessOwner` 统一注入条件；**销售订单、采购订单、费用报销**的列表与详情强制按数据范围过滤（无部门时回退仅本人；越权详情 404；ADMIN / ALL 不受限）；用户管理新增「部门」列与选择、角色管理新增「数据范围」列与配置
- [x] **数据管理模块 `modules/data`**：`GET /data/overview` 实体计数；`GET /data/export/:entity` CSV 导出（客户/供应商/物料/销售订单/采购订单/库存余额/记账凭证白名单，需实体查看权限 + `data:export`，销售/采购订单遵循数据范围，UTF-8 BOM、CSV 转义、审计 `data.export`）；`data_source` / `data_source_run`（迁移 0024 + RLS）：数据源 CRUD（REST JSON / CSV URL，认证令牌保存后不回显）、测试连接、同步导入（复用主数据导入校验）、运行日志，令牌不出现在接口与审计中，8 秒超时 / 2MB 响应上限
- [x] **数据管理页面 `/data`**：概览计数卡片 + 导出中心（按权限显隐实体与按钮）+ 数据源对接页签（新建/编辑/测试连接/同步导入/运行日志）；侧栏「系统」组新增「数据管理」入口
- [x] 权限点：`data:view/export/manage`；OpenAPI 112 paths；测试 117 项 API（新增 data-scope 5 / data 7，settings 3→5 含角色改删与管理员保护）

### Phase L — 平台能力补齐：打印、附件、变更历史、调度、批次追溯与 MFA（已完成）

- [x] **字段级变更历史**：`field_change_log`（迁移 0025 + RLS）；主数据（客户/供应商/物料）更新按字段记录新旧值（仅记录实际变化，供应商银行账号脱敏比对）；销售/采购订单与费用报销的状态流转（含审批通过/驳回/撤回回写）写入变更；`GET /audit/changes?entityType=&entityId=`（审计查看权限或对应实体查看权限）；订单/报销详情展示「变更历史」
- [x] **打印中心**：`print_template` / `print_record`（迁移 0025 + RLS）；系统内置四类单据默认模板（销售订单 / 采购订单 / 费用报销单 / 记账凭证），JSON 模板（标题、抬头字段、明细列循环、页脚字段）+ 自定义模板 CRUD；`GET /print/render/{entity}/{id}` 服务端组装变量与明细（遵循数据范围）；`POST /print/records` 写打印记录与审计 `print.record`；单据详情「打印」→ 预览弹窗（可选模板，打印写入审计）；`/settings` 新增「打印模板」页签（权限 `print:manage`）
- [x] **附件管理**：`file_attachment`（迁移 0025 + RLS）+ 本地存储（`NEXUS_UPLOAD_DIR`，默认 `apps/api/.data/uploads`，JSON Base64 上传、单文件 ≤ 5MB）；`GET /attachments?entityType=&entityId=`、`POST /attachments`、`GET /attachments/:id/download`（原始字节 + Content-Disposition）、`DELETE /attachments/:id`；查看遵循单据查看权限，上传/删除需 `attachment:manage`；审计 `attachment.upload/delete`；订单 / 报销详情内嵌附件面板
- [x] **作业调度中心**：`scheduled_job` / `scheduled_job_run`（迁移 0025）；内置任务 `WORKFLOW_ESCALATION`（审批超时自动转办）与 `INVENTORY_CHECK`（按库存流水重算余额并比对差异）；`GET /scheduler/jobs`、`PATCH /scheduler/jobs/:id`（启停 / 周期）、`POST /scheduler/jobs/:id/run`（手动触发）、`GET /scheduler/jobs/:id/runs`（运行记录）；后端每 60 秒 tick 执行到期任务（`NEXUS_SCHEDULER_TICK_MS` 可调）；`/settings` 新增「调度任务」页签（权限 `system:job:view/manage`）
- [x] **批次追溯与流水来源补全**：库存流水记录来源单据（采购收货 / 销售发货 / 销售退货 / 采购退货 / 调拨 / 盘点 / 期初）；采购收货、销售发货、退货明细支持填写批次号（批次物料必填，收货可填有效期）；`GET /inventory/trace?batchNo=` 输出累计入出库、批次结存与全部事件（关联来源单号、订单号、往来单位）；库存管理新增「批次追溯」页签
- [x] **MFA 两步验证（TOTP）**：Node 原生实现 RFC 6238（`common/totp.ts`）；`user_account` 增 `mfa_secret / mfa_enabled_at`；`GET /auth/mfa/status`、`POST /auth/mfa/setup|enable|disable`；启用后登录需动态验证码（`AUTH_MFA_REQUIRED / AUTH_MFA_INVALID`），登录页出现动态码输入框；右上角菜单「账号安全（两步验证）」管理绑定 / 停用（审计 `auth.mfa.*`）；登录会话补齐写入 `orgUnitId`
- [x] 权限点：`attachment:manage`、`print:manage`、`system:job:view`、`system:job:manage`；迁移 0025（6 张新表 + MFA 列 + RLS）；OpenAPI 129 paths；测试 132 项 API（新增 change-log 2 / print 4 / attachments 2 / scheduler 3 / batch-trace 2 / mfa 2）

### Phase M — 自定义字段与报表订阅（已完成）

- [x] **自定义字段机制**：`custom_field_definition` / `custom_field_value`（迁移 0026 + RLS）；对象类型 客户 / 供应商 / 物料，字段类型 文本 / 数字 / 日期 / 是-否 / 下拉选项（含必填、选项、排序、启停）；定义 CRUD（`/custom-fields/definitions`，权限 `customfield:manage`）；值读写（`GET/POST /custom-fields/values`，写入按启用定义做类型 / 必填 / 选项校验，差异写字段级变更历史，审计 `customfield.values.set`）；主数据列表返回 `customValues` 并新增「自定义字段」列；新建 / 编辑弹窗动态渲染自定义字段；`/settings` 新增「自定义字段」页签
- [x] **报表订阅**：`report_subscription`（迁移 0026 + RLS）；四类摘要（销售概览 / 采购概览 / 库存概览 / 税务概览，按当前月份计算）；`/reports/subscriptions` CRUD + 立即推送（`POST /reports/subscriptions/:id/run`）；到期推送生成站内通知（同时写入已启用消息通道队列）并记审计；调度中心新增内置任务 `REPORT_SUBSCRIPTION`（默认每 5 分钟检查到期订阅）；报表中心新增「报表订阅」卡片（新建 / 启停 / 立即推送 / 删除）
- [x] 权限点：`customfield:manage`；迁移 0026（3 张新表 + RLS）；OpenAPI 135 paths；测试 138 项 API（新增 custom-fields 3 / subscriptions 3）
- [x] 开发体验：`vite.config.ts` 开启 `optimizeDeps.force`，修复 workspace 共享包 dist 更新后 Vite dev 预构建缓存过期导致的 `ROLE_DATA_SCOPES undefined`（RolesTab 报错）

### Phase N — 附件扩展与管理中心、扩展实体自定义字段、数据备份与恢复、第三方集成框架与 i18n（已完成）

- [x] **附件扩展到 22 类实体 + 附件中心**：实体注册表（`common/entity-registry.ts`）覆盖单据 / 主数据 / 扩展业务 / CRM；`GET /attachments/overview`（总数、占用、类型分布）与 `GET /attachments/all`（跨实体、业务编号回填、上传人）；`/attachments` 附件中心页面（统计卡 + 类型分布 + 按类型/文件名检索 + 下载/删除），系统组菜单入口（`attachment:manage`）；扩展业务（合同 / 项目 / 预算 / 质量 / 资产 / 员工 / BOM / 工单 / 门店 / 电商 / CRM 三类）与主数据（客户 / 供应商 / 物料）列表行新增「附件」抽屉
- [x] **自定义字段扩展到扩展业务实体**：`CUSTOM_FIELD_OBJECT_TYPES` 扩至 16 类（主数据 + 13 个扩展业务/CRM 实体）；定义对象存在性校验走统一实体注册表；权限映射覆盖 `contract/project/budget/quality/asset/hr/manufacturing/retail/ecommerce/crm` 的 view / manage；`ExtendedService.list` 返回 `customValues`；ExtendedPage 新建 / 编辑弹窗动态渲染自定义字段、列表新增「自定义字段」列、保存后写入值（记入变更历史）
- [x] **数据备份与恢复**：`data_backup`（迁移 0027 + RLS）；`modules/backup` 租户级逻辑备份（introspect 全部含 `tenant_id` 表 → 外键拓扑排序导出 JSON → `NEXUS_BACKUP_DIR`）；`GET /backup/list`、`POST /backup/create`、`GET /backup/:id/download`、`POST /backup/:id/restore`（同事务清空租户业务表并按外键 + 自引用拓扑回填，jsonb 序列化，失败回滚）、`DELETE /backup/:id`；审计 `backup.create/restore/delete`；`/data` 新增「备份与恢复」页签（创建 / 下载 / 恢复 / 删除）；权限 `system:backup:manage`
- [x] **第三方凭据接入框架**：`integration_config`（迁移 0027 + RLS）；四个适配提供方（银行 API 直连 / 电子签章 / 发票 OCR / 企业微信正式应用）字段元数据 `INTEGRATION_PROVIDER_META`；凭据以 **AES-256-GCM** 加密存储（`common/secret-box.ts`，`NEXUS_SECRET_KEY` / `.data/secret.key`），接口永不回显（仅 `configuredSecrets`）、留空保持 / 空串清除；`GET /integrations`、`PATCH /integrations/:provider`、`POST /integrations/:provider/test`（带凭据头探测 baseUrl，5s 超时，记录最近测试状态）、`DELETE /integrations/:provider`；`getRuntimeConfig` 供适配层内部解密读取；审计 `integration.update/test/reset`；`/settings` 新增「第三方集成」页签（配置 / 测试连接 / 重置）；权限 `integration:manage`
- [x] **i18n 预留**：`apps/web/src/i18n`（`I18nProvider` / `useI18n`，`localStorage` 持久化 `nx_locale`）；顶栏中 / EN 切换 + AntD `ConfigProvider` locale 联动；已提取外壳菜单 / 页标题 / 顶栏 / 登录页文案（中文默认 + English 字典），后续页面文案可按 key 增量补充
- [x] 权限点：`system:backup:manage`、`integration:manage`；迁移 0027（2 张新表 + RLS）；OpenAPI 145 paths；测试 147 项 API（新增 backup 4 / integrations 3 / attachments +1 / custom-fields +1）

### Phase O — 业务自动化中心：事件驱动规则引擎与再订货点自动补货（已完成）

- [x] **自动化规则**：`automation_rule` / `automation_run`（迁移 0028 + RLS）；6 类业务事件（销售/采购订单批准、销售/采购订单完成、发票开具、收付款登记）→ 按金额区间（含上下限，六位小数精确比较）过滤 → 执行动作（发送站内通知 / 自动开具发票）；同一规则对同一单据只成功处理一次（幂等去重）；运行日志记录成功 / 跳过 / 失败及原因
- [x] **事件总线**：`common/automation-bus.ts`，业务事务提交后触发（不拖慢主流程，不与业务模块循环依赖）；挂钩点：工作流审批终审通过、订单手工完成、履约收货/发货收齐自动完成、开票、收付款登记
- [x] **再订货点自动补货**：`reorder_policy`（仓库 + 物料唯一，指定供应商、再订货点、补货至）；可用量（结存 − 预留）≤ 再订货点时按差额生成采购订单草稿（单价与税率取自物料）；同供应商已有该物料的未完结采购单时跳过；单条策略失败不影响同批次其他草稿，失败单独计数；调度任务 `AUTO_REPLENISH` 默认每 30 分钟检查
- [x] 页面 `/automation`（自动化规则 / 运行日志 / 自动补货 三个页签），权限 `automation:view`（查看）与 `automation:manage`（规则、策略、立即检查）；补货策略的仓库 / 物料 / 供应商下拉支持服务端搜索
- [x] OpenAPI 契约补全：DELETE / PUT 操作与全部路径参数（含 `{token}` / `{provider}` / `{orderId}`）纳入生成，151 paths / 195 operations 全部带请求与响应定义
- [x] 测试：`vitest.config.ts` 限制 fork 并发为 4，修复 37 个 PGlite 测试文件并行时的 V8 内存溢出；API 156 项（新增 automation 9）

### Phase P — 好用与智能：全局搜索、批量审批、经营简报、智能预警（已完成）

- [x] **全局命令面板**：顶栏「搜索」按钮或 `Ctrl / ⌘ + K` 打开；一次输入同时匹配页面入口与业务数据（销售/采购订单、客户、供应商、物料、发票、合同、待我审批），↑↓ 选择、回车跳转；`GET /search?q=` 在服务端按用户权限与部门数据范围裁剪，每类最多 5 条，关键字中的 `%`/`_` 按字面匹配
- [x] **审批中心批量通过**：待办列表支持多选，`POST /workflow/tasks/batch-approve`（单次 1–50 条）逐条复用单条审批的全部校验（处理人或受托人、禁止自审、节点权限），单条失败不影响其余任务，返回每条结果并在页面提示未通过原因
- [x] **经营简报**：`GET /briefing` 按需计算本月与上月对比（销售额、采购额、开票金额、回款/付款，口径与报表中心一致），叠加亮点、风险预警与待办；指标仅在用户有对应权限时纳入；驾驶舱新增简报卡片；调度任务 `DAILY_BRIEFING` 每日向拥有报表权限的成员推送站内通知（经消息通道同步外发）
- [x] **智能预警**：预警中心新增三类规则——销售下滑（本月有效销售较上月下降 ≥ 20%，降幅 ≥ 40% 为严重）、客户集中（单一客户占本月销售 ≥ 50%，≥ 70% 为警告）、库存呆滞（有结存且近 90 天无出入库）；仅在数据量足够时触发；预警计算抽取为 `collectAlerts(tx, tenantId)` 供预警接口、简报与 AI 助手共用
- [x] **AI 助手新工具**：`briefing`（销售采购环比、审批中订单、待我审批）与 `risks`（实时预警）；「经营概览 / 经营简报 / 本月经营情况」自动走简报工具，「风险 / 预警 / 异常」走风险工具
- [x] OpenAPI 154 paths（新增 search / briefing / workflow/tasks/batch-approve）；测试 165 项 API（新增 insights 7 / smart-alerts 2；`vitest.config.ts` 改为 2 个 worker、每个 worker 堆上限 3 GB，避免本机内存紧张时 worker 无输出崩溃）

### P0-2 — 登录安全加固（已完成）

- 迁移 `0029_login_security`：账号增加失败次数、锁定截止时间、必须修改密码标记。默认连续失败 5 次锁定 15 分钟；错误 MFA 同样计数，未输入 MFA 的验证提示不计失败。数据库原子计数避免并发丢失；锁定在重启后仍有效，过期后重新计数，成功登录清零。
- IP 默认每 300 秒允许 30 次尝试；登录参数校验前计数。开发使用内存窗口，`SESSION_DRIVER=redis` 时使用 Redis Lua 原子计数，Redis 不可用时拒绝登录而非取消防护。反向代理部署应按可信代理范围配置客户端 IP，不得无条件信任请求头。
- 生产首次 seed 必须设置非演示默认值的 `NEXUS_ADMIN_PASSWORD`；已有管理员密码不被 seed 覆盖。生产启动检查已有管理员是否仍使用公开默认密码，若是则要求改密。标记实时从数据库解析，旧会话不能绕过。
- 新增 `POST /auth/change-password`：验证当前密码，拒绝相同密码及公开默认密码；修改与审计在同一事务提交。所有旧会话下一次请求失效，当前会话清除 Cookie。登录后必须改密的账号只渲染改密界面，不加载业务页面；普通用户可从顶栏账号菜单主动改密。
- 验证：API 40 个文件、173 项全部通过，shared 3 项通过；前端构建通过；OpenAPI 155 paths。浏览器验证强制改密、密码确认错误、业务接口 403、改密后重登录及普通账号菜单；开发 admin 密码未更改。
- 验证边界：当前机器未安装 Redis 服务，本轮未实测 Redis 模式与 PostgreSQL 多实例并发；现有测试使用 PGlite。Cookie Secure、CSRF、HTTPS 与生产部署属于下一批上线加固项，不能以本项完成替代整体验收。

### P0-1 — 月度会计期间与反向凭证冲销（已完成）

- 新增迁移 `0030_accounting_periods_reversals`：租户统一自然月会计期间，未关闭月份默认开放；关账和反结账须填写原因并记录操作人、时间及审计，权限分别为 `finance:period:manage` 与 `finance:period:reopen`，查看使用 `finance:period:view`。
- 手工凭证、自动凭证、采购收货、销售发货、销售/采购退货及收付款在同一业务事务内检查期间；关闭月份不能写入，零金额履约也不能绕过。期间共享锁与关账排他锁协调在途记账，关账前核对凭证合计与分录借贷一致性。
- 新增 `POST /finance/journal-entries/:id/reverse`，使用独立权限 `finance:journal:reverse`。保留原凭证，在所选开放期间交换借贷方向生成反向凭证，记录原凭证关联与原因；同一原凭证只允许生成一张反向凭证，反向凭证不可再次冲销。仅调整总账，不撤销库存、订单或收付款业务。
- 财务页新增“会计期间”页签；凭证列表显示已冲销/反向状态，详情可相互跳转。科目余额支持月份选择并显示期初、本期发生额及期末；原凭证仍参与统计，跨月冲销不回改原月发生额。
- 验证：新增会计期间测试覆盖关账、反结账、租户和权限隔离、业务整体回滚、零金额拦截、重复冲销及跨月余额；备份恢复测试覆盖新期间表与自引用反向凭证。OpenAPI 159 paths；API 41 个测试文件、183 项全部通过，前后端构建通过。
- 浏览器使用独立验收库的新凭证 `JE-202612-0005`（业务日期 2025-12-01）验证新建、2025-12 关账、记账被拒、反结账、生成反向凭证 `JE-202612-0006`；借贷 12.345678 元互相抵消，两个科目期末余额均为零。该测试月份已重新开放，未关闭现有业务月份。
- 验证边界：PGlite 是单连接测试数据库；真实 PostgreSQL 多连接锁竞争和生产容量压测未执行。关账不等于完整法定月结：凭证审核过账、损益结转、资产负债表与利润表、现金流量表及独立法人多账套已在后续小节补齐，跨法人合并抵销报表仍待后续实现。

### 凭证审核过账与期末损益结转（已完成）

- 迁移 `0037_journal_review_carry_forward`：新增 `period_closing` 表（租户 + 期间唯一，含 RLS）与 `journal_entry.reviewed_by / reviewed_at`。默认科目新增 `4103 本年利润`（权益类）。
- **制单与审核分离**：手工凭证创建后为 `DRAFT`（待审核），不计入科目余额、报表与关账校验；`POST /finance/journal-entries/:id/post`（`finance:journal:post`）复核借贷平衡与期间开放后置为 `POSTED`，制单人不能审核自己的凭证；`DELETE /finance/journal-entries/:id`（`finance:ledger:manage`）仅允许删除未过账草稿，已过账凭证只能冲销。关账前若期间内仍有未过账凭证则拒绝。
- **期末损益结转**：`POST /finance/periods/:period/carry-forward`（`finance:period:manage`）把该期间已过账的收入/费用发生额结转至 `4103 本年利润`，生成 `CARRY_FORWARD` 凭证并登记 `period_closing`；期间唯一约束保证幂等，重复结转返回 409；结转后该期间禁止继续记账（`assertOpenPeriod` 统一拦截手工与自动凭证、收发货、退货、收付款）。
- **反结转**：`POST /finance/periods/:period/carry-forward/reverse`（`finance:period:reopen`）在同一事务内删除结转记录并生成反向凭证，损益科目余额恢复到结转前；仅在期间开放时允许，无结转记录返回 404。
- 利润表排除 `CARRY_FORWARD` 凭证，结转后收入费用仍按结转前口径展示；资产负债表把结转后的净额计入权益，`unclosedProfit` 归零且仍然自平衡。
- 边界：业务单据自动生成的凭证仍即时过账（系统规则生成、幂等、可冲销），未改为逐张人工审核；年度结转至未分配利润（年结）及独立法人多账套见下文。
- 验证：新增 `period-closing` 测试 3 项，更新 `ledger` / `accounting-periods` / `backup` 用例；API 51 个文件、232 项全部通过（`--maxWorkers=1`），web 与 API 类型检查通过。运行中的 3001 服务为旧 dist，新接口需重新构建后生效，端到端浏览器验证未执行。

### 固定资产折旧凭证自动入账（已完成）

- 迁移 `0038_asset_depreciation_posting`：新增 `asset_depreciation_posting` 表（租户 + 期间唯一，含 RLS）记录每个期间的折旧凭证；默认科目新增 `1602 累计折旧`（资产类抵减科目）。
- 新增 `POST /extended/assets/depreciation/post`（需同时具备 `asset:manage` 与 `finance:ledger:manage`）：按「本期累计折旧 − 上期累计折旧」计算应计提金额（直线法、无残值、累计封顶原值），仅统计 `IN_USE` 资产；生成 `ASSET_DEPRECIATION` 凭证（借 `6602 管理费用` / 贷 `1602 累计折旧`），并写入入账记录。
- 期间唯一约束保证同一期间只入账一次（重复返回 409）；入账后试算平衡表中累计折旧为贷方余额、费用增加；`GET /extended/assets/depreciation` 增加 `posted` 标识，前端折旧弹窗据此显示「已生成折旧凭证」或「折旧入账」按钮。
- 边界：折旧金额按资产原值与使用月数自动计算（残值、加速折旧、处置与部门分摊见下文「固定资产残值、加速折旧、处置与部门分摊」）；入账凭证在所选期间期末日生成，期间必须开放且未结转损益。
- 验证：extended 测试新增 1 项（增量计提、期间幂等、借贷平衡、无应计提期间与跨租户拒绝）；API 51 个文件、233 项通过（`--maxWorkers=1`），web 与 API 类型检查通过。运行中的 3001 服务为旧 dist，端到端浏览器验证未执行。

### 生产工单成本核算与自动记账（已完成）

- 迁移 `0039_production_order_cost`：`production_order` 增加 `material_cost / completed_cost / unit_cost`；默认科目新增 `1403 原材料` 与 `5001 生产成本`。
- **领料成本**：`issueProductionOrder` 在出库前按仓库 + 物料的移动加权平均成本（`InventoryService.averageCostsInTx`，只统计已存在流水，不含本次出库）计算每行领料成本并汇总，写入 `material_cost`，同时生成 `PRODUCTION_ISSUE` 凭证（借 `5001 生产成本` / 贷 `1403 原材料`）。
- **完工成本**：`completeProductionOrder` 按 `领料成本 × 完工数量 ÷ 计划数量` 分摊（不超过领料成本），未完工部分留在生产成本；产成品入库流水携带 `unitCost`，使后续移动加权估值能正确承接成本；同时生成 `PRODUCTION_COMPLETE` 凭证（借 `1405 库存商品` / 贷 `5001 生产成本`）。
- 成本为 0（例如原料入库未登记单位成本）时不生成凭证，仅记录成本 0；凭证在业务日期所属期间过账，期间关闭或已结转损益时整单事务回滚。
- 前端生产工单列表新增「领料成本 / 完工成本 / 单位成本」列，领料与完工成功提示显示对应金额。
- 边界：不含联产品与副产品；工单成本口径见下文「生产工单分次领料、部分完工与费用归集」。
- 验证：manufacturing 测试新增 1 项（移动加权成本、凭证分录、完工分摊、单位成本写入入库流水、试算平衡）；API 类型检查与 web 类型检查通过。运行中的 3001 服务为旧 dist，端到端浏览器验证未执行。

### P0-3/4 — 同源请求保护与生产部署（实现完成，生产环境待验收）

- 浏览器写请求统一带 `X-Nexus-CSRF: 1`，服务端校验精确 Origin 并拒绝跨站请求；不开放凭据 CORS。登录、业务写入和公开门户均受保护。此策略是“自定义头 + 同源检查”，不是随机 CSRF token；外部 API 客户端同样必须加该头。
- 生产 Cookie 使用 `Secure / HttpOnly / SameSite=Lax`，删除 Cookie 使用相同路径与策略。生产写入必须经 HTTPS；只信任 `NEXUS_TRUST_PROXY` 指定的代理 IP/CIDR，禁止无条件信任代理头。
- 生产启动要求唯一 HTTPS `NEXUS_PUBLIC_ORIGIN`、PostgreSQL、Redis 会话及至少32位稳定加密密钥；支持 `DATABASE_URL_FILE / REDIS_URL_FILE / NEXUS_SECRET_KEY_FILE / NEXUS_ADMIN_PASSWORD_FILE` 读取挂载秘密，不在镜像中写入口令。
- `Dockerfile` 构建前后端并打包非 root 运行镜像；`docker-compose.production.yml` 仅 Caddy 暴露80/443，PostgreSQL和Redis仅内网可达。一次性 bootstrap 以数据库 owner 迁移/seed，运行应用使用普通 `nexus_app` 账号（非 owner、无 BYPASSRLS）；无网络且不挂载密钥的 `storage-init` 仅初始化持久卷根目录权限，应用和备份均等待其成功。开发 `docker-compose.yml` 未改动。
- 迁移 `0031_portal_tenant_lookup` 提供仅解析有效门户令牌租户的受限函数，撤销 PUBLIC 执行权限；bootstrap 单独授权应用账号。测试以普通账号启用 RLS 验证门户跨主体隔离，避免正式部署依赖超级用户绕过。
- 备份服务默认每900秒生成 PostgreSQL custom dump 和附件目录归档，保留7天，失败直接退出且日志可见。两份文件不构成严格同一时点快照；这不是 WAL 持续归档、异地备份或 RPO/RTO 保证。恢复前应停止写入、匹配数据库及附件归档，并在独立环境演练。

在有 Docker Compose 的生产主机，于项目根目录执行：

```bash
node scripts/prepare-production.cjs
# 设置 NEXUS_DOMAIN 为你实际拥有、DNS已指向服务器的域名（不含协议或路径）
docker compose -f docker-compose.production.yml config --quiet
docker compose -f docker-compose.production.yml up -d --build
docker compose -f docker-compose.production.yml ps
docker compose -f docker-compose.production.yml logs bootstrap api backup
```

- 密钥生成器不输出秘密、不覆盖已有文件；宿主密钥目录权限0700，文件只读0444以便容器非root进程读取。Windows部署须另外配置目录 ACL。初始管理员密码从受控的 `.data/deploy-secrets/initial_admin_password` 文件取得。
- Caddy 自动申请和续期证书，需要公网 DNS、80/443可达；若172.29.50.0/24与现有网络冲突，须同时修改Compose网段、Caddy静态IP和可信代理配置。
- 更新前先验证备份，停止旧 API 写入，然后运行 bootstrap 迁移，再启动新 API；迁移失败不得继续上线。不要执行删除数据卷的 `down -v`。镜像基于版本标签，正式发布还需锁定已验证镜像 digest、漏洞扫描与资源监控。
- 不要在本项目的真实生产密钥目录运行自动测试；测试仅在系统临时目录生成密钥。
- 验证：API 43 个测试文件、190 项全部通过，shared 3 项通过；前端构建及 OpenAPI 159 paths 同步通过。独立运行包检查验证 pg/ioredis/argon2/shared 依赖可加载，包内只包含允许的 dist/migrations，不包含开发数据库、测试源码或环境秘密。
- **验证边界**：Node/Shell语法、Compose YAML和网络隔离检查、PGlite普通账号RLS、Fastify来源防护及浏览器登录/业务写入/门户反馈已验证。Docker镜像构建、Caddy证书申请、真实PostgreSQL+Redis服务联调、备份恢复演练未执行（本机无 Docker/Caddy/Redis）。因此部署文件可供预发布验证，不宣称已经正式生产上线。

### 订单录入与草稿编辑增强（已完成）

- 销售/采购订单新建与编辑弹窗显示逐行未税金额、税额、含税金额及整单合计：BigInt 微单位模拟服务端 ROUND_HALF_UP 口径，格式不完整时暂不显示整单合计，超限拦截提交；数量/单价/税率输入框支持 Enter 移到下一项。
- 新增 `PATCH /sales/orders/:id` 与 `PATCH /purchase/orders/:id`（订单创建权限）：仅 DRAFT 可改且保留原单号，服务端重新校验往来单位并重算金额；`version` 乐观锁冲突返回 409，越租户/数据范围外返回 404，非草稿 400；变更写入字段级变更历史与审计（含 requestId）。
- 订单详情新增「编辑草稿」，复用新建弹窗的预填与金额预览；保存后刷新详情、列表与变更历史缓存。
- 验证：API 44 个测试文件、201 项全部通过（新增销售/采购草稿编辑各 3 项），shared 3 项通过，web 与 API 类型检查通过；浏览器验证编辑弹窗预填与 PATCH 请求载荷。当前 3001 服务仍运行旧 dist，新 PATCH 路由需重新构建后才生效，端到端保存未验证。

### 订单列表 URL 筛选与跨单据直达（已完成）

- 销售/采购订单列表的 `keyword` / `status` / `page` / `detail` 与 URL 查询串双向同步：刷新、分享链接或浏览器前进后退保留筛选条件与分页；`?detail=<id>` 直接打开订单详情抽屉，关闭后清除 detail。
- 全局搜索命中销售/采购订单时 link 带 `detail=<id>` 直达详情；发票命中带 `tab=invoices&keyword=<发票号>` 打开财务页发票页签并回填搜索。
- 财务页 `tab` 与发票搜索关键字、发票分页（`invoicePage`）走 URL 状态；发票列表「来源订单」可点击跳对应销售/采购订单详情，批次追溯「关联订单」可点击跳订单详情。
- 验证：insights 搜索测试补充 link 断言（7 项通过）；web 与 API 类型检查通过；浏览器验证 URL 筛选回填、detail 直达、关闭清除、财务 tab+keyword 入口、发票来源订单链接跳详情。搜索 link 后端改动需重新构建后才会在 3001 服务生效。

### 销售订单客户信用额度校验（已完成）

- 提交销售订单时在同一事务内 `FOR UPDATE` 锁定客户行并校验 `customer.creditLimit`：额度 ≤ 0 视为不限额；已占用 = 该客户 PENDING_APPROVAL / APPROVED / COMPLETED 销售订单的未收金额（订单总额 − 已登记收款）；已占用 + 本单未税金额 > 额度 → 400「客户信用额度不足：信用额度 …，已占用 …，本单金额 …」。
- 客户币种与订单币种不一致时拒绝并提示无法校验（不做汇率折算）；草稿、已取消、已驳回不计占用；登记收款后释放额度。
- 验证：sales-order 测试 10 项（新增信用额度用例）；API 44 文件 202 项全部通过；API 类型检查通过。当前 3001 为旧 dist，新校验未在运行服务生效，未做浏览器端到端验证。

### 资产负债表与利润表（已完成）

- 新增 `GET /finance/reports/balance-sheet?period=YYYY-MM` 与 `GET /finance/reports/income-statement?period=YYYY-MM`（`finance:ledger:view`）：从已过账凭证按 `period` 期末汇总，无 `period` 为全部期间，`asOfDate` 为期末日。
- 资产负债表：资产=科目借方余额，负债/权益=贷方余额，未结转损益=收入−费用，`totalEquity=权益+未结转损益`，`totalLiabilitiesAndEquity` 与 `totalAssets` 比较给出 `balanced`。利润表：收入类科目 贷−借，费用类科目 借−贷，输出 `totalRevenue` / `totalExpense` / `netProfit`。
- 前端财务页新增「财务报表」页签（月份选择 + 资产负债表 / 利润表）。
- 验证：ledger 测试 5 项（新增 1 项）及 API 44 文件 203 项全部通过；API/web 类型检查通过；浏览器用拦截响应验证「财务报表」页签渲染（3001 旧 dist 无新接口，真实接口未在运行服务验证）。OpenAPI 契约已登记，需下次构建生成。

### 订单列表排序与空态引导（已完成）

- 销售/采购订单列表新增服务端排序参数 `sort`（documentNo / businessDate / totalAmount / status / createdAt 白名单，未知值回退 createdAt）与 `order`（asc / desc）；排序与筛选、分页一样写入 URL，可刷新/分享保留。
- 表头「订单号、业务日期、未税金额、状态、创建时间」可点击排序并显示 aria-sort；空态显示「未找到符合条件的订单 + 清除筛选」或「新建{title}」引导按钮。
- 验证：sales-order 11 项、purchase-order 8 项（各新增排序用例），API 44 文件 205 项全部通过；web/API 类型检查通过；浏览器验证表头点击 URL/请求/aria-sort 与空态清除筛选。3001 旧 dist 忽略 sort 参数，服务端真实排序由单元测试覆盖，未在运行服务验证。

### 审批流程条件路由 UI 与订单批量操作（已完成）

- 审批流程新建弹窗的节点新增可选条件路由：条件字段（amount / customerId / supplierId）、运算符（eq / ne / gt / gte / lt / lte / contains）、条件值；留空则无条件，提交映射到既有 `WorkflowNode.condition`（后端原已支持并测试）。
- 新增 `POST /sales/orders/batch-action` 与 `POST /purchase/orders/batch-action`（订单创建权限）：`ids` 1–50、`action` submit / cancel，逐条复用单条提交/取消事务与全部校验，返回每项成功/失败与汇总；不存在、非草稿等失败不影响成功项。
- 订单列表增加仅草稿可勾选的多选列；选中后显示「批量提交审批 / 批量取消 / 清空选择」，完成后刷新列表并清空选择。
- 验证：sales-order 12 项、purchase-order 9 项，API 44 文件 207 项、shared 3 项全部通过；web/API 类型检查通过；浏览器验证条件字段渲染、多选工具栏与批量请求体/成功回调（3001 旧 dist 无批量接口，批量回调用路由拦截验证，后端由测试覆盖）。

### 固定资产折旧试算（已完成）

- 新增 `GET /extended/assets/depreciation?asOf=YYYY-MM`（`asset:view`）：直线法、无残值，购入次月起计提，`monthsUsed = min(使用月数, 期间差)`，月折旧额 = 原值 / 使用月数（6 位小数），累计折旧封顶原值；返回逐资产与合计；无 `asOf` 默认当月，`asOf` 经 `accountingPeriodSchema` 校验。
- ExtendedPage 资产页新增「折旧试算」按钮与弹窗（月份选择、合计、逐资产明细）。该功能是折旧试算，不生成折旧凭证，也不自动入账。
- 验证：extended 测试 5 项（新增 1 项）；API 44 文件 208 项（因本机内存压力，本轮用 `--maxWorkers=1` 通过）、shared 3 项；web/API 类型检查通过；浏览器用路由拦截响应验证折旧弹窗渲染（3001 旧 dist 无新接口，真实接口由测试覆盖）。

### 销售报价单（已完成）

- 迁移 `0032_sales_quotations`：新增 `quotation` / `quotation_line`（含租户 RLS）；记录报价日期、有效期、状态、服务端重算金额、转订单关联与乐观版本。
- 新增 `/sales/quotations` 接口（沿用销售订单查看/创建权限）：列表/详情/新建/草稿编辑（`version` 冲突 409）/发送/取消/接受。接受时在同一事务内复用订单草稿创建逻辑生成 `SO-` 销售订单草稿并写 `convertedOrderId`；重复接受返回 400。
- 前端新增 `/sales/quotations` 页面与侧边菜单「销售报价单」：复用订单录入弹窗（金额预览）、详情抽屉、列表筛选、编辑、发送、转销售订单（可跳订单详情）与取消。
- 验证：quotation 测试 4 项；API 45 文件 212 项（`--maxWorkers=1`）、shared 3 项通过；web/API 类型检查通过；浏览器用路由拦截验证列表/详情/新建弹窗（3001 旧 dist 无新接口与 0032 迁移，真实接口未在运行服务验证）。

### 库存盘点差异审批（已完成）

- 迁移 `0033_stock_count_approval`：`stock_count` 增加 `status`（既有记录默认 APPROVED）、`reviewed_by / reviewed_at / review_note`、`version`。
- 创建盘点单改为 `PENDING_APPROVAL`，不再立即调整库存；新增 `GET /inventory/counts`、`GET /inventory/counts/:id`、`POST /inventory/counts/:id/approve|reject`。审批人不得与申请人相同；审批通过时按当前结存重算差异、更新盘点行并生成 ADJUSTMENT 流水；驳回需填写原因且不动库存。
- 库存页新增「盘点单」页签（状态筛选、详情抽屉、审批通过/驳回、自审禁用）；盘点创建弹窗提示改为提交后等待审批。
- 验证：inventory 7 项、ledger 5 项；API 45 文件 213 项（`--maxWorkers=1`）通过；web/API 类型检查通过；浏览器用路由拦截验证盘点单列表/详情/审批按钮与成功回调（3001 旧 dist 无新接口与 0033 迁移，真实接口由测试覆盖）。

### 采购申请单（已完成）

- 迁移 `0034_purchase_requisitions`：新增 `purchase_requisition` / `purchase_requisition_line`（含租户 RLS）；记录申请日期、建议供应商、状态、服务端重算金额、审批信息、转采购订单关联与乐观版本。
- 新增 `/purchase/requisitions` 接口：沿用采购订单查看/创建/审批权限；支持草稿、编辑（`version` 冲突 409）、提交审批、审批通过/驳回（申请人不得审批自己的申请，驳回需原因）、取消；审批通过后可在同一事务内转 `PO-` 采购订单草稿。
- 前端新增 `/purchase/requisitions` 页面与菜单「采购申请单」：复用订单录入弹窗、详情抽屉、状态筛选、提交/审批/驳回/取消/转采购订单（可跳采购订单详情）。
- 验证：purchase-requisition 测试 4 项；API 46 文件 217 项（`--maxWorkers=1`）、shared 3 项通过；web/API 类型检查通过；浏览器用路由拦截验证列表/详情/审批与驳回弹窗（3001 旧 dist 无新接口与 0034 迁移，真实接口由测试覆盖）。

### BI 数据可视化分析中心（已完成）

- 新增 `GET /bi/overview`（`report:dashboard:view`，内部按 `sales:order:view` / `purchase:order:view` / `finance:payment:view` / `inventory:stock:view` 裁剪）：返回近 12 个月销售/采购趋势、订单状态分布、Top 客户/供应商、应收应付摘要与账龄、库存移动加权估值按仓库分布、库存概览（仓库数/流水数/单位结存）及低库存明细；按租户/法人隔离。
- 新增 `GET /reports/three-way-match`（`report:dashboard:view` + `purchase:order:view`）：按已批准/完成采购订单对比订单金额、收货金额与已开票金额，容差 0.01，返回已匹配/未收齐/超收/未开票/发票差异状态。
- 前端 `/bi` 页面改为 6 个标签页：经营总览、销售分析、采购分析（含三单匹配表）、库存分析、财务分析（账龄、增值税月度测算、利润与资产负债快报）、运营与风险（审批汇总与预警明细）；深色渐变头部 + 自动洞察、KPI 卡、可悬停 SVG 面积折线、环形状态图、横向排行、低库存表；纯 SVG/CSS 实现，不引入第三方图表依赖。
- 验证：bi 测试 2 项、three-way-match 测试 2 项；API 48 文件 221 项（`--maxWorkers=1`）通过；web/API 类型检查通过；已重新构建并重启本地 3001，浏览器使用真实接口验证 6 个标签页、财务账龄/报表快报与采购三单匹配表。

### 收付款付款审批（已完成）

- 迁移 `0035_payment_approval`：`finance_payment` 增加 `status`（既有记录默认 APPROVED）、`reviewed_by / reviewed_at / review_note`、`version`。
- 付款登记（`direction=PAYMENT`）改为 `PENDING_APPROVAL`，不生成凭证、不计入已付与资金余额，并在登记时预留未结余额；收款仍即时通过并生成凭证。新增 `POST /finance/payments/:id/approve|reject`（`finance:payment:manage`）：申请人不得审批自己的付款，驳回需填写原因；审批通过时重新校验来源采购订单与未结余额，生成记账凭证并触发 `PAYMENT_REGISTERED` 自动化事件。
- 所有收付款汇总、应收应付台账、资金账户余额、银行流水匹配、客户信用占用、BI 账龄/简报/预警均只统计 APPROVED 收付款。
- 前端财务页「收付款记录」显示审批状态，待审批付款提供通过/驳回操作（自审禁用）；付款弹窗提示需他人审批。
- 验证：finance 5 项、funds 5 项、ledger 5 项、sales-order 12 项、automation 9 项通过；API 48 文件 221 项（`--maxWorkers=1`）、shared 3 项通过；web/API 类型检查通过；已构建并重启本地 3001、执行迁移 0035，浏览器确认收付款记录状态列加载真实数据。

### 结构化日志与请求指标（已完成）

- 新增 `common/observability.ts`：Fastify `onRequest/onResponse/onError` 钩子输出 JSON 结构化请求日志（含 requestId、路由模板、状态码、耗时、登录后的 userId/tenantId），错误单独输出错误日志；不记录查询串，避免泄露敏感参数。
- 新增 `GET /system/metrics`（`system:audit:view`）：返回进程 uptime、Node 版本、内存快照及按「方法 + 路由模板 + 状态类」聚合的请求数/5xx 错误数/总耗时/最大耗时（路由指标上限 200，防止无界增长）。
- 验证：observability 测试 1 项；API 49 文件 222 项（`--maxWorkers=1`）通过；已重新构建并重启 3001，`GET /system/metrics` 返回 200，服务输出可见 JSON 请求日志。

### 新租户初始化向导（已完成）

- 新增前端 `/onboarding` 页面（工作台菜单「初始化向导」）：按 7 个步骤汇总企业设置（法人主体/组织单元）、主数据（客户/供应商/物料）、仓库与库存余额、会计科目与总账凭证、已发布审批流程（销售订单/采购订单/费用报销）、成员与角色（至少 2 个账号）、首笔销售/采购订单；显示整体进度条、完成度圆环、下一步建议与各模块快捷入口，支持「刷新进度」。
- 仅复用现有查询接口并按当前用户权限决定查询与步骤显隐，无权限的模块不发起请求、不计入进度；不新增后端接口或数据库迁移。
- 验证：web 类型检查通过；浏览器以 admin 登录验证 `/onboarding` 加载真实租户数据（7/7 步、16/16 项完成）、刷新进度无控制台错误；非管理员账号的权限裁剪未单独建号做浏览器验证（未验证）。

### 生产工单领料与完工入库（已完成）

- 迁移 `0036_manufacturing_execution`：新增 `bom_line`（启用 RLS，唯一 `(tenant, bom, line_no)` 与 `(tenant, bom, material)`）；`production_order` 增加产成品物料、生产仓库、完工数量、领料/完工时间与操作人。
- 新增 `GET/PUT /extended/boms/:id/lines`：BOM 物料明细查询与整单替换（校验物料存在、启用、非服务类、同 BOM 物料不重复）；BOM 列表返回物料行数。
- 新增 `GET /extended/production-orders/:id/issue-preview`、`POST /extended/production-orders/:id/issue`、`POST /extended/production-orders/:id/complete`（领料/完工同时要求 `manufacturing:manage` 与 `inventory:stock:manage`）：
  - 新建生产工单强制为已计划并校验产成品物料与仓库；已领料/已完工工单不可修改产品、BOM、仓库、计划数量；状态仅由动作驱动，已计划工单可取消。
  - 领料按「BOM 单位用量 × 计划数量」逐行生成 `PRODUCTION_ISSUE` 出库流水，批次/序列号物料须选择批次；任一行库存不足或缺批次时整单事务回滚，不产生部分流水。
  - 完工入库仅允许生产中工单，按实收数量生成 `PRODUCTION_IN` 入库流水，批次型产成品须填写批次并生成批次库存；重复完工被拒。
  - 操作使用工单行锁 `FOR UPDATE` 与同事务审计，防止并发重复领料/完工。
- 前端扩展业务：BOM 页支持「物料明细」编辑（有管理权限）或只读查看；生产工单页支持物料/仓库/BOM 下拉（选择 BOM 或物料自动带出产品名称）、领料弹窗（预览 BOM 用量与可用批次）、完工入库弹窗与取消已计划工单；库存流水与批次追溯补充「生产领料 / 生产入库」标签，手工出入库下拉不提供生产类型。
- 本轮未做：生产领料/完工不生成总账凭证（沿用现有库存调整/调拨不自动记账口径），不含工单成本核算、分次领料/部分完工与联产品。
- 验证：新增 manufacturing 测试 7 项；API 50 文件 229 项（`--maxWorkers=1`）通过；shared/API/web 构建与类型检查通过；本地验收库迁移 0036、重启 3001 并重新生成同步 OpenAPI（188 路径）；浏览器完成 BOM 明细→生产工单→领料（扣减原料库存）→完工入库（增加产成品库存）闭环并确认流水类型标签。

### 固定资产残值、加速折旧、处置与部门分摊（已完成）

- 迁移 `0041_asset_depreciation_method`：`fixed_asset` 增加 `residual_value`（默认 0）与 `depreciation_method`（默认 `STRAIGHT_LINE`）。可折旧基数 = 原值 − 残值；残值大于或等于原值时被拒（创建与更新都按库中原值复核）。
- 三种折旧方法（累计折旧一律封顶可折旧基数、保留 6 位小数）：`STRAIGHT_LINE` 基数 ÷ 使用月数 × 已用月数；`DOUBLE_DECLINING` 月率 2 ÷ 使用月数按账面净值递减；`SUM_OF_YEARS_DIGITS` 按剩余月数加权（年数总和法的月度形式）。试算接口新增 `residualValue / depreciationMethod / depreciableBase / department / disposalDate / disposalAmount`，`monthlyDepreciation` 为本期应计提（本期累计 − 上期累计）。
- **部门分摊**：`POST /extended/assets/depreciation/post` 借方按使用部门拆成多行 `6602 管理费用`（未填部门归入「未分配部门」），贷方 `1602 累计折旧` 仍为一行，合计与总额一致；响应与前端弹窗返回 `departments` 分摊明细。
- 迁移 `0042_asset_disposal`：`fixed_asset` 增加 `disposal_date / disposal_amount / disposal_reason / disposal_entry_id`；默认科目新增 `1601 固定资产`、`1603 固定资产清理`、`6301 营业外收入`、`6711 营业外支出`。
- 新增 `POST /extended/assets/:id/dispose`（需 `asset:manage` + `finance:ledger:manage`）：在资产行锁内生成 `ASSET_DISPOSAL` 凭证——借 `1602 累计折旧`、贷 `1601 固定资产`、经 `1603 固定资产清理` 结转账面净值，处置收入借 `1002 银行存款`，差额计入 `6301`/`6711`；资产标记 `DISPOSED` 并写入处置信息，折旧从处置月后停止。校验：不能重复处置（409）、处置日期不得早于购置日期、处置月之后已生成折旧凭证时拒绝、处置当月仍有折旧但未入账时拒绝（避免该月费用漏记）、期间必须开放。通用 `PATCH` 不能直接把状态改为 `DISPOSED`，已处置资产仅可修改备注。
- 前端：资产列表显示处置日期与处置收入，操作列新增「处置」弹窗（日期、收入、原因），折旧弹窗新增部门、方法、残值、处置日期列与分摊结果提示。
- 边界：处置按资产计算口径结转累计折旧，不追溯核对各月是否逐期入账（仅拦截处置月未计提与处置后已计提两种偏差）；未实现资产减值、处置分批与税务口径；折旧方法变更不重算历史期间。
- 验证：新增 `asset-disposal` 测试 10 项与 `asset-depreciation-methods` 测试 8 项；API 55 个文件 263 项通过（`mfa.test.ts` 全量并发下 PGlite 启动钩子超时，单独运行通过）；shared/API/web 类型检查与构建通过；开发库与验收库已应用 0041/0042；3001 已重启为最新 dist，并在验收库实例上完成「建资产→计提（部门分摊）→未计提拦截→处置→折旧冻结」端到端验证。

### 生产工单分次领料、部分完工与费用归集（已完成）

- 迁移 `0043_production_partial_cost`：`production_order` 增加 `issued_qty`（累计领料基准数量）、`labor_cost`、`overhead_cost`；默认科目新增 `2211 应付职工薪酬`。
- **分次领料**：`POST /extended/production-orders/:id/issue` 新增可选 `quantity`（本次领料对应的产量基准，缺省为剩余未领数量）；已计划与生产中工单都可领料，累计基准不得超过计划数量，领足或超额返回 400；领料成本与 `issued_qty` 累加，领料预览返回 `issuedQty / remainingQty` 且各行 `requiredQty` 按剩余数量计算。
- **部分完工多次入库**：`POST /extended/production-orders/:id/complete` 按「累计完工数量 ÷ 计划数量 × 全部已发生成本」计算累计应分摊金额，本次结转 = 累计应分摊 − 已分摊；未达计划数量时工单保持生产中，累计完工数量超过剩余可完工数量返回 400；累计达到计划数量或传入 `final: true` 时结案，`final` 会把剩余成本一并结转，避免生产成本长期挂账。
- **人工与制造费用**：新增 `POST /extended/production-orders/:id/cost`（需 `manufacturing:manage` + `finance:ledger:manage`），仅生产中工单可用，可多次累加；生成 `PRODUCTION_COST` 凭证——人工借 `5001 生产成本` / 贷 `2211 应付职工薪酬`，制造费用借 `5001` / 贷 `2241 其他应付款`；金额为 0 或全空返回 400。
- 前端：领料弹窗显示已领/剩余并可填本次领料产量（各行用量随之重算），完工弹窗显示已完工/剩余并新增「强制结案」勾选，新增费用归集弹窗，工单列表补充「已领数量 / 人工成本 / 制造费用」列。
- 边界：成本分摊按计划数量比例，不按工时或实际耗用差异；`final` 结案把未完工成本全部转入产成品，不区分报废与在产品；未实现联产品、副产品、返工与工单级成本差异分析；人工与制造费用按归集金额直接计入生产成本，未实现制造费用先归集后分摊的中间科目。
- 验证：新增 `production-partial` 测试 5 项（分次领料与超额拦截、部分完工分摊与自动结案、强制结案、费用归集限制与累加、试算平衡与在产品余额），既有 `manufacturing` 8 项同步适配；API 类型检查与 web 类型检查通过；开发库与验收库已应用 0043；3001 已重建重启，并在验收库实例上完成「建 BOM 与工单→分次领料 4+6→超额领料被拒→费用归集→部分完工 4→完工 6 自动结案」端到端验证（累计成本 350、单位成本 35）。

### 独立法人多账套（已完成）

- 迁移 `0044_legal_entity_books` 与 `0045_extended_entity_legal_books`：为会计科目、凭证、会计期间、损益结转、年结、折旧入账、扩展业务单据（合同/项目/预算/质检/员工/BOM/生产工单/零售门店/电商订单/固定资产）与 CRM（线索/商机/活动）补齐 `legal_entity_id` 账套归属；`legal_entity_id IS NULL` 表示**共享账套**（对所有用户开放，历史存量数据默认归属共享账套）。科目编码、凭证编号、固定资产编码、BOM 编码、CRM 编码等唯一约束改为 `(tenant_id, legal_entity_id, 编码) NULLS NOT DISTINCT`，保证共享账套（NULL）也不允许撞码，同时允许不同法人使用相同编码。新增 `user_legal_entity_grant` 授权表（RLS 隔离）记录用户额外可访问的法人账套。
- **账套与法人管理**：`GET/POST /org/legal-entities`、`PATCH /org/legal-entities/:id`（`platform:legal-entity:manage`）；`GET /org/legal-entities` 对拥有组织查看、用户管理或账套管理任一权限的用户开放（普通用户读取法人列表为 403）；`GET /org/accessible-legal-entities` 返回当前账套、默认账套及可访问账套列表（含共享账套）。新建法人自动生成 `entityCode` 对应名称与本位币的整套默认科目表，并写入审计。
- **用户授权**：用户创建/编辑（`identity:user:manage` 管理）支持 `defaultLegalEntityId`（默认账套，null 为共享账套）与 `legalEntityIds`（额外可访问法人列表）；默认账套自动并入可访问集合，非本租户或不存在的法人返回 400；角色为 `ADMIN` 的用户自动可访问全部 `ACTIVE` 法人账套。
- **切换与实时安全校验**：`POST /auth/switch-legal-entity` 切换会话账套（不轮换 sid，受同源 CSRF 守卫保护，记录 `auth.legal_entity.switch` 审计），返回的公开用户信息剔除 `credentialVersion`。`SessionGuard` 每次请求实时校验会话 `legalEntityId` 是否仍在当前授权集合且法人仍为 `ACTIVE`；被撤权或法人被停用时立即返回 401 并注销会话。登录时若默认法人已停用自动回退到共享账套。
- **财务与业务隔离**：科目余额、凭证手工创建/审核过账/冲销/删除、凭证编号序列（`JOURNAL_ENTRY:<legalEntityId>`）、月度关账与反结账、期末损益结转与反结转、年度年结与反年结、资产负债表/利润表/试算平衡均按账套隔离；年结凭证（本年利润↔未分配利润，均为权益类）及其反年结冲销只要求 12 月期间开放，不被「已损益结转」拦截。固定资产折旧入账与处置、BOM 与生产工单领料/完工/费用归集（含零金额跳过记账时仍校验期间开放）、CRM 线索转化同样按账套隔离；销售订单、采购订单、费用报销单及扩展业务通用列表/详情/编辑/状态流转均按会话当前账套过滤（跨账套访问返回 404，列表不泄露其他账套单据）。客户、供应商、物料、仓库与部门主数据保持租户级共享。
- **前端**：顶栏新增「当前账套」下拉切换器（浅色现代风格），切换成功后清空 TanStack Query 缓存再重新拉取会话与可访问账套，防止跨账套缓存残留；系统设置「组织管理」支持法人账套新建与编辑（本位币过账后锁定提示、状态启停），「用户管理」新增默认账套与可访问账套配置及「另可访问 N 个账套」展示。中英双语与 OpenAPI 契约（含 `POST /auth/switch-legal-entity`、法人管理与可访问账套路由、`legalEntityId` 字段）已同步。
- **本地库与 seed 说明**：开发库与验收库均已应用 0044/0045 并完成 seed（补齐 `platform:legal-entity:manage` 权限）。seed 仅将 `admin` 在 `defaultLegalEntityId IS NULL` 时回填为编码排序第一的 ACTIVE 法人（如 `DEMO01`），其他既有用户保持默认账套为共享账套（null）；登录后可在顶栏随时切换到「共享账套」查看历史存量业务数据。
- **验证与边界**：新增 `legal-entity-books.test.ts` 11 项（法人 CRUD 与权限、默认/可访问账套、跨租户法人授权拒绝、本位币过账锁定、共享+A+B 三账套科目/编号/期间关账/损益结转/年结/折旧/处置/工单成本隔离、跨账套单据 ID 404、零金额工单领料期间拦截、撤权即时 401、停用默认法人登录回退共享、备份恢复）；API 全量回归 57 个文件、281 项全部通过，shared/API/web `tsc --noEmit` 全部通过。使用独立验收库（临时端口 3002 API + 5174 Vite 开发服务器，不占用 5173）完成 HTTP 端到端与 Playwright 浏览器验证（新建法人 UI-BKC、用户授权 UI、受限用户 e2e_alice 顶栏切换）。边界：未实现跨法人合并抵销报表与集团内往来对账；PGlite 为单连接库，真实 PostgreSQL 多连接锁竞争未验证。

### 现金流量表（已完成）

- 新增 `GET /finance/reports/cash-flow?period=YYYY-MM`（`finance:ledger:view`）：直接法，从已过账凭证中筛选含现金类科目（`1001` 库存现金 / `1002` 银行存款 / `1012` 其他货币资金）的凭证，按非现金对方科目的「贷−借」净额归类：投资活动（`1501`、`1511`、`6301`、`6711` 及 `16`/`17` 开头科目）、筹资活动（`2001`、`2232`、`2501`、`2701`、`4001`、`4002`、`4103`、`4104`），其余计入经营活动；现金账户之间的内部划转、无现金凭证与未过账草稿不计入。
- 返回 `operating/investing/financing` 三组科目明细（按科目编码排序、金额 6 位小数）、各项净额、`netCashFlow`、`openingCash`、`endingCash` 与 `reconciled`（`endingCash` 与账面现金科目累计余额核对）；期间口径与资产负债表一致：`period` 取当月发生额，`openingCash` 为当月之前现金累计余额，`asOfDate` 为期末日，无 `period` 时统计全部期间。
- 前端财务页「财务报表」页签新增现金流量表卡片（三活动分区与合计、期初/期末余额、核对标签与直接法说明），跟随同一月份选择器；中英双语与 OpenAPI 契约（含前端生成物）已同步。
- 验证：新增 `cash-flow.test.ts` 3 项（经营/投资/筹资归类与内部现金划转、无现金凭证、草稿剔除、自动凭证收款、跨期期初/期末与全部期间、冲销凭证、账套隔离、期末余额与试算平衡现金科目核对）；API 全量回归 58 个文件、284 项通过（本机并行负载下对超时敏感的单测以 `--testTimeout=20000 --hookTimeout=30000` 运行，`legal-entity-books.test.ts` 的 `beforeAll` 钩子超时同步调至 30s），shared/API/web `tsc --noEmit` 通过；使用验收库副本在临时端口 3002 API + 5174 Vite（不占用 5173）以 Playwright 登录 admin 实测：切换 E2E-BKA 账套后「财务报表」页签现金流量表显示经营活动「主营业务收入」（6001）1,000、期初 0、期末 1,000、「与账面现金核对一致」，月份筛选 2031-08 与英文界面均正常。未执行 build，未重启 3001/5173。

### 质量检验处置联动库存与暂估应付（已完成）

- 迁移 `0046_quality_inspection_stock`：`quality_inspection` 增加 `material_id / warehouse_id / disposition_date / posted_at / posted_by / stock_tx_id / entry_id`；库存业务类型新增 `QUALITY_IN`，流水来源新增 `QUALITY_INSPECTION`；凭证复用默认科目 `1403 原材料`、`1405 库存商品` 与 `2202 应付账款`，复用既有权限 `quality:manage` 与 `inventory:stock:manage`，无需新增权限。
- 新增 `POST /extended/inspections/:id/dispose`：在质检单行锁内处置；已处置返回 409、待判定返回 400；必须关联启用物料（服务物料不可入库）与启用仓库；合格数量不得超过送检数量。`PASS` / `CONCESSION` 按合格数量写入质检入库流水（批次沿用质检单批次，单价可填且默认取物料标准价，保留 6 位小数）并生成暂估应付凭证（借 `1403`，产成品为 `1405` / 贷 `2202`）；`FAIL` 要求合格数量为 0，整批不入库也不记账；单价为 0 时只入库不记账，但仍校验业务日期所在会计期间开放；处置日期默认取检验日期。质检单写入处置日期、操作人、库存流水与凭证关联并记审计。已处置质检单仅可修改备注（其他字段实际变更返回 400，提交相同值视为未变更）；通用创建/更新校验物料、仓库有效性及合格数不超过送检数。
- 前端：质检单表单新增「关联物料」与「入库仓库」（选择物料自动回填物料/产品名称），列表展示物料编码、仓库名称与「已处置」标识；判定为合格 / 让步接收 / 不合格且未处置时操作列显示「处置入库」弹窗，展示判定摘要、送检/合格/不合格/本次入库数量与按 BigInt 微单位 ROUND_HALF_UP 预览的预计入库金额，确认后刷新质检、库存、财务与驾驶舱缓存；已处置质检单编辑时锁定除备注外全部字段并显示只读提示。库存流水、凭证来源与批次追溯同步「质检入库」中英文案。弹窗视觉同期增强：输入聚焦光晕、主按钮悬停抬升、内容分组卡片阴影，并将订单新建/编辑弹窗改为基础信息 / 订单明细卡片 / 合计条三段式布局。
- 验证：新增 `quality-inspection.test.ts` 4 项（合格与让步接收入库及 `1403` / `1405` / `2202` 分录、零成本只入库不入账、待判定/不合格/数量边界/服务物料/批次追溯、多账套与租户隔离、关账期间拒绝并整体回滚）；API 全量回归 59 个测试文件、288 项通过（`--testTimeout=20000 --hookTimeout=30000`）；shared/API/web `tsc --noEmit` 通过；OpenAPI 202 paths 已重新生成并同步前端生成物；开发库与验收库均已应用 0046。在 3001/5173 上完成浏览器端到端验证：新建仓库 `WH-UI` → 新建质检单 `QI-UI-001`（送检 10、合格 8）→ 处置入库（8 × 25.5 = 204）→ 库存结存 8、库存流水「质检入库」、凭证 `JE-202612-0001`（借 `1403` 204 / 贷 `2202` 204）、已处置标识、已处置单仅可改备注。仓库 build 未执行。
- 边界：质检入库按「送检即到货」处理，未实现待检冻结库存、不合格品退货或报废出库分录；未自动生成采购收货单、采购发票或暂估应付的价格调整与冲回；检验单不强制关联采购订单。

### 配置弹窗改造与管理员重置密码（已完成）

- 新增 `POST /identity/users/:id/reset-password`（权限 `identity:user:manage`，共享校验 `userResetPasswordSchema` 8–128 位）：禁止管理员重置自己的密码（须走修改密码）与使用演示默认密码 `Admin@123456`；目标用户须属于当前租户（否则 404）。重置时写入 Argon2id 哈希、置 `mustChangePassword=true` 并清零登录失败次数与锁定时间；因 `credentialVersion` 随密码哈希变化，该用户既有会话立即失效（下一次请求返回 401「密码已修改，请重新登录」），重新登录后被强制改密后才能访问其他接口；写入审计 `identity.user.password.reset`（不含密码明文）。前端「用户管理」操作列新增「重置密码」弹窗：随机生成 14 位密码（`crypto.getRandomValues`）、复制到剪贴板、确认输入一致性及演示默认密码拦截；当前登录管理员所在行按钮禁用并提示改用修改密码。
- 配置链路修复：系统默认打印模板改为只读查看（不显示保存与添加行、全部输入禁用，避免误保存生成副本）；自定义字段 SELECT 选项校验前后端统一为「去空白后至少 2 项且不重复」，后端错误信息接入 i18n；用户与角色创建 / 更新后同时刷新 `['users']` 与 `['roles']` 缓存；组织管理「上级组织」下拉改为全量单位查询（`size=200`），不再受当前分页限制；配置类弹窗改为条件挂载 + `initialValues`，修复弹窗销毁后重开时 `setFieldsValue` 先于表单连接的隐患。
- 配置类弹窗统一视觉体系（`.nx-modal-lead` 导语、`.nx-modal-section` 分区、`.nx-modal-grid`、`.nx-modal-kv`、`.nx-modal-actions`，新增 `.nx-modal-toolbar` / `.nx-perm-*` / `.nx-design-*`）：用户新建 / 编辑 / 重置密码，角色新建 / 编辑，权限配置弹窗（按名称/编码/模块搜索、按模块分组、模块全选与全局全选/清空、已选计数、无匹配空态），组织单元与法人账套，自定义字段（SELECT 选项标签输入与即时校验），打印模板可视化设计器（抬头字段 / 明细列 / 页脚字段逐行编辑、上移下移删除、字段键自动补全建议并在显示名称为空时自动带出、明细列对齐方式、载入系统默认配置、系统模板只读），第三方集成配置，调度任务编辑与运行记录，报表订阅新建（间隔预览与快捷选择）；设置页表格统一使用 `nx-table` 样式；中英双语新增键（zh / en 各 2972 项，无重复、无缺失）。
- 验证：`packages/shared` 重新编译；shared / API / web `tsc --noEmit` 通过；`settings.test.ts` 6 项通过（新增管理员重置密码用例：强制改密、清空失败次数与锁定、禁止自我重置与默认密码、不存在的用户返回 404、Argon2id 校验、审计记录）；API 全量回归 59 个测试文件、289 项通过（`--testTimeout=20000 --hookTimeout=30000 --maxWorkers=1`）；OpenAPI 重新生成 203 paths 并同步前端生成物。在 3001/5173（API 用临时构建运行最新代码）以 Playwright 完成 25 项浏览器端验证：管理员重置探针用户密码（随机生成的两个密码一致、提交成功）、新建角色 → 权限弹窗搜索筛选（34 组 → 1 组、无匹配空态）→ 全选/清空（83 项）→ 勾选 1 项保存 → 删除角色、系统默认模板只读（0 个可编辑输入、无保存按钮）→ 设计器新增明细行并自动补全「行号 · lineNo」→ 保存并删除自定义模板、自定义字段 SELECT 1 个选项被拦截（「请填写至少 2 个选项」）→ 2 个选项创建并删除、集成配置 / 调度任务编辑与运行记录 / 组织单元（上级下拉 3 个选项）/ 法人账套 / 报表订阅快捷间隔（60 分钟）弹窗分区与联动。控制台仅有 2 条 antd 5.29.3 开发模式内部告警「There may be circular references」（未在项目源码中找到来源，非业务错误；生产构建下是否出现未验证），无 page error。测试创建的探针用户、角色、模板与字段均已删除，开发库保留原有 admin / zhangsan 用户（探针用户相关的 5 条审计事件按审计只追加原则保留）。
- 边界：重置密码不发送邮件或短信，也不要求知晓原密码；密码策略仍为至少 8 位且非演示默认密码，未增加复杂度或历史密码校验；打印模板设计器仅编辑既有 JSON 结构（标题、公司抬头、抬头/明细/页脚字段、备注），不支持自定义列宽、字体样式或新增实体类型；本批无新数据库迁移；未执行 build 与部署。

### 跨法人合并抵销报表与集团内往来对账（已完成）

- 迁移 `0047_consolidation_elimination`：新增 `consolidation_elimination` 表（tenant_id、period、description、debit_account_code、credit_account_code、amount、created_by、created_at，启用租户 RLS）；`journal_entry` 增加可空 `counterparty_legal_entity_id`（往来法人）；新增权限 `finance:consolidation:view` / `finance:consolidation:manage` 并写入 seed。
- 新增 `GET /finance/consolidation/report?period=YYYY-MM`：对全部启用法人账套按科目编码汇总资产负债表与利润表（entities[] 每法人 totalAssets / totalLiabilities / totalEquity / totalRevenue / totalExpense / netProfit / balanced，preElimination 为抵销前合计，consolidated 为抵销后明细行与合计，eliminations / eliminationCount）。抵销分录仅在合并层面按科目编码调整（借增贷减），不改写任何单一账套凭证。
- 新增 `GET /finance/consolidation/eliminations?period=`、`POST /finance/consolidation/eliminations`（需 `finance:consolidation:manage`，校验科目存在、借贷不同、金额大于 0）、`DELETE /finance/consolidation/eliminations/:id`；写审计 `finance.consolidation.elimination.create` / `.delete`。
- 新增 `GET /finance/consolidation/intercompany?period=`：按 `journal_entry.counterparty_legal_entity_id` 标记的已过账凭证汇总往来类科目（应收 / 应付 / 预收 / 预付）两侧净额，返回 pairs[]（entityA / entityB、aBalance、bBalance、difference、reconciled、aLines、bLines）与 summary。手工凭证创建支持可选 `counterpartyLegalEntityId`（须为同租户 ACTIVE 法人且非当前账套），凭证详情返回 counterparty。
- 前端：财务页新增「合并报表」页签（ConsolidationTab）：期间选择、统计卡、法人汇总表、抵销后合并资产负债表 / 利润表、抵销分录列表（新建弹窗、删除）、集团内往来对账表（可展开科目明细）；手工凭证弹窗新增「集团内往来法人（可选）」；中英双语；OpenAPI 207 paths 已同步。
- 验证：新增 consolidation.test.ts 4 项（合并汇总、抵销创建应用删除与校验、集团内往来对账、租户隔离与权限常量）；API 全量回归 60 个文件、293 项通过；shared / API / web `tsc --noEmit` 通过；开发库与验收库已应用 0047 并重新 seed；3001 已重启为临时构建，Playwright 验证合并报表页签加载与新建抵销分录成功（已清理测试数据）。
- 边界：合并汇总按科目编码直接相加，不做外币折算、不自动生成抵销建议（抵销分录需手工录入），未实现合并现金流量表；集团内往来对账仅统计手工凭证的往来法人标记，按科目编码/名称识别往来类科目。

### 全量缺口补齐：资产减值、联产品返工、制造费用、合同预算项目、HR/零售/SaaS 与合并现金流量表（已完成）

- 迁移 `0048_gap_closure`：新增 18 张表（`production_output`、`manufacturing_overhead`、`production_rework`、`project_task`、`project_cost`、`contract_change`、`budget_occupation`、`attendance_record`、`payroll_record`、`performance_review`、`recruitment_request`、`recruitment_candidate`、`retail_member`、`pos_order`、`retail_daily_closing`、`saas_plan`、`saas_bill`、`industry_plugin`，均启用租户 RLS）；`fixed_asset` 增加 `impairment_amount / impairment_date / impairment_reason / impairment_entry_id`，`production_order` 增加 `rework_cost`；默认科目新增 `1604 固定资产减值准备`、`5101 制造费用`、`6701 资产减值损失`；新增权限 `saas:view/manage`、`plugin:view/manage` 并写入 seed；`EXTENDED_ENTITIES` 扩至 26 个（新增 13 个实体）。
- **资产减值**：`POST /extended/assets/:id/impair`（`asset:manage` + `finance:ledger:manage`）生成 `6701` / `1604` 凭证，减值后 `depreciableBase = 原值 − 残值 − 累计减值`，超过账面价值或早于购置日期被拒。
- **生产**：`GET/PUT /extended/production-orders/:id/outputs` 维护联产品 / 副产品产出物（`allocatedCost` 超完工成本时完工被拒）；`POST .../rework` 返工成本借 `5001` / 贷 `2241` 并累加 `reworkCost`；`GET .../variance` 标准 vs 实际成本差异分析；`GET/POST /extended/manufacturing-overheads` 制造费用归集（借 `5101` / 贷 `2241`）与 `POST .../:id/allocate` 分摊（借 `5001` / 贷 `5101`，回写工单 `overheadCost`）。
- **合同 / 预算 / 项目**：`GET/POST /extended/contracts/:id/changes` 合同变更回写合同金额并留变更记录；`GET /extended/budgets/:id/occupations`、`POST .../occupy`、`POST /extended/budgets/occupations/:id/release` 预算占用与释放（超额被拒）；`GET /extended/projects/:id/settlement` 项目结算按类别汇总成本并对比预算（`totalCost / remaining / overBudget / taskCount / completedTaskCount / categories`）。
- **新增 13 个扩展实体 CRUD**：考勤、薪酬、绩效、招聘需求、招聘候选人、零售会员、POS 订单、零售日结、项目任务、项目成本、SaaS 套餐、SaaS 账单、行业插件（各配权限与双语字段）。
- **合并现金流量表**：`GET /finance/consolidation/cash-flow?period=YYYY-MM` 按经营 / 投资 / 筹资汇总各启用法人的现金流并核对期末现金（`totalOperating / totalInvesting / totalFinancing / netCashFlow / openingCash / endingCash / reconciled` 与 `entities[].netCashFlow`）。
- **前端**：ExtendedPage 新增 7 类业务弹窗（减值、联产品/副产品、返工、成本差异、合同变更、预算占用、项目结算）及操作列按钮；新增 `ManufacturingOverheadPage` 制造费用归集与分摊页；App 路由与 AppShell 菜单新增 HR / 零售 / 项目任务 / SaaS / 插件入口；ConsolidationTab 新增合并现金流量表卡片；中英双语各 3253 个 key 无重复、key 集一致；OpenAPI 219 paths 并同步前端生成物。
- 验证：新增 `gap-closure.test.ts` 8 项（资产减值、联产品/返工/差异、制造费用、合同变更、预算占用、项目结算、13 实体 CRUD、合并现金流量表），`extended.test.ts` 实体数断言更新为 26；API 全量回归 61 个文件、301 项通过；shared / API / web `tsc --noEmit` 通过；开发库与验收库均已应用 0048 并重新 seed；3001 已重启为临时构建，HTTP 冒烟通过（attendance-records、manufacturing-overheads、consolidation/cash-flow、saas-plans、project-tasks 均 200）。
- 边界：本轮未做浏览器端 Playwright 验证；未执行 build、未部署、未提交 git；PGlite 单连接无法证明真实 PostgreSQL 多连接并发锁；费用分摊按归集金额直接分摊，未按工时分摊。

### 手机端界面适配（已完成）

- 新增 `hooks/useIsMobile.ts`（matchMedia 断点 768px）与 `layouts/MobileTabBar.tsx`：≤768px 时 AppShell 不渲染桌面 Sider，顶栏左侧显示汉堡按钮，打开左侧抽屉菜单（完整菜单树、账套切换、语言切换、退出登录）；底部固定 5 个 Tab（工作台 / 销售 / 库存 / 财务 / 更多，按权限显隐），「更多」打开抽屉。桌面端 1440px 布局不变（侧栏保留、底部 Tab 隐藏）。
- `styles.css` 追加 ≤768px 响应式块：内容区安全区留白、顶栏紧凑（隐藏搜索框/账套选择/租户胶囊/用户文字，保留通知与头像）、表格内部横向滑动（`ant-table-content` overflow-x）、Modal 全宽（`calc(100vw - 16px)`）且表单栅格单列、`nx-modal-kv` 单列、卡片内边距收紧、Dashboard hero/指标/快捷入口、BI、AI 工作台与登录页（含 320px 小屏 grid `minmax(0,1fr)` 修复）适配；`NotificationBell` 弹层宽度加 `maxWidth`，并加 `rootClassName="nx-notif-popover"` 在手机端改为左右各 8px 贴边、隐藏箭头（修复 390px 下弹层 left=-54 左溢）。
- 二轮全路由审计修复（根因两类）：① antd Tabs 的 `tabBarExtraContent`（财务搜索框 240px）把 `.ant-tabs-nav-wrap` 挤到 59px，且 antd 给 `.ant-tabs-nav-list` 写了负 `transform` 导致首个页签被裁切不可点 → 手机端 `.ant-tabs-nav` flex-wrap、`.ant-tabs-nav-wrap` 100% 宽可横滑、`.ant-tabs-nav-list` `transform:none!important`、`.ant-tabs-nav-operations` 隐藏、`.ant-tabs-extra-content` 独占一行 100% 宽；② 上版误设 `.ant-table-wrapper .ant-table { min-width:560px }` 使 45 个带表格路由的 `content.scrollWidth` 全是 583 → 删除该规则，改 `.ant-table-wrapper { max-width:100% }` + `.ant-table-content { overflow-x:auto }` 内部横滑。
- i18n 新增 7 个 `mobile.*` 键（zh / en 各 3260 项，无重复）；无新 API 路由、无新数据库迁移。
- 验证：web `tsc --noEmit` 通过；Playwright 390×844 手机视口登录后：无桌面侧栏、汉堡按钮可见、底部 Tab 5 个、抽屉 23 个菜单项可展开「销售与 CRM → 销售订单」并关闭、底部 Tab 跳转库存成功；新建销售订单弹窗宽 374px（视口 390）无溢出；1440 桌面视口回归 sider 仍存在、底部 Tab 隐藏；320px 小屏登录页无溢出。二轮复测：390 / 360 / 320 三档宽度 × 48 条路由 `content.scrollWidth > clientWidth` 与越界元素扫描均为 0 溢出；财务 9 页签、设置 9 页签、库存 7 页签逐一点击 0 溢出（销售订单页表格容器 344px、内部 scrollWidth 541px 可横滑）。未执行 build、未部署、未提交；未在真机/触屏手势上验证。

### 全量缺口补齐二期：P0 财务合规、P1 业务深度、P2 平台工程（已完成）

- 迁移 `0049_gap_closure_2`：新增 35 张表（`finance_settlement`、`finance_settlement_line`、`finance_advance`、`tax_code`、`tax_filing`、`fund_plan`、`payment_batch`、`payment_batch_item`、`purchase_inquiry`、`purchase_inquiry_line`、`purchase_quote`、`supplier_evaluation`、`purchase_order_revision`、`work_center`、`work_center_calendar`、`routing`、`routing_operation`、`production_report`、`warehouse_location`、`inventory_serial`、`price_list`、`price_list_item`、`discount_policy`、`asset_transfer`、`asset_count`、`asset_repair`、`shift_schedule`、`leave_request`、`project_milestone`、`project_timesheet`、`retail_promotion`、`ecommerce_reconciliation`、`portal_asn`、`api_token`、`sso_config`）并全部启用租户 RLS；`journal_entry` 增 `currency / exchange_rate`，`journal_line` 增 `original_debit / original_credit / currency / exchange_rate / department_id / project_id / customer_id / supplier_id`，`tenant` 增 `voucher_review_mode`，`material` 增 `lead_time_days / safety_stock / min_order_qty`，`purchase_order` / `purchase_requisition` 增 `budget_id`，`sales_order` 增 `gross_margin_rate / requires_margin_approval / margin_approved_by / margin_approved_at`，`finance_payment` 增 `batch_id / receipt_no / receipt_date`，`role` 增 `scope_config`。
- **P0-1 多币种核算**：手工凭证可传 `currency` 与 `exchangeRate`，按汇率折算本位币（`totalDebit/totalCredit` 与分录 `debit/credit` 为本位币，`originalDebit/originalCredit` 保留原币），未维护汇率时 400；`GET /finance/currency-summary?period=` 按币种汇总。
- **P0-2 应收应付核销 / 预收预付**：`GET/POST /finance/settlements`、`POST /finance/settlements/:id/reverse`、`GET/POST /finance/advances`、`POST /finance/advances/:id/apply`；支持部分核销（回写应收的 `settledAmount / outstandingAmount / paymentStatus`）、超额拒绝、核销可撤销，预收预付按余额核销。
- **P0-3 税务**：`GET/POST /tax/codes`、`PATCH /tax/codes/:id`、`GET /tax/calc?amount=&rate=&inclusive=`（含税/未税换算）、`GET /tax/filings`、`POST /tax/filings/generate`（按发票汇总销项/进项/应纳税额）、`POST /tax/filings/:id/file`。
- **P0-4 资金计划与付款批次**：`GET/POST/PATCH /funds/fund-plans`、`GET /funds/cash-forecast?from=&months=`、`GET/POST /funds/payment-batches` 及 `submit` / `confirm` 回执；采购申请与采购订单创建接入 `occupyBudget` 预算占用（超额拒绝，同事务占用）。
- **P0-5 辅助核算与自动凭证审核**：凭证行支持 `departmentId / projectId / customerId / supplierId` 维度，`GET /finance/auxiliary-balance?dimension=&period=` 按维度汇总；`GET/PATCH /finance/settings` 的 `voucherReviewMode`（IMMEDIATE / REVIEW）控制自动凭证，REVIEW 下 `postAutoJournal` 生成的凭证为 DRAFT 待审核。
- **P1-1 采购询价比价 / 供应商评价 / 订单版本**：`GET/POST /purchase/inquiries`、`GET /purchase/inquiries/:id`、`POST /purchase/inquiries/:id/quotes`、`POST /purchase/quotes/:id/select`、`GET/POST /purchase/supplier-evaluations`（质量 40% + 交付 40% + 服务 20%，A/B/C/D 等级）、`GET /purchase/orders/:id/revisions`（采购订单修改留版本快照）。
- **P1-2 制造工艺路线与 MRP 补全**：`GET/POST /manufacturing/work-centers`、`GET/POST /manufacturing/work-centers/:id/calendar`、`GET/POST /manufacturing/routings`、`GET /manufacturing/routings/:id`、`POST /manufacturing/routings/:id/operations`、`GET/POST /manufacturing/production-reports`；`mrp.service.ts` 重写为 BOM 递归展开（深度 5）、扣安全库存、采购在途、最小起订量取整、提前期建议下单日。
- **P1-3 库存库位 / 序列号 / 销售价格折扣**：`GET/POST /inventory/locations`、`GET/POST /inventory/serials`、`PATCH /inventory/serials/:id`、`GET/POST /sales/price-lists`、`POST /sales/price-lists/:id/items`、`GET /sales/price-lookup`、`GET/POST /sales/discount-policies`、`POST /sales/orders/:id/margin-evaluate`、`POST /sales/orders/:id/margin-approve`（最低毛利审批）。
- **P1-4 资产 / HR / 项目 / 零售 / 门户 ASN**：`/extended/asset-transfers`、`asset-counts`、`asset-repairs`、`shift-schedules`、`leave-requests`、`project-milestones`、`project-timesheets`、`retail-promotions`、`ecommerce-reconciliations`、`portal-asns` 的 GET/POST。
- **P2-1 API Token / SSO / 数据范围**：`GET/POST /platform/api-tokens`（`nxpat_` 令牌，仅创建时明文返回，存 sha256）、`POST /platform/api-tokens/:id/revoke`；`SessionGuard` 支持 Bearer Token 认证（校验撤销/过期并更新 lastUsedAt）；`GET/POST/PATCH /platform/sso-configs`；`GET/PATCH /platform/roles/:id/scope` 支持 `CUSTOM` 数据范围（`scopeConfig.orgUnitIds`），`data-scope.ts` 解析 CUSTOM 部门闭包。
- **P2-2 CI 与自动化 E2E**：新增 `.github/workflows/ci.yml`（typecheck-test：pnpm install → shared build → API/web tsc --noEmit → shared/API vitest；e2e-smoke：PGlite migrate/seed → 启动 3100 临时 API → 跑 `scripts/e2e-smoke.mjs`）；新增 `scripts/e2e-smoke.mjs`（health → login → me → accounts → periods → 手工凭证 → currency-summary → 税码 → 资金计划 → 现金流预测 → 删除草稿 → logout），根 `package.json` 增 `e2e:smoke`。
- 验证：新增 `gap-closure-2.test.ts` 16 项（覆盖上述全部 P0/P1/P2 服务接口与校验）；API 全量 62 个文件 317 项通过；shared 3 项通过；API `tsc --noEmit` 通过；`node --check scripts/e2e-smoke.mjs` 通过。未执行 build、未启动服务实跑 e2e（未验证，CI workflow 也未在 GitHub 实际运行）、未重启 3001/5173、未提交 git；PGlite 单连接无法证明真实 PostgreSQL 多连接并发。

### 财务深化 0050、OIDC SSO 与工作台前端（已完成）

- 迁移 `0050_finance_depth`：新增 15 张表（`fx_revaluation`、`fx_revaluation_line`、`budget_line`、`budget_adjustment`、`bad_debt_provision`、`bad_debt_provision_line`、`collection_task`、`collection_record`、`standard_cost`、`cost_center`、`profit_center`、`income_tax_settlement`、`tax_adjustment_item`、`input_tax_transfer`、`tax_surcharge`）并全部启用租户 RLS；`sso_config` 增 OIDC 密钥与端点字段，`ledger_account` 增成本/利润中心字段。新增 6 个默认科目（坏账准备、应交所得税、税金及附加、所得税费用、财务费用—汇兑损益、信用减值损失）。
- **期末外币调汇 / 报表折算**：`GET /finance-depth/fx-revaluation/preview?period=`、`GET/POST /finance-depth/fx-revaluation`、`GET /finance-depth/translated-trial-balance?period=&currency=`；按外币货币性科目原币余额 × 期末汇率重估，逐科目生成调汇分录与 FX 损益平衡行，同期间唯一；数据来自已过账凭证与原币字段。
- **全面预算**：`GET/PUT /finance-depth/budgets/:id/lines`、`GET /finance-depth/budgets/:id/adjustments`、`POST /finance-depth/budgets/:id/adjust`、`GET /finance-depth/budgets/execution?year=`；仅草稿预算可改明细、仅生效预算可调，调整后总额不得低于已占用，输出执行率与超支预警。
- **坏账准备与催收**：`GET /finance-depth/receivables/aging?asOfDate=`（6 档账龄默认计提率 0/5/10/20/50/100%）、`GET/POST /finance-depth/bad-debt-provisions`（按差额计提/冲回并生成凭证）、`GET/POST /finance-depth/collection-tasks`、`POST /finance-depth/collection-tasks/:id/records`。
- **标准成本与责任中心**：`GET/POST /finance-depth/standard-costs`、`GET /finance-depth/cost-variance?period=`、`GET/POST /finance-depth/cost-centers`、`GET/POST /finance-depth/profit-centers`、`POST /finance-depth/accounts/:id/centers`、`GET /finance-depth/responsibility-report?period=`。
- **税务与报表深化**：`GET/POST /finance-depth/income-tax-settlements`（纳税调增/调减与汇算凭证）、`GET/POST /finance-depth/input-tax-transfers`、`GET/POST /finance-depth/tax-surcharges`（城建税 7%+教育费附加 3%+地方教育附加 2% 可覆盖）、`GET /finance-depth/reports/equity-changes?year=`、`GET /finance-depth/reports/indirect-cash-flow?period=`。
- **审核模式一致性**：`tenant.voucherReviewMode = REVIEW` 时上述自动凭证与主单同为 DRAFT，需由另一审核人过账，避免绕过凭证审核。
- **OIDC SSO 登录**：`GET /auth/sso/providers`、`POST /auth/sso/configs/:id/secret`（AES-256-GCM 加密存储）、`@Public() GET /auth/sso/start?providerId=` 与 `@Public() GET /auth/sso/callback?code=&state=`。authorization code + 一次性 state（10 分钟）+ nonce，校验 `id_token` 的 RS256/ES256 JWKS 签名、issuer、audience、exp、iat、nonce，userinfo 的 sub 必须与 id_token 一致；回调 IP 速率限制 30 次/5 分钟（Redis 可用时共享计数）；登录成功写 `sessionStore` 与同事务审计 `auth.sso.login`。
- **工作台前端**：新增 `/finance/workbench`（财务工作台：多币种/辅助核算/核销/税码/申报/资金计划/调汇/预算/坏账催收/标准成本责任中心/所得税附加税/权益变动表/间接法现金流量表/审核模式）与 `/operations/workbench`（业务深化工作台：询价比价、供应商评价、工作中心工艺路线报工、库位序列号、价格折扣、API Token 与 OIDC SSO、扩展业务登记），对应 `AppShell` 菜单与中英词条；OpenAPI 同步至 300 条路径、`api-paths.ts` 同步。
- 验证：新增 `finance-depth.test.ts` 8 项、`sso-oidc.test.ts` 5 项（含伪造签名/issuer/nonce/过期/限流/密钥加密），API 全量 64 个文件 330 项通过；API 与 web `tsc --noEmit` 均通过。未执行 build、未重启运行中的 3001/5173、未在浏览器实测新工作台页面、未提交 git；生产多实例并发与 GitHub CI 实跑仍未验证。

### SAML 2.0 SP 登录（迁移 0051，已完成）

- 迁移 `0051_saml_sso`：`sso_config` 增 `saml_entity_id / saml_sso_url / saml_certificate`；`GET/POST/PATCH /platform/sso-configs` 支持 `providerType = OIDC | SAML` 及 OIDC/SAML 全套端点、证书与自动建户字段。
- `GET /auth/sso/start?providerId=`：SAML 分支生成 deflate + base64url 的 HTTP-Redirect `samlp:AuthnRequest`（`ID`、`IssueInstant`、`Destination`、`ProtocolBinding=HTTP-POST`、`NameIDPolicy`）与一次性 `RelayState`（10 分钟有效）；OIDC 分支保持原授权码流程。
- `POST /auth/sso/saml/acs`（公开）：`main.ts` 注册 `application/x-www-form-urlencoded` 解析；`http-security.ts` 仅对该精确路径豁免自定义 CSRF 头（IdP POST 表单无法携带，改由签名、一次性 RelayState 与 InResponseTo 防护），HTTPS 检查仍生效。一次性消费 `RelayState`，以 IdP X509 证书验签 `SignedInfo`（RSA-SHA256，Exclusive C14N 子集）、校验断言 SHA-256 摘要、算法白名单、`Destination`、`StatusCode`、`Audience`、`Conditions` 时间窗、`SubjectConfirmationData.Recipient/NotOnOrAfter/InResponseTo`；提取 NameID/email 绑定本地用户，复用 OIDC 的会话签发与同事务审计 `auth.sso.login`，回调 IP 限流 30 次/5 分钟。
- 零新增依赖实现（`node:crypto` + `node:zlib` + 受签名保护的 XML 解析/规范化），未对接真实第三方 IdP；生产接入前须用目标 IdP 的真实响应交叉验证 C14N 与多证书/密钥轮换场景（未验证）。
- 验证：`saml-sso.test.ts` 4 项通过（AuthnRequest 编码、合法签名断言登录与审计、篡改签名/错误 Audience/Destination/Recipient/InResponseTo/过期/失败状态拒绝、RelayState 重放与限流）；API 全量 65 个文件 334 项通过；API 与 web `tsc --noEmit` 通过；OpenAPI 301 路径与 `api-paths.ts` 同步。

### 会计政策口径与工作台闭环补齐（0050/0051 后续）

- **期末外币调汇**：仅对货币性科目（现金/银行/应收/应付/税费/薪酬等）按期末汇率重估，差额计入当期汇兑损益 `6603`，非货币性科目不再误计入损益；原币字段同步写入分录 `originalDebit/originalCredit`。
- **境外经营外币报表折算**：`GET /finance-depth/translated-trial-balance?period=&currency=&historicalRates=` 默认按 CAS 19 现行汇率法以期末汇率折算，差额统一归集其他综合收益 `4002`（新增默认科目），可显式传 `historicalRates` 让非货币性项目按历史汇率折算；返回 `classification`、`exchangeRate`、`closingRate`、`ociImpact`、`totalOciImpact` 与 `monetaryPolicy` 口径说明。
- **所得税纳税调整建议**：新增 `GET /finance-depth/income-tax-suggestions?fiscalYear=&revenueAmount=`，按账载科目推导业务招待费（60% 与收入 5‰ 孰低）、广告费（15%）、职工福利费（工资 14%）调增及研发费用 100% 加计扣除，结果仅作申报建议，需税务师复核；工作台税务页签展示建议清单与免责说明。
- **工作台闭环**：财务工作台资金计划卡片接入真实 `fundPlans`、现金流预测与付款批次列表；业务工作台 SSO 配置表展示协议/密钥/证书状态并支持 OIDC Client Secret 加密保存与清空；`listSsoConfigs` 移除密文与证书原文直接返回，改为 `hasClientSecret/hasSamlCertificate` 布尔标记；顺手修正 `workbenchApi.ts` 的 `taxCalc`/`reverseSettlement` 参数签名。
- **登录页 SSO 入口**：`GET /auth/sso/providers` 改为公开且仅返回启用的 ID/名称/协议/登录地址（不含凭据），管理端配置清单移至 `GET /auth/sso/configs`；OIDC 回调与 SAML ACS 成功后写 Cookie 并 302 跳回前端；`Login.tsx` 按启用提供方显示企业单点登录按钮。
- **备份恢复覆盖**：`backup.test.ts` 新增 `budget`、`budget_line`、`sso_config`（含 SAML 字段）备份与恢复断言。
- 验证：新增折算口径与所得税建议测试，财务深化 10 项、备份恢复 4 项通过；API 全量 65 个文件 336 项通过；API 与 web `tsc --noEmit` 通过；OpenAPI 303 路径与 `api-paths.ts` 同步。

### 数据库与多人部署建议

- 本地 PGlite 是开发/测试回退：可以通过单个 API 为多用户提供服务，但数据库单连接、资源与进程耦合，不应作为大数据或多实例生产方案。
- 推荐沿用 **PostgreSQL + Redis**：PostgreSQL 保存订单、库存、凭证等业务事实，Redis 保存会话与共享限流计数。生产应配置连接池、非 owner 数据库账号/RLS、备份恢复、索引与慢 SQL 监控，并按真实数据规模压测。当前逻辑备份不等于生产数据库的连续归档或高可用。
- MySQL + Redis 本身可用于多人 ERP，但本项目使用 PostgreSQL 专用 Drizzle schema、RLS、JSONB、SQL 和迁移。改用 MySQL 需要迁移数据并重写这些部分，不是修改连接串即可；Redis 也不会提高数据库持久化能力或自动解决慢查询。未经压测，不承诺固定并发人数或数据容量。

### 外部系统对接说明（需第三方凭据）

- 银行 API 直连、电子签章、发票 OCR 识别、企业微信/钉钉正式应用授权（当前通知通过群机器人 Webhook 对接）等属于依赖第三方凭证或特定会计政策的集成项，可在上述模块边界上按需接入。


RLS 说明：策略迁移已就绪；PGlite 本地以超级用户运行不触发 RLS（服务层过滤仍生效并有测试覆盖），在真实 PostgreSQL + 非 owner 应用账号环境下自动生效。

### LangChain 真实 Agent 与分层 AI 配置（迁移 0052，已完成）

- **设置界面位置**：租户级配置放在 `/settings` 新增「AI 助手」页签（`pages/settings/AiTab.tsx`，权限 `ai:config:manage`），与集成/SSO/打印/调度等配置聚集；用户级偏好放在 `/ai` 页头部弹层（`ai_preference`），会话级快照存于 `ai_conversation.settings`；仅 `ai:assistant:use` 仍可使用本地指标模式。
- **分层配置**：`ai_provider_config`（OpenAI 兼容地址/模型/温度/最大输出/AES-256-GCM 加密密钥）、`ai_agent_config`（系统提示词、最大步数 1–12、每日 token 配额、危险工具自动放行默认关闭）、`ai_tool_policy`（按工具启停/要求确认）、`ai_usage_daily`、`ai_user_preference`、`ai_run_checkpoint`、`ai_tool_call`；继承顺序为环境变量 → 租户 Provider → Agent 护栏 → 工具策略 → 用户偏好 → 请求开关。`NEXUS_AI_TENANTS` 与 URL 协议白名单（https 或本机 http，禁 userinfo/query/hash）为不可覆盖的安全底线。
- **契约驱动工具自动发现**：`common/agent-tool.decorator.ts` 的 `@AgentTool` 与 `@RequirePermissions` 在 `openapi-document.ts` 注入 `x-nexus-agent`；`modules/ai/tool-discovery.ts` 从 `openapi.json` 自动发现只读 GET 工具（当前 312 条契约发现 136 个工具），按权限交集、危险路径/敏感字段黑名单、参数白名单（最多 6 个 query 参数、size≤20、page≤5）过滤；`FastifyInjectTransport` 经 `app.inject` 复用原会话 Cookie、Guard、RLS 与审计，不经 HTTP 回环。新增 GET 路由登记契约后自动进入 Agent 工具清单，写操作须显式注册 `ToolSpec`。
- **Agent 运行时**：`@langchain/core` + `@langchain/openai` 手写 ReAct 循环（`react-runner.ts`），含步数上限、重复调用/重复失败检测、schema 错误中文提示、单工具超时、`SECURITY_PREAMBLE` / `<untrusted_data>` 注入隔离、`scrub()` 脱敏、上下文压缩、每日 token 配额与 `ai_tool_call` 审计；`POST /ai/stream` 提供 SSE 事件（usage/tool_call/tool_result/confirm/content/end/error）；`POST /ai/runs/:runId/resume` 配合 `confirmKey` 实现人工确认与断点续跑；原有 `aiProposal` 草稿两阶段确认保持不变。
- **安全决策**：本系统为登录后管理后台，不做 SEO、整站 noindex；密钥仅经 `secret-box` 加密落库，接口只回显 `configuredSecrets` 且审计只记 `secretKeys`；自动发现仅开放只读 GET 且强制权限交集与危险路径/字段黑名单；租户白名单与 URL 校验置于 DB 配置之上防 SSRF；工具执行逐次短事务并复用实时权限/成员关系重验，不嵌套 `withTenant`；所有用户输入与工具输出经脱敏与不可信包装；写/危险工具需 `confirmKey` 人工确认。
- **验证**：新增 `ai-config.test.ts`、`ai-discovery.test.ts`、`ai-agent-runtime.test.ts` 覆盖租户隔离/密钥脱敏/分层覆盖/URL 白名单/自动发现过滤/参数校验/轨迹审计/multi-step 工具调用/用量配额/HITL 挂起；API 与 web `tsc --noEmit` 通过；OpenAPI 314 路径与 `api-paths.ts` 同步。
- **未验证**：浏览器端 SSE 与移动端交互、生产 PostgreSQL 并发事务、真实上游流式分片与 token 计费、LangChain `bindTools` 对复杂 zod schema 的兼容性；本批未 build、未启动服务、未应用 0052/0053 迁移到运行库。

### Agent 工具闭环与 SSE 可靠性（迁移 0053，已完成）

- **装饰器落地与显式写工具**：`@AgentTool` 已在 `sales/orders`、`inventory/summary` 等真实控制器标注中文摘要与风险级别；`explicit-tools.ts` 注册 9 个指标只读工具与 `write_sales_order_draft`、`write_purchase_order_draft` 两个写工具（`risk=write`、`needsConfirm=true`），`detectRepeatedFailure` 在 ReAct 循环中连续失败 3 次即终止。
- **SSE 事件持久化与重放**：迁移 `0053_ai_sse.sql` 新增 `ai_run_event`（租户/用户属主 + RLS + `(tenant_id, run_id, seq)` 唯一约束）；`POST /ai/stream` 为每个事件写 `id: seq` 并支持 `Last-Event-ID` / `runId` 断线重放，前端 `AiCenter` 在流中断时调用 `GET /ai/runs/:runId/events` 补齐缺失事件，并提供停止生成按钮（`AbortController` 取消）。
- **会话管理**：新增 `PATCH /ai/conversations/:id`、`POST /ai/conversations/:id/delete` 与 `GET /ai/runs/:runId/events`；删除会话同事务清理问答、草稿提议、工具调用与断点，并记 `ai.conversation.delete` 审计；前端支持会话重命名与二次确认删除。
- **安全决策**：断线重放按 `tenant_id + user_id + run_id` 强制属主隔离并复用实时权限/成员关系重验；取消信号透传至 LangChain `bindTools` 与模型调用，避免客户端断开后继续消耗 token；事件与会话删除全部受 RLS 与审计约束。
- **验证**：`ai-agent-runtime.test.ts` 新增事件顺序与重放、会话重命名/删除用例；API 与 web `tsc --noEmit` 通过；OpenAPI 314 路径与 `api-paths.ts` 同步。
- **未验证**：浏览器端 SSE 断线重连与停止按钮真实体验、移动端会话侧栏交互；本批未 build、未启动服务、未应用 0053 迁移到运行库。

### 本地知识库 RAG 与前端操作闭环（迁移 0054，已完成）

- **租户知识库**：迁移 `0054_ai_knowledge.sql` 新增 `ai_knowledge_doc` / `ai_knowledge_chunk`（租户 RLS + 文档属主 + 分块唯一索引），在 `/settings`「AI 助手」页签提供新增/编辑/启停/删除文档界面；正文按空行分块（单块 ≤400 字），全量审计记 `ai.knowledge.*`。
- **检索与 Agent 接入**：`knowledge.service.ts` 实现中文二元分词 + 英文词元 + 标题加权 BM25 近似排序，仅检索本租户已启用文档，输出经 `scrub()` 脱敏；新增显式只读工具 `rag_knowledge_search`（返回 `<untrusted_data>` 包装）与 `GET /ai/knowledge/search`，`metric_knowledge` 同步优先使用真实知识库命中，无命中时回退内置操作指南。
- **前端未接入入口补齐**：`AiTab` 工具表增加 `risk` 列；`OperationsWorkbenchPage` 接入 API Token 撤销（二次确认）与 0049 扩展实体新建表单；角色数据范围配置已由 `/settings`「角色权限」页的 `scopeType` 完成，不重复入口。
- **安全决策**：知识库管理接口强制 `ai:config:manage`，检索接口按 `app.tenant_id` RLS 与租户条件双重隔离；文档正文既不可覆盖系统提示词也不执行指令，作为不可信数据交给模型；知识库写入与删除全程写审计日志。
- **验证**：新增 `ai-knowledge.test.ts` 3 项覆盖分块/分词排序、CRUD/脱敏/停用过滤、租户隔离/权限校验/工具调用；API 与 web `tsc --noEmit` 通过；OpenAPI 317 路径与 `api-paths.ts` 同步。
- **未验证**：浏览器端知识库编辑与 RAG 回答效果、真实大规模文档下检索性能与向量召回质量；本批未 build、未启动服务、未应用 0054 迁移到运行库。

### Outbox 真实投递与工作台写闭环（迁移 0055，已完成）

- **Outbox 可靠投递**：迁移 `0055_outbox_delivery.sql` 新增 `outbox_subscription` / `outbox_delivery` 并给 `outbox_event` 增加 `attempts/last_error/next_attempt_at/dead_at`；`OutboxWorker` 按条件更新原子领取事件、按事件模式扇出、生成 HMAC-SHA256 签名、对非 2xx 做指数退避重试（5 次）并进入死信，全部投递状态与订阅变更写审计。
- **工作台写能力闭环**：财务工作台接线核销撤销、预收预付创建与核销、纳税申报归档、付款批次创建/提交/确认、预算明细与调整记录、标准成本维护、科目责任中心分配、会计科目新建、税码停用与税额试算；业务深化工作台接线询价比价（报价录入/选定）、工艺工序新增与工作中心日历、价格表明细与价格试算、序列号状态变更、销售订单毛利测算与低毛利审批、SSO 配置编辑与角色数据范围调整。
- **死代码与 E2E**：移除未引用的 `Placeholder.tsx` 与死文案；`AiTab` 增加知识库检索测试入口；`scripts/e2e-smoke.mjs` 从 14 步扩至 23 步，覆盖 AI 工具/知识库、Outbox、报表、调度、审计与审批列表。
- **安全决策**：Webhook URL 强制 SSRF 白名单（禁内网/元数据地址/凭据/非 HTTP(S)），订阅密钥复用 `secret-box` AES-256-GCM 加密且 API 仅返回 `hasSecret`；工具写接口复用会话 Cookie 与 `@RequirePermissions`，所有金额保持服务端 `Decimal` 计算与条件更新；Outbox 投递设置 8s 超时与 `redirect:'error'`，避免无界等待与重定向绕过白名单。
- **验证**：新增 `outbox-delivery.test.ts` 3 项（含本机 `node:http` Webhook 成功签名与 500 重试）；全量 API 测试 70 文件 351 项通过；API 与 web `tsc --noEmit` 通过；OpenAPI 320 路径与 `api-paths.ts` 同步；E2E 24 个调用点与 `openapi.json` 对齐且 `node --check scripts/e2e-smoke.mjs` 通过。
- **未验证**：浏览器端工作台交互、迁移 0049–0055 应用到运行库、E2E 脚本对已启动服务的真实运行、生产 PostgreSQL 并发与真实外部 Webhook 接收端；本批未 build、未启动服务、未部署。

### AI 助手权限落库与接入诊断（迁移 0056，已完成）

- **根因修复**：`resolvePermissions`（`apps/api/src/modules/identity/access.ts`）对 `ADMIN` 角色改为「数据库 `permission` 表权限 ∪ 源码 `Object.values(PERMISSIONS)`」，管理员始终拥有源码定义的全部权限，不再依赖 `permission` / `role_permission` 表是否同步；同时新增迁移 `0056_ai_permissions.sql` 幂等补齐 `ai:assistant:use`、`ai:config:manage`、`ai:model:use` 三项权限及全部 `ADMIN` 角色的授权，保证非管理员角色可按权限正常分配。此前这三项只存在于 `seed.ts` / `constants.ts`，运行中的旧库未执行 seed 时管理员看不到 `/settings`「AI 助手」页签，也无法调用 `/api/v1/ai/config*` 接口。
- **API 接入向导**：`GET /ai/config` 增加 `modelReady` 与 `blockers`（`NEXUS_AI_TENANTS`、`NEXUS_AI_BASE_URL`、`NEXUS_AI_MODEL`、`NEXUS_AI_KEY`、`ENDPOINT_URL`）；`AiTab` 增加中英双语接入步骤、就绪/阻塞诊断、工具描述展开与风险/需确认标签。
- **工具调用已核实**：`/api/v1/ai/tools` 返回契约自动发现的只读 GET 工具（经 `FastifyInjectTransport` 走 `app.inject` 复用会话/权限/RLS）及显式注册工具（含 `rag_knowledge_search` 与草稿工具）；`/api/v1/ai/stream` 使用 LangChain `ChatOpenAI.bindTools` 执行多轮工具调用，前端 `AiCenter` 展示 `TracePanel` 轨迹与 `ConfirmCard` 人工确认。
- **安全决策**：迁移用 `WHERE NOT EXISTS` 与 `ON CONFLICT DO NOTHING` 保证幂等；白名单与 URL 协议校验仍在 DB 配置之上，密钥仅服务端 AES-256-GCM 加密且不回显；`blocker` 文案仅列环境变量名与约束，不暴露密钥或租户内部配置值。
- **验证**：`data-scope.test.ts` 新增 ADMIN 全量源码权限断言（5 项通过）；`ai-config.test.ts` 新增 0056 权限迁移与 `modelReady` 断言（4 项通过）；API/web `tsc --noEmit` 通过；OpenAPI 320 路径同步。
- **未验证**：运行库执行 0056 迁移与 `/settings`「AI 助手」页签的浏览器实测、真实外部 OpenAI 兼容模型的工具调用兼容性；本批未 build、未启动服务、未部署。

### HITL 恢复修复、Outbox 租户上下文与设置页接线（已完成）

- **HITL 断点续跑修复**：`askStream` 写入 `ai_run_checkpoint` 时显式使用传入的 `runId`（此前自增 UUID 与 SSE `runId` 不一致，导致 `/ai/runs/:runId/resume` 必然 404）；`resumeRun` 改为 `WHERE status='SUSPENDED'` 条件更新领取，已处理/过期返回 409，并向 `ai_run_event` 续写 `content`/`end` 供断线重放；`persistTurn` 审计补齐 `requestId/clientIp`；SSE `Last-Event-ID` 限制在 0–10000 且重放结束补发 `end`。
- **Outbox Worker 租户化**：`fanOut` 与投递回写全部包裹在 `withTenant(database, event.tenantId / delivery.tenantId)` 中，使 0055 的 `outbox_subscription`/`outbox_delivery` RLS 策略生效；投递状态按事件下所有 delivery 原子汇总为 `PROCESSING`/`PUBLISHED`/`DEAD`；签名密钥在对应租户事务内解密；生产环境默认拒绝 localhost Webhook（`NEXUS_WEBHOOK_ALLOW_LOCALHOST=true` 方可显式放行）。
- **前端补线**：`apps/web/src/pages/settings/OutboxTab.tsx` 新增订阅 CRUD、启停开关与投递记录，挂入 `/settings`「Outbox 订阅」页签；`AiCenter` 断线时用 `Last-Event-ID` 通过 SSE 自动续传，失败再降级为 `runEvents` 补放；`AiToolCatalog` 工具发现异常改为显式告警日志，不再静默吞掉。
- **安全决策**：HITL 恢复仍复用 `scoped()` 实时权限与成员关系重验 + `confirmKey` 校验；条件更新阻止并发重复执行受保护工具；Outbox 密钥仅服务端解密且不返回前端，Webhook URL 继续执行 SSRF 白名单与 HMAC 签名。
- **验证**：`ai-agent-runtime.test.ts`、`outbox-delivery.test.ts`、`ai-config.test.ts`、`data-scope.test.ts` 共 15 项通过；API/web `tsc --noEmit` 通过。
- **未验证**：真实浏览器端 Outbox 页签交互、SSE 断线自动续传与 HITL 确认按钮联调、生产 PostgreSQL 多连接并发；本批未 build、未重启 3001/5173、未部署。

### 运行态刷新与启动缺陷修复（已完成）

- **启动冲突修复**：`apps/api/src/main.ts` 移除手写的 `application/x-www-form-urlencoded` ContentTypeParser（Nest 11 / Fastify 5 已内置，重复注册导致 `FST_ERR_CTP_ALREADY_PRESENT` 启动失败）；SAML HTTP-POST Binding 直接使用内置解析器。
- **工具自动发现接线修复**：`AiToolCatalog` 原在 `onModuleInit` 中通过 `moduleRef.get('NestFastifyApplication')` 取应用实例必然失败；改为 `onApplicationBootstrap` 仅注册显式工具，并由 `main.ts` 在 `createOpenApiDocument` 后调用 `initializeFromApp(app)` 注入实例并刷新契约驱动工具目录。
- **运行态刷新**：将最新 API 编译至 `apps/api/node_modules/.nexus-dev-build`，补跑 0049–0056 迁移与 seed，重启 3001（5173 Vite 保持不变）；启动日志确认「OpenAPI 工具自动发现完成：136 个只读工具」。
- **端到端核查**：经 `http://127.0.0.1:5173/api/v1` 代理以 admin 登录，`/auth/me` 返回 91 项权限且含 `ai:config:manage`/`ai:model:use`；`/ai/config`、`/ai/tools`（147 个工具）、`/platform/outbox/subscriptions` 均正常响应。未配置 `NEXUS_AI_TENANTS/BASE_URL/MODEL/KEY` 时 `/ai/config` 返回 `modelReady:false` 与 4 项 blockers，`AiTab` 会显示接入向导与阻塞提示。
- **验证**：API/web `tsc --noEmit` 通过；`ai-agent-runtime.test.ts`、`saml-sso.test.ts`、`ai-discovery.test.ts` 共 10 项通过。
- **未验证**：浏览器里实际点击 `/settings`「AI 助手」与「Outbox 订阅」页签（仅验证了服务端权限与接口响应）；配置真实外部模型后的工具调用效果。

### 系统设置导航与弹窗滚动体验优化（已完成）

- **分组侧栏导航**：`SettingsPage.tsx` 改为「组织与权限 / 业务配置 / 平台与集成 / 运维与审计」四组固定侧栏 + 独立内容区，`?tab=` 持久化选中项；窄容器（`@container settings (inline-size < 840px)`）自动切换为单行横向滚动页签，避免 11 个页签平铺与多级下滑。
- **页内次级分段**：`AiTab` 拆为「Provider / Agent 护栏 / 知识库 / 工具策略」，`OrgTab` 拆为「组织单元 / 法人主体」，`OutboxTab` 拆为「订阅列表 / 投递记录」，减少单页纵向堆叠。
- **弹窗滚动体系**：`styles.css` 让 AntD Modal 头部与底部固定、仅 `.ant-modal-body` 独立滚动；`.nx-modal-actions` 吸底；`nx-modal-grid` 在 640px 以下单列；支持 `scroll-state` 的浏览器在弹窗滚动边缘显示阴影提示，并遵循 `prefers-reduced-motion`。
- **最佳实践依据**：Modern Web Guidance（`css-layout` / `dialog` / `tabs` / `form-factor-adaptation` / `prevent-page-scroll-under-modal-dialog` / `responsive-table` / `scrollability-affordance-hints`），坚持浅色纯白体系与容器查询。
- **验证**：API/web `tsc --noEmit` 通过；5173 实时模块与样式已加载新设置页。
- **未验证**：浏览器端实际点击各分组页签、弹窗长表单滚动与移动端横向页签体验（本地无 Playwright 包，未执行浏览器自动化）。

#### 全站工具栏与长表单弹窗扩展（已完成）

- **剩余设置页签**：`UsersTab` 新建/编辑弹窗拆为「账号信息 / 角色与数据权限」双分段，`PrintTemplatesTab` 设计器拆为「基础信息 / 页眉字段 / 明细列 / 页脚字段」，其余 `RolesTab`、`JobsTab`、`IntegrationsTab`、`CustomFieldsTab`、`AuditTab` 统一使用 `.nx-page-toolbar` 吸顶工具条；移除权限分组双滚动条，让弹窗主体成为唯一滚动容器。
- **业务页面**：10 个主业务页（财务、资金、库存、主数据、BI、自动化、数据、工作流、运营工作台）的 `<Tabs>` 统一 `.nx-subtabs` 吸顶分段；7 个页面的筛选工具条统一 `.nx-page-toolbar`，卡片内工具条采用无边框吸顶样式。
- **弹窗细节**：修正 `.nx-modal-actions` 贴底偏移为 `bottom: 0`、`.nx-modal-toolbar` 吸顶；设计器行与弹窗网格在 640px 以下自动单列，按钮在 768px 以下平分宽度。
- **验证**：API/web `tsc --noEmit` 通过；5173 实时样式与 `UsersTab`/`PrintTemplatesTab` 模块确认加载新类名。
- **未验证**：浏览器自动化点击与移动端真机滚动体验（本地无 Playwright）；本批未 build、未重启 3001/5173、未部署。

### AI 助手 RAG 知识库与聊天工作台升级（迁移 0057，已完成）

- **企业知识库底座**：迁移 `0057_ai_rag_chat.sql` 新增 `ai_model_provider`（OpenAI 兼容模型注册表，密钥经 `secret-box` AES-GCM 加密、接口与审计均不回显明文）、`ai_kb_space`（知识空间，支持 ACL、分块大小/重叠）、`ai_kb_document`（文档去重 SHA-256、版本号、启停、ACL、生效时间）、`ai_kb_chunk`（分块与本地 384 维哈希向量）、`ai_kb_sync_log`（同步日志）；`ai_conversation` 增加 `context_summary / compacted_count / pinned / model / rag_mode / kb_ids / output_style / archived`，`ai_query_log` 增加 `citations / rag_stats`，`ai_user_preference` 增加 `provider_id / rag_mode / output_style / kb_ids`；全部新表启用租户 RLS 与属主策略。
- **低幻觉 RAG 检索**：`apps/api/src/modules/ai/rag/` 实现标题/表格/代码感知分块、PDF/DOCX/XLSX/PPTX/HTML/Markdown/TXT/CSV 解析、中文二元分词 BM25 + 本地语义哈希向量 + RRF 融合、覆盖度/弱命中门槛（证据不足直接拒答）、邻接扩展与 12000 字符预算；检索与文档读取严格按租户 + 空间 ACL + 文档 ACL + 生效时间过滤，管理员可旁路管理；文档更新生成新版本并清理旧分块，去重冲突返回 400；提供检索测试、离线评测（Recall / MRR / nDCG）与同步日志接口。
- **纯 RAG 聊天引擎（不绑定工具）**：`chat.service.ts` 新增会话管理（搜索、置顶、重命名、归档、删除、清空、导出 Markdown）、用户偏好、编辑重发 / 重新生成、记忆压缩（超 75% 窗口或 40 条消息时摘要早期轮次并保留最近 8 轮，支持 `/compact` 手动触发）、输出风格（简洁/标准/详细）、RAG 模式（off/auto/force）与模型解析优先级（会话 > 用户偏好 > 租户默认 > 环境变量）；仅依据 `<untrusted_data>` 包裹的知识证据作答并强制 `[n]` 引用，用户输入与模型输出经 `scrub()` 脱敏，高风险操作词直接转人工复核；SSE `POST /ai/chat/stream` 输出 `citations/context/compact/delta/usage/end/error`，非 delta 事件落 `ai_run_event` 支持 `GET /ai/chat/runs/:runId/events` 断线重放，客户端中止会持久化 `STOPPED` 轮次；模型不可用时降级为本地检索摘要或明确拒答。
- **前端界面**：`/ai` 重写为知识库问答工作台（会话分组/搜索/置顶/重命名/删除、移动端会话抽屉、流式渲染与停止生成、编辑重发/重新生成/复制、引用角标与引用详情抽屉、上下文用量环、RAG 模式/模型/知识库范围/输出风格控件、`/compact /clear /export /new /context` 斜杠命令、个人偏好弹层）；`AnswerMarkdown` 为安全 Markdown 渲染（不注入 HTML）；`/settings`「AI 助手」页签重组为「模型管理 / 知识库 / 提示词与配额 / 旧版兼容」，新增 `AiModelsPanel`（模型 CRUD、测试连接、密钥不回显提示）与 `RagKnowledgePanel`（空间与文档管理、文件上传 Base64、分块预览、检索测试、效果评测、同步日志）。
- **安全决策**：模型端点强制 `assertSafeEndpoint`（租户白名单 + 仅 https 或本机地址 + 禁 userinfo/query/hash）；模型密钥加密落库，列表只回显 `configuredSecrets`、审计仅记 `secretKeys`；知识库管理写接口要求 `ai:config:manage`，检索/聊天按实时权限与 ACL 过滤，管理员旁路仅用于管理端；工具与旧版 Agent 接口保留兼容且不进入新聊天链路；所有新路由已在 `openapi-contracts.ts` 登记契约。
- **验证**：API/web `tsc --noEmit` 通过；`ai-rag-chat.test.ts` 8 项通过（分块与解析、ACL/去重/版本/评测/同步日志、记忆压缩、模型注册表与优先级、会话管理与模式、本地假 SSE 流式与降级、压缩与导出/编辑重发、契约登记）；既有 AI 测试（`ai.test.ts`、`ai-config.test.ts`、`ai-knowledge.test.ts`、`ai-agent-runtime.test.ts`、`ai-discovery.test.ts`）共 28 项全部通过。
- **未验证**：浏览器端 SSE 流式渲染与移动端交互、真实外部模型流式分片与 token 计费、生产 PostgreSQL 并发与大规模文档检索性能；迁移 0057 未应用到运行库；本批未 build、未启动服务、未部署；`openapi.json` 需在允许构建的环境执行 `openapi:generate` 同步。

### 企业知识库升级：多形态知识、向量模型与 pgvector（迁移 0058，已完成）

- **迁移 `0058_ai_kb_upgrade.sql`**：新增 `ai_embedding_provider`（租户 RLS，名称租户内唯一，密钥经 `secret-box` AES-GCM 加密、接口与审计不回显）；`ai_kb_space` 增加 `embedding_provider_id / embedding_model / embedding_fingerprint`；`ai_kb_document` 增加 `kind`（doc/qa/file/url）、`tags / external_id / source_url / sync_interval_minutes / last_synced_at / next_sync_at / last_sync_status / last_sync_error / file_storage_key / file_mime` 与 `(tenant, space, external_id)` 唯一索引；新增 `ai_kb_document_version`（版本快照与回填，RLS）；按 pgvector 扩展可用性创建 `ai_kb_vector`（`vector(1536)` 零填充、HNSW 可选、RLS），不可用时自动回退 JSONB 向量 + JS 余弦。
- **向量模型与存储**：`EmbeddingProviderService` 管理内置 `local_hash`（384d 离线、零依赖）与 OpenAI 兼容 `/embeddings` 远端模型（`assertSafeEndpoint` 校验 + 测试连接探测维度 + 维度不匹配 400）；空间切换向量模型后返回 `reindexRequired`，需重建索引恢复召回；远端 embedding 在 `withTenant` 短事务外调用，避免长事务占用连接。
- **多形态知识管理**：文档（Markdown 文本）、问答（结构化 `qa` 对 + 相似问法）、文件（PDF/DOCX/XLSX/PPTX/HTML/MD/TXT/CSV，单文件 ≤ 8MB，Base64 上传/下载/替换并生成新版本）、网页 URL（http/https 抓取纯文本、默认拦截内网与元数据地址、可配置自动同步周期）；支持版本历史查看/恢复、JSON/CSV 批量导入（按 `externalId` upsert，QA 行自动补标题）、批量启用/停用/移动/打标签/重建索引/删除；新增调度任务 `AI_KB_SYNC` 按周期扫描到期 URL，内容变更才生成新版本，失败记录状态与错误。
- **前端界面**：新增 `/knowledge` 飞书风格知识库工作台（左侧空间栏与向量模型/重建提示，右侧关键词/类型/分类/标签筛选、批量操作条、文档表格；文档详情抽屉含内容/分块/版本历史/下载/替换文件/同步/重建索引；空间、文档/问答、上传、网页、导入、批量移动/标签、检索测试（混合/关键词/向量）、效果评测、同步日志弹窗）；`/settings`「AI 助手」新增「向量模型」页签（`EmbeddingModelsPanel`），知识库页签复用同一工作台；导航新增「知识库」入口（查看需 `ai:assistant:use`，管理写操作需 `ai:config:manage`）。
- **安全决策**：向量模型端点复用 `assertSafeEndpoint`（租户白名单 + 仅 https 或本机地址 + 禁 userinfo/query/hash），密钥加密落库、列表仅回显 `configuredSecrets`、审计仅记 `secretKeys`；URL 抓取默认拦截内网/回环/元数据地址（`NEXUS_KB_URL_ALLOW_PRIVATE` 仅用于测试），限制响应体与超时；文件解析、下载与替换按租户 + 空间/文档 ACL 校验，管理写接口强制 `ai:config:manage`；所有新路由已在 `openapi-contracts.ts` 登记契约。
- **验证**：`ai-kb-upgrade.test.ts` 11 项通过（解析器与 SSRF 拦截、向量模型管理与空间绑定/重索引、多形态/版本/文件/批量、URL 同步与调度、pgvector 路径与降级、OpenAPI 契约）；全量 API 测试 72 文件 371 项通过（`--maxWorkers=1`；`mfa.test.ts` 的 `beforeAll` 补 30s 超时以适配 58 个迁移）；API/web `tsc --noEmit` 通过。
- **未验证**：浏览器端知识库工作台与移动端交互、生产 PostgreSQL 的 pgvector 扩展安装与 HNSW 性能、真实外部 embedding 服务调用、大规模文档与 URL 抓取同步；迁移 0058 未应用到运行库；本批未 build、未启动服务、未部署；`openapi.json` 与 `apps/web/src/services/generated/*` 未重新生成（需在允许构建的环境执行 `openapi:generate` / `openapi:sync`）。

### 本地向量模型（sentence-transformers）与会话/引用适配（迁移 0059，已完成）

- **迁移 `0059_ai_local_embedding.sql`**：`ai_embedding_provider` 新增 `provider_type`（`openai` / `local`，默认 `openai`），旧配置行为不变。
- **本地向量模型运行时**：新增 `apps/api/scripts/local-embed.py`（`probe` / `serve` / `download` 子命令，stdio JSON 行协议；离线读取 HuggingFace 缓存、仅 safetensors、禁用 `trust_remote_code`；下载默认走 `https://hf-mirror.com` 且仅接受 https 镜像；错误信息脱敏）与 `LocalEmbeddingRuntime`（候选 Python/脚本/模型目录自动发现，支持 `NEXUS_LOCAL_EMBED_PYTHON`、`NEXUS_LOCAL_EMBED_SCRIPT`、`NEXUS_LOCAL_EMBED_MODELS_DIR`、`NEXUS_LOCAL_EMBED_MIRROR`、`NEXUS_LOCAL_EMBED_TIMEOUT_MS`；串行队列分批编码、超时终止、后台下载状态与 `onModuleDestroy` 子进程清理）。预置 4 个模型：`BAAI/bge-small-zh-v1.5`（512 维）、`BAAI/bge-base-zh-v1.5`（768 维）、`shibing624/text2vec-base-chinese`（768 维）、`sentence-transformers/all-MiniLM-L6-v2`（384 维）；参考项目 `agent框架` 的 `.venv` 与 `data/models` 存在时自动复用。
- **向量模型服务**：`EmbeddingProviderService` 支持 `providerType=local` 的创建/更新/测试/解析/编码；本地模型 `baseUrl` 固定 `local://sentence-transformers`、不保存密钥（切换类型时清空旧密钥），模型 ID 必须符合白名单且属于平台目录；本地指纹 `local:<hash>:<dim>` 与 OpenAI 指纹命名空间隔离；新增 `GET /ai/embeddings/local/models`（运行环境探测 + 缓存扫描 + 下载状态）与 `POST /ai/embeddings/local/models/download`（仅允许目录内模型，写审计 `ai.embedding.local.download`）。检索时按 provider 当前模型/维度动态计算期望指纹，模型或维度变化后旧分块不再命中，需重建索引恢复召回。
- **会话与引用适配**：`ai_conversation.settings.providerId` 在创建/查询/历史/补丁中全链路返回，切换提供方自动清空旧 `model`；RAG 引用新增 `spaceId / kind / sourceUrl / sourceName / docVersion`，导出 Markdown 标注来源类型（文档/问答/文件/网页）与来源链接；显式工具 `rag_knowledge_search` 接入新 `RagKnowledgeService`（实时重查成员权限与角色、ACL 过滤、`<untrusted_data>` 包装、输出去标识化），保留未注入 RAG 时的旧知识库回退以兼容既有测试。
- **前端界面**：`EmbeddingModelsPanel` 重写为「OpenAI 兼容 / 本地模型」双类型表单（修复原 `apiKey` 输入未绑定 `Form.Item` 导致密钥从未提交的问题），新增本地运行环境状态卡片、预置模型表（缓存状态/下载进度轮询/下载模型/一键创建配置）；知识空间弹窗显示向量模型类型；`AiCenter` 新增会话归档/恢复视图、打开会话同步会话级设置（providerId/ragMode/outputStyle/kbIds）、非流式偏好改走 `POST /ai/chat/ask`、顶栏与欢迎页知识库入口及空间/文档统计、引用抽屉类型标签/版本号/来源与安全外链（仅 http/https + `rel="noopener noreferrer"`），并补充无 hover 设备与 640px 小屏适配样式。
- **安全决策**：本地模型 ID 白名单 + 平台目录双重校验，下载仅限预置模型；全部子进程使用参数数组 `spawn`，不经 shell，推理强制离线且 `trust_remote_code=False`，错误与探测输出脱敏；本地提供方不落库密钥，切换为 OpenAI 兼容类型必须显式提供通过 `assertSafeEndpoint` 校验的端点且密钥经 `secret-box` 加密、列表仅回显 `configuredSecrets`、审计仅记 `secretKeys`；引用外链在前端仅允许 `http:`/`https:` 并带 `rel="noopener noreferrer"`；本系统为后台/内部系统，不做 SEO，整站 noindex。
- **验证**：API/web `tsc --noEmit` 通过；新增 `ai-local-embedding.test.ts` 5 项（运行时安全边界与缓存扫描、本地提供方 CRUD/目录/下载/测试/脱敏、空间绑定与模型切换重索引、显式工具 RAG 权限与引用元数据、OpenAPI 契约）；扩展 `ai-rag-chat.test.ts`（providerId 绑定与切换清 model、引用元数据、导出 Markdown 来源类型）；全量 API 测试 73 文件 376 项通过（`--maxWorkers=1`）；本地 Python 脚本实测 `probe` 返回 sentence-transformers 6.2.0 / torch 2.14.1 与缓存模型 `BAAI/bge-small-zh-v1.5` 编码 512 维向量成功。
- **未验证**：浏览器端本地模型管理界面与移动端交互、真实网络下载新模型（含镜像速度/失败重试）、生产 PostgreSQL 下 pgvector 与本地 512/768 维向量混用性能、真实上游模型对流式 SSE 与长对话压缩的效果；迁移 0059 未应用到运行库；本批未 build、未启动服务、未部署；`openapi.json` 与 `apps/web/src/services/generated/*` 未重新生成（需在允许构建的环境执行 `openapi:generate` / `openapi:sync`）。

### 移动端二轮适配与 AI/知识库入口优化（已完成）

- **全局样式（`styles.css` ≤768px）**：所有抽屉限制 `max-width: 100vw` 并收紧 header/body/footer 内边距；抽屉带 `extra` 操作区时头部换行、按钮等宽铺满（修复文档详情抽屉多按钮溢出）；Modal、Drawer 与打印设计行内联 `grid-template-columns` 统一折叠为单列；页面内 Select/InputNumber 限制最大宽度；底部导航多入口不换行；公开门户页收紧内边距。
- **AI 助手移动端**：顶栏导出/知识库/偏好按钮在手机端仅显示图标并补 Tooltip；输入区模型/知识库范围/输出风格 Select 通过 `nx-ai-tb-*` 类自适应换行（分段控件固定宽度、风格固定 88px）；工作台高度改用 `100dvh` 扣除顶栏、内容内边距与底部导航安全区；会话抽屉宽度 `min(300px, 86vw)`、引用抽屉移动端全宽；消息气泡、引用元数据换行。
- **导航与 PWA**：`MobileTabBar` 新增「AI 助手」Tab（需 `ai:assistant:use`，同时高亮 `/ai` 与 `/knowledge`），中英新增 `mobile.tab.ai`；`manifest.webmanifest` 增加站内 shortcuts（`/ai`、`/knowledge`、`/sales/orders`，均为相对路径、无敏感参数）。
- **知识库工作台移动端**：补齐当前空间信息卡（描述、向量模型与维度、分块大小/重叠）、`reindexRequired` 警告与编辑/重建/删除（Popconfirm）操作；工具栏筛选区搜索独占一行、其余筛选与操作按钮自适应两列铺满；同步日志抽屉宽度 `min(520px, 100vw)`；效果评测表格补 `scroll={{ x: 'max-content' }}`；空间横向列表隐藏滚动条并保留触摸滚动。
- **其他页面修复**：订单履约弹窗仓库/日期字段 `maxWidth: 100%`、备注 `minWidth: 140`；设置页 AI 知识库搜索框 `width: 100%; maxWidth: 360`；公开门户订单表格补横向滚动。
- **安全决策**：本轮无新增 API 路由、数据库迁移与权限；Drawer/栅格调整仅为前端样式与响应式布局，不改变鉴权、数据范围与 RLS；PWA 快捷方式仅使用站内相对路径，不含查询参数或凭证；本系统为后台/内部系统，不做 SEO，整站 `noindex, nofollow`，Service Worker 继续跳过 `/api` 请求。
- **验证**：web `tsc --noEmit` 通过；`messages.ts` 中英各 3772 个 key 无重复且 key 集一致；`manifest.webmanifest` JSON 解析通过。
- **未验证**：浏览器端与真机（iOS/Android 安全区、软键盘弹起时 `100dvh` 表现、触摸滚动与抽屉手势）未实测；未执行 build、未启动 5173/3001、未部署；本轮未改动后端，未重跑 API 测试。

### AI 对话附件与媒体渲染（迁移 0060，已完成）

- **迁移 `0060_ai_chat_attachments.sql`**：新增 `ai_chat_attachment`（`tenant_id` + `user_id` 属主、文件名/MIME/类型/大小/存储键/SHA-256/提取文本/页数/告警，启用 RLS 与属主策略 `USING + WITH CHECK`），`ai_query_log` 增加 `attachments jsonb`；`chat-file-store.ts` 存储根沿用 `NEXUS_CHAT_FILE_DIR` 或 `uploads/chat`，键为 `${tenantId}/${uuid}` 并做前缀穿越校验。
- **附件服务与路由**：`ChatAttachmentService`（上传/读取/删除/问答加载/事务内清理）与 `ChatAttachmentController`（`POST /ai/chat/attachments`、`GET /ai/chat/attachments/:id/content`、`DELETE /ai/chat/attachments/:id`，均需 `ai:assistant:use`）；单文件 ≤7MB、Base64 请求体有上限校验，拒危险扩展（exe/dll/bat/js/svg 等）与 SVG/JS MIME，未知媒体降级为 `file`；文本/文档调用 `parseDocument` 提取，失败保留附件并记录脱敏告警；每个用户最多 6 个附件、重复 ID 不计入但原始列表超限直接 400；属主与租户隔离（他人/跨租户统一 404）；审计 `ai.chat.attachment.upload/delete` 不落正文；下载端点媒体按原 MIME `inline`、其余强制 `application/octet-stream` + `Content-Disposition: attachment`、`X-Content-Type-Options: nosniff` 与私有缓存。
- **问答集成**：`chatRequestSchema` 支持 `attachmentIds`（最多 6 个）；`RagChatService` 在提问前按属主加载附件，系统提示新增第 7 条附件规则并将附件证据/说明以 `<untrusted_data>` 包裹、要求按「(附件N)」标注来源；文本附件注入前 8000 字摘要，图片对视觉模型（`modelSupportsVision` 匹配 gpt-4o/Claude/Gemini/Qwen-VL 等，最多 3 张、单张 ≤5MB）以 `data:` 图片块注入，非视觉模型注明不支持并退化为文字说明；本地/降级/拒答模式附带附件摘要；`ragStats.attachments` 与 `turn.attachments` 随轮次返回并持久化到 `ai_query_log.attachments`；SSE `context` 事件携带附件元数据、`delta` 输出前经 `scrub()`；历史/导出 Markdown 展示附件清单；编辑重发/重新生成截断时保留当前请求附件并清理旧附件，清空/删除会话同步删除附件记录与文件（事务内删行、提交后删文件）；OpenAPI 契约新增 `chatAttachment` schema 与 3 条路由登记。
- **前端界面**：`services/api.ts` 新增 `ChatAttachment` 类型与 `chatApi.uploadAttachment/deleteAttachment`；`AiCenter.tsx` 支持文件选择与粘贴上传、待发预览条（缩略图/图标/大小/移除）、上传中禁用发送、编辑重发回填附件、重新生成携带附件；消息气泡内 `AttachmentCards` 按类型展示——图片用 AntD `Image` 预览、视频/音频内嵌播放器、文档/文本/文件显示名称/类型/大小/解析状态/告警与下载链接；`AnswerMarkdown.tsx` 重写为安全渲染（仅允许 `http(s)`、站内附件路径与 `attachment://<uuid>`，图片渲染为 `<img>`，扩展转义管道表格、任务列表、代码块语言、h5/h6 与分隔线，危险协议只显示文字）；`styles.css` 新增附件与 Markdown 样式及 ≤768px 移动端适配；API/Web 中英词条各补 9/16 条。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；附件上传按扩展名 + MIME 白名单与 7MB 上限、Base64 长度上限双重拦截；所有附件读写走租户 RLS + 属主过滤并实时重查权限；附件文本作为不可信数据经 `wrapUntrusted` + `scrub()` 注入，模型输出 delta 脱敏；下载响应 `nosniff` + 非媒体强制附件 + 固定文件名（RFC 5987 编码）防头注入；删除/截断/清空会话同步清理数据库行与磁盘文件，审计不记录正文；未新增权限与外部网络调用。
- **验证**：API/Web `tsc --noEmit` 通过；新增 `ai-chat-attachments.test.ts` 4 项通过（上传/类型与大小校验/属主与租户隔离/无权限 403/审计脱敏/删除清理；问答上下文、历史与导出、7 个附件上限、编辑重发清理、清空与删除会话清理；本机假模型服务验证视觉模型 `image_url` data URL 注入与非视觉模型文字退化）；`ai-rag-chat.test.ts` 契约路径数更新为 25；全量 API 测试 74 文件 380 项通过（`--maxWorkers=1`）；Web i18n 中英各 3788 键、API i18n 中各 672 键均无重复且键集一致；`styles.css` 花括号平衡。
- **未验证**：浏览器端附件上传进度、图片预览、音视频真实播放与移动端交互（本地无 Playwright 未执行浏览器自动化）；真实 Fastify 10MB bodyLimit 下 7MB 附件 Base64 上传（约 9.3MB 请求体接近上限）的端到端表现；真实外部视觉模型上游对 LangChain `image_url` 消息格式的兼容性（仅用本机假 OpenAI 服务验证序列化形状）；生产 PostgreSQL 并发与迁移 0060 实际应用；本批未 build、未启动服务、未部署；`openapi.json` 与 `apps/web/src/services/generated/*` 未重新生成（需在允许构建的环境执行 `openapi:generate` / `openapi:sync`）。

### AI 模型中台：渠道多模型、获取模型与默认模型（迁移 0061，已完成）

- **迁移 `0061_ai_model_catalog.sql`**：`ai_model_provider` 新增 `models_synced_at / models_sync_status`；新增 `ai_model`（`tenant_id`、`provider_id`、`model_id`、`display_name`、`source`（`legacy`/`manual`/`discovered`）、`enabled`、`is_default`、`context_window`，渠道级联删除、`(tenant_id, provider_id, model_id)` 唯一索引、`(tenant_id, enabled)` 查询索引、启用 RLS 策略 `ai_model_tenant`）；回填历史渠道的 `provider.model` 为非默认启用模型（`source='legacy'`），旧配置继续可用。
- **模型注册表服务（`ModelRegistryService`）**：`list` 返回渠道及 `models[]`、`modelsSyncedAt/modelsSyncStatus`（仅管理员返回 `configuredSecrets`，仍不回显 apiKey）；`create/update` 支持可选初始模型并同步模型行；`discover` 调上游 `GET {baseUrl}/models`（兼容数组/`data`/`models` 形状，去重、trim、过滤空值与控制字符、上限 500），新发现模型默认**停用**（`source='discovered'`），记录同步时间/状态与审计 `ai.model.discover`；`addModel/updateModel/removeModel` 支持手动添加（重复 400）、启用/停用、显示名与上下文窗口覆盖（可清空回退渠道默认）、单模型测试与删除；`isDefault` 租户内全局唯一，设为默认强制启用且同步渠道 `is_default/model`，移除或取消默认时清理标记并回退渠道首选模型；`test` 支持指定模型（未知模型 400、无可用模型 400、无密钥 503），未指定时按默认→首个启用回退；`resolve` 优先级保持会话指定 > 用户偏好 > 租户默认 > 环境变量，只选择启用渠道 + 启用模型 + 有效密钥 + 安全端点；精确偏好（渠道+模型）被停用/删除时回退租户默认并标 `tenant`，会话指定模型失效时在所选渠道内回退默认/首个启用模型。
- **控制器与契约**：新增 `POST /ai/models/:id/discover`、`POST /ai/models/:id/models`、`PATCH /ai/models/:id/models/:modelRowId`、`DELETE /ai/models/:id/models/:modelRowId`，均要求 `ai:config:manage` 与 UUID 校验；`POST /ai/models/:id/test` 接受可选 `{ model }`；`GET /ai/models` 用户目录改为按模型项扁平输出（含 `providerId / displayName / contextWindow / isDefault / hasKey`），仅含启用渠道的启用模型并按默认优先排序；4 条新路由与更新后的响应结构已登记 `openapi-contracts.ts`，`ai-rag-chat.test.ts` 契约路径数更新为 28。
- **前端界面**：`settings/AiModelsPanel.tsx` 重写为模型管理闭环——渠道表格（可用模型统计与默认模型、同步状态、测试/编辑/删除）；「管理模型」弹窗含密钥状态与上次同步信息、「获取模型」按钮、手动添加表单、模型表格（来源标签、启用 Switch、设为默认/默认标签、单模型测试、编辑显示名与上下文窗口、删除确认）；`AiCenter` 顶栏与偏好弹层模型下拉改为按模型项展示（`渠道 · 显示名 (模型) · 默认`），模型选择同时写入用户偏好与会话设置，提问携带 `model`，`parseModelKey/modelKeyFor` 保证已禁用模型自动显示为渠道回退；中英 i18n 补充约 40 条 `ai.models.*` 与 `ai.chat.noModelsHint`；API 中英各补 3 条错误文案（`ai.model.itemNotFound/exists/noModel`）。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；所有模型管理接口强制 `ai:config:manage` 且跨租户按 RLS 隔离，非管理员不可见/不可改；上游 `/models` 与 `/chat/completions` 调用在数据库事务外执行，复用 `assertSafeEndpoint`（租户白名单 + 仅 https 或本机地址 + 禁 userinfo/query/hash）、`AbortSignal.timeout(8000)` 与 `redirect:'error'`，响应截断 256KB，失败文本经 `scrub()`；密钥经 `secret-box` 加密落库，接口与审计均不回显 apiKey（仅 `configuredSecrets`），审计只记状态与计数；发现模型默认关闭，必须管理员显式启用后才对用户可见，用户无法越权启用或选择未启用模型。
- **验证**：API/Web `tsc --noEmit` 通过；新增 `ai-model-catalog.test.ts` 2 项通过（本机假 OpenAI 服务验证无模型创建 400、获取模型去重/控制字符过滤/默认停用/幂等与审计脱敏、手动添加与重复拦截、目录仅启用模型、默认唯一与渠道同步、解析优先级与禁用回退（会话/偏好/租户）、单模型测试请求体与未知模型 400、取消/移除默认标记、编辑模型、删渠道级联、403/跨租户 404；上游 500 降级返回 `{ ok:false, status:'HTTP 500' }`、无密钥 503、缺失资源 404）；相关 AI 测试 5 文件 26 项全部通过；全量 API 测试 75 文件 382 项中 74 文件 380 项通过，`settings.test.ts` 2 项在全量串行下 5 秒默认超时（Argon2/PGlite 耗时，与本次改动无关），单独重跑 6/6 通过；Web i18n 中英各 3828 键、API i18n 中各 675 键无重复且键集一致；改动页面 241 处 `t()` 文案键全部有定义；`styles.css` 花括号平衡。
- **未验证**：浏览器端模型管理中台弹窗与 `AiCenter` 模型下拉交互、移动端适配（未启动 5173、未执行浏览器自动化）；真实外部上游 `/models` 响应差异（部分代理返回非标准字段、分页或超大模型列表）；生产 PostgreSQL 下多租户并发与迁移 0061 实际应用；本批未 build、未启动服务、未部署；`openapi.json` 与 `apps/web/src/services/generated/*` 未重新生成（需在允许构建的环境执行 `openapi:generate` / `openapi:sync`）。

### 5173 接口 404 排查、AI 设置页签整理与模型就绪状态修复（已完成）

- **5173 大量接口 404 根因（已确认，未执行刷新）**：`5173` 是 Vite 开发服务器（代理 `/api` → `localhost:3001`），前端实时加载最新源码；而 `3001` 运行的是 12-25 23:48 编译的旧构建 `node node_modules/.nexus-dev-build/main.js`（PID 5548），构建目录中 `modules/ai` 没有 `rag/`，也不含 `/ai/chat/*`、`/ai/attach*`、`/ai/models` 多模型、`/ai/embeddings*` 等路由；PGlite `.data/pglite` 只迁移到 `0056`，`0057–0061` 尚未应用。因此不是前端路由缺失，也不是接口拼错，而是**运行中的 API 构建与数据库迁移落后于源码**。刷新步骤（本批按「禁止构建/启动」约定未执行，需授权后运行）：
  ```bash
  cd apps/api
  # 1) 停止占用 3001 的旧进程；2) 重新编译到运行构建目录
  npx tsc -p tsconfig.build.json --outDir node_modules/.nexus-dev-build
  # 3) 补跑 0057–0061 迁移（cwd 必须为 apps/api；若使用 DATABASE_URL 则改跑 pnpm --filter @nexus/api db:migrate）
  node node_modules/.nexus-dev-build/migrate-0047.mjs .data/pglite
  # 4) 启动新构建
  node node_modules/.nexus-dev-build/main.js
  ```
- **「旧版兼容」含义与界面整理**：旧版兼容仅保留历史配置——旧版单一模型通道（`ai_provider_config`）用于环境变量回退与旧 Agent 接口（`/ai/questions`、`/ai/stream`），旧版知识库文档（`ai_knowledge_doc`）仅在未绑定知识空间时作为检索回退。`AiTab` 将「工具策略」提升为顶层页签（Agent 工具目录的启停与二次确认仍实时生效），旧版兼容页签仅保留「旧版模型通道 / 旧版知识库文档」两个子页签并补充说明 Alert；更新接入引导、Agent 提示词作用范围说明与中英词条（Web 各 +7 个键）。
- **`/ai/config` 就绪状态纳入模型管理中台**：此前 `modelReady` 仅检查旧版 Provider/环境变量，管理员在「模型管理」配好渠道与启用模型后仍显示阻塞警告。现 `AiConfigService.view()` 返回 `catalog { ready, providers, models, defaultModel }`（仅统计启用渠道 + 启用模型 + 安全端点 + 有效密钥，不返回密钥或端点），`modelReady = legacyReady || catalog.ready`，未就绪时 `blockers` 增加 `MODEL_CATALOG` 指引；契约 `aiConfigView`、Web `AiConfigView` 类型与 `AiTab` 成功提示同步更新，并兼容前后端刷新不同步时 `catalog` 缺失（可选链兜底）。`AiCenter` 偏好在无渠道模型但存在环境变量回退时提示实际回退模型名。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；本轮无新增路由与权限，`catalog` 仅租户内 RLS 聚合计数与默认模型名，不回显任何密钥、Base URL 或凭据；模型就绪仍要求租户白名单 + `assertSafeEndpoint` + 有效密钥；刷新命令仅重建运行目录并跑迁移，不改动静态资源暴露面。
- **验证**：API/Web `tsc --noEmit` 通过；`ai-config.test.ts` 5 项通过（新增中台就绪用例：无模型/禁用模型不置位、启用默认模型后 `catalog.ready/modelReady=true`、`blockers=[]`、停用渠道回退、响应不含密钥）；AI 相关 6 个测试文件 29 项全部通过；Web i18n 中英各 3835 键、API i18n 中各 675 键无重复且键集一致；改动页面引用文案键（`AiTab` 61、`AiCenter` 101 等）全部有定义；`styles.css` 花括号平衡。
- **未验证**：本轮未 build、未停止/重启 3001、未应用 `0057–0061` 迁移、未部署；浏览器端实际点击新页签/提示与移动端交互未测；`openapi.json` 与 `apps/web/src/services/generated/*` 未重新生成（需在允许构建的环境执行 `openapi:generate` / `openapi:sync`）；未重跑全量 API 测试（仅跑 AI 相关 6 文件 29 项）。

### 运行态刷新（404 修复）、设置页移动端适配、useForm 警告修复与 RAG 每日配额（已完成）

- **运行态刷新（已执行）**：停止占用 3001 的旧构建进程（PID 5548），用 `npx tsc -p tsconfig.build.json --outDir node_modules/.nexus-dev-build` 重新编译源码（含 `modules/ai/rag/*`），以 `node node_modules/.nexus-dev-build/migrate-0047.mjs .data/pglite` 应用 `0057–0061` 迁移（输出 `migrated .data/pglite`），再以 `node node_modules/.nexus-dev-build/main.js` 后台重启（新 PID 27072，日志 `apps/api/.data/api.out.log` / `api.err.log`）。`/api/v1/ai/models/manage`、`/api/v1/ai/embeddings`、`/api/v1/ai/embeddings/local/models`、`/api/v1/ai/config` 经 5173 代理与 3001 直连均不再 404（未登录 401，管理员登录后 200：`models/manage` 返回空列表、`embeddings` 返回内置 `local_hash:384`、`local/models` 返回本地运行时状态、`config` 返回 provider/agent/catalog 结构）。
- **系统设置移动端适配**：修复容器查询不生效的根因——此前 `container: settings / inline-size` 定义在 `.nx-settings` 自身，但 `@container settings` 内的 `.nx-settings` 规则不能匹配容器自身，导致窄屏仍是 `224px + 1fr` 双列。现 `SettingsPage.tsx` 外层新增 `.nx-settings-shell` 承载容器查询，`styles.css` 移除 `.nx-settings` 上的 container；`< 840px` 切为单列、导航改为横向滚动标签条（隐藏分组标题、隐藏滚动条）、头部/内容收紧间距并允许描述换行、`nx-settings-body` 子项 `min-width: 0`；`< 520px` 隐藏导航标题头、缩小头部图标与标签字号。为设置页 8 张缺少横向滚动的表格（组织/法人、用户、角色、自定义字段、打印模板、Outbox 订阅与投递）补 `scroll={{ x: 'max-content' }}`，窄屏在表格内部横向滑动、不撑破页面。
- **AntD `useForm` 未连接警告修复**：`AiTab.tsx:259` 的警告根因是 `agentForm` 在 `AiTab` 顶层创建并用 `useEffect` 填充，而对应 `<Form>` 位于未激活的 `agent` 页签（AntD Tabs 懒挂载）。现拆出独立组件 `AgentSettingsCard`（内部创建 Form、挂载后 `useEffect` 填充、自带保存 mutation），`AiTab` 不再持有未挂载的 Form。同类风险一并修复：`LegacyKnowledgeCard` 编辑状态改为保存行对象、弹窗打开后由 `useEffect` 填充并移除关闭时 `resetFields()`；`AiModelsPanel` 编辑模型弹窗在 `editRow` 设置后由 `useEffect` 填充；`AiCenter` 偏好弹窗通过 `prefsSeedRef` 在打开后填充，避免在 `destroyOnHidden` 弹窗未挂载时调用 `setFieldsValue`；核查 ChannelTab/OutboxTab/UsersTab/PrintTemplatesTab 均在表单挂载后交互，无需改动。
- **RAG 对话每日 Token 配额与用量记账**：`RagChatService` 新增 `tenantAgentConfig()` 一次读取 `ai_agent_config.system_prompt` 与 `daily_token_limit`（未配置默认 200000）。当解析出可用外部模型时，在模型调用前执行 `checkDailyQuota()`，超限抛出 429 `AI_DAILY_QUOTA_EXCEEDED`（文案 `ai.chat.quotaExceeded` 中英，含上限值；SSE 以 `error` 事件返回，非流式 `POST /ai/chat/ask` 返回 429）；本地检索（无模型）、高风险拒答、`force` 无证据快速返回与模型连接失败降级不计配额。`llm.stream()` 成功建立后标记 `modelCalled`，仅此时在供应商未返回 usage 时做 token 估算兜底；`persistTurn()` 完成后在事务外调用 `recordTokenUsage()` upsert `ai_usage_daily`（累计输入/输出 token 与请求数，不嵌套 `withTenant` 事务）。同步更新设置页「提示词与配额」页签说明（配额同时作用于 `/ai` 对话与 Agent 工具调用）与中英词条（API i18n 各 +1）。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；配额检查与用量记账按 `tenant_id + user_id` 走 RLS 属主策略与 `withTenant` 短事务，不跨租户读写；每日配额由租户管理员配置、按用户独立累计，超限直接拒绝外部模型调用（429），避免绕过配额消耗上游 Token；未新增路由或权限；运行态刷新仅重建既有构建目录、应用待执行迁移并重启本机 3001 进程，未改动端口、CORS 或静态资源暴露面；本地对话路径不依赖外部模型，不做额外数据外发。
- **验证**：API/Web `tsc --noEmit` 通过；7 个 AI 相关测试文件 41 项全部通过（`ai-rag-chat.test.ts` 新增「每日 Token 配额」用例：首次模型调用写入 `ai_usage_daily`（请求数 1、token 与轮次一致且 > 上限 5），第二次调用 429 且文案含「今日 AI 用量已达上限」，被拒请求不再记账）；Web i18n 中英各 3835 键、API i18n 中各 676 键无重复且键集一致；`styles.css` 花括号平衡；运行态经 5173 与 3001 实测上述 4 个接口由 404 变为未登录 401、管理员登录后 200；Vite 开发服务器对改动的 `AiTab.tsx`/`SettingsPage.tsx`/`AiModelsPanel.tsx`/`AiCenter.tsx`/`styles.css` 模块转换均返回 200。
- **未验证**：未执行浏览器端自动化（360/390/768 视口下设置页布局、横向导航滚动与表格滑动，以及 DevTools Console 中 `useForm` 警告消失，均未实际观察，仅由代码路径与 `tsc` 保证）；未重跑全量 API 测试（仅重跑 AI 相关 7 文件 41 项）；本轮无新增/变更 OpenAPI 路由，`openapi.json` 与 `apps/web/src/services/generated/*` 未重新生成；`/ai/embeddings/local/models` 实测返回本地嵌入运行时 `DEPENDENCY_MISSING`（需完整 Python 依赖环境），不影响接口本身与内置哈希嵌入回退。

### 知识库减幻觉与引用查看、权限管理增强、飞书外部知识库连接器（迁移 0062，已完成）

- **减少知识库幻觉**：RAG 系统提示词补充 1–9 条事实性规则（不得编造或引用不存在的编号、不得自行推算数字日期金额、证据不足时先回答有依据部分并列明未覆盖内容、附件引用规则）；`RagKnowledgeService` 新增 `RagHit.content`（完整脱敏分块，单块 ≤2200 字符），`contextFromHits()` 改为使用完整分块构建证据（默认总预算 ≤12000 字符）而非 600 字符截断摘要；`RagChatService` 新增 `verifyCitations()` 校验回答中的 `[n]` 标记（忽略围栏/行内代码，支持 `(附件N)`），将 `citedSources / invalidCitations / grounded / uncited` 写入 `ragStats` 并随对话落库，前端在回答元信息中展示「未标注知识库来源」「无效引用」警示标签；`openapi-contracts.ts` 的 `ragStats` 同步扩展。
- **聊天引用查看完整文档**：`AiCenter` 引用卡片新增「查看引用文档」按钮，点击后关闭引用抽屉并打开复用的 `DocDetailDrawer`，展示文档全文、分块与版本历史；只读用户仅可查看（后端 `documentDetail` 仍执行空间/文档 ACL 校验），拥有 `ai:config:manage` 的管理员可继续编辑。
- **权限管理更易用**：`RolesTab` 权限配置弹窗支持按模块折叠、仅看已选、从其他角色复制权限、变更 `+n/-n` 统计与未修改时禁用保存，移动端弹窗全宽；角色表格新增角色搜索与点击权限数快捷打开配置，补充中英词条与 `.nx-perm-*` 样式。
- **飞书知识库连接器（外部知识库）**：新增迁移 `0062_ai_kb_connector.sql`（`ai_kb_connector` 表、租户 RLS、唯一名称与同步扫描索引）与 schema 定义；`feishu-client.ts` 封装飞书开放平台 tenant_access_token（按密钥哈希缓存）、知识空间列表、节点列表、get_node 与 docx raw_content，固定官方域名 `https://open.feishu.cn`（仅测试可显式开启 `NEXUS_FEISHU_API_BASE` + `NEXUS_FEISHU_ALLOW_LOCAL=1` 本机地址）、禁止重定向、10–15 秒超时、响应 ≤2MB；`connector.service.ts` 提供连接器 CRUD、连接测试、手动同步与 `syncDue()`，同步按 `feishu:{connectorId}:{nodeToken}` 幂等落库：遍历知识空间节点（支持根节点定向、子节点 BFS、跳过非 docx、上限 `maxDocuments`），内容未变 `UNCHANGED`、变更生成新版本并重建分块/向量、同空间重复内容 `SKIPPED`、单文档失败记为 `PARTIAL`，删除连接器保留已同步文档；新增 6 条 `/api/v1/ai/rag/connectors` 路由、契约登记、API 中英错误词条与调度任务 `AI_KB_CONNECTOR_SYNC`（600 秒扫描到期连接器，`syncDue()` 按租户短事务查询后再逐个同步）；前端新增 `ConnectorDrawer.tsx`（列表/新建/编辑/测试/同步/删除，移动端自适应）与知识库工具栏「外部知识库」入口，`services/api.ts` 增加连接器类型与 `ragApi` 方法并补齐中英词条。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；连接器管理接口统一要求 `ai:config:manage`（控制器装饰器 + 服务层二次 `assertManager`），列表/更新/删除/测试/同步均按租户 RLS 与 `tenant_id` 过滤（跨租户返回 404）；飞书 App Secret 经 `secret-box` AES-GCM 加密落库，接口只回显 `hasSecret / configuredSecrets`，审计仅记录 `configKeys / secretKeys`；飞书出站强制 HTTPS 官方域名（本机测试需显式开关）、禁止重定向、显式超时与响应体上限，错误文本经 `scrub()` 截断；同步逐文档使用独立短事务，不嵌套 `withTenant`；同步生成的文档沿用既有分块、ACL、检索与审计链路。
- **验证**：API/Web `tsc --noEmit` 通过；`ai-rag-connector.test.ts` 6 项通过（地址限制、CRUD/权限/租户隔离/密钥不回显与审计脱敏、测试连接成功与失败脱敏、完整同步/子节点遍历/跳过非文档/增量版本/重复内容跳过、根节点定向同步/空间不存在失败/调度到期扫描、删除保留文档与契约登记）；全量 API 测试 76 文件 391 项通过（`--maxWorkers=1`）；Web i18n 中英各 3900 键、API i18n 中各 684 键无重复且键集一致。
- **未验证**：本轮未 build、未启动/重启服务、未应用 `0062_ai_kb_connector` 迁移、未部署；浏览器端连接器抽屉/权限弹窗布局、聊天引用文档抽屉的交互未实测；真实飞书开放平台应用（tenant_access_token、wiki 权限、分页与 docx 内容）未联调，仅以本机 mock 服务验证协议；`openapi.json` 与 `apps/web/src/services/generated/*` 未重新生成（需在允许构建的环境执行 `openapi:generate` / `openapi:sync`）。

### 飞书知识库连接器在线浏览与文档来源筛选（已完成）

- **连接器在线浏览飞书知识空间与节点**：`connector.service.ts` 新增 `discover()`、`browseSpaces()`、`browseNodes()`（复用已保存的加密凭据与 `feishu-client.ts` 的 tenant_access_token / 知识空间列表 / 节点列表接口；空间与节点各最多 2 页 100 条并去重、`hasMore` 提示），`kbConnectorDiscoverSchema` 仅接受 `wikiSpaceId` 与 `parentNodeToken`（均为可选、最长 200、`.strict()`）；无 `parentNodeToken` 时列出应用可见知识空间并自动定位当前/唯一空间根节点，指定空间不存在或未选空间却浏览子节点均返回 400 中文错误；控制器新增 `POST /api/v1/ai/rag/connectors/:id/discover` 并在 `openapi-contracts.ts` 登记契约（连接器路由共 7 条）；前端 `ConnectorDrawer.tsx` 在编辑连接器时提供「在线浏览」面板：读取知识空间、点击空间切换、路径面包屑与返回上级、逐层查看子节点、docx 节点「设为根节点」、清空根节点、非 docx 与有子节点标记、上限提示，创建模式提示先保存连接器；新增中英词条与 API 错误词条 `ai.rag.connector.spaceRequired`。
- **知识库文档来源筛选**：`RagKnowledgeService.documents()` 与 `GET /api/v1/ai/rag/documents` 新增 `source` 查询参数（`external` 仅返回带 `externalId` 的外部同步文档、`local` 仅返回本地维护文档、其他/缺省返回全部），`openapi-contracts.ts` 同步 query 白名单；`services/api.ts` 的 `RagDocumentQuery` 与 `ragApi.documents` 透传 `source`；`KnowledgeWorkspace.tsx` 工具栏新增来源下拉（全部来源 / 外部同步 / 本地维护），切换时回到第 1 页并清空批量选择，补齐中英词条。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；`discover` 沿用连接器控制器 `@RequirePermissions(P.AI_CONFIG_MANAGE)` 与服务层 `assertManager` 双重鉴权，`load()` 按租户 RLS + `tenant_id` 过滤（跨租户 404）；浏览仅使用已保存的加密飞书凭据，接口不回显 App Secret，错误文本经 `scrub()` 截断后返回；飞书出站仍走既有 HTTPS 官方域名/显式本机开关、禁重定向、超时与响应体上限；`source` 仅为固定枚举语义的只读过滤条件，不接受任意表达式或排序字段，列表仍按租户、空间与文档 ACL 过滤。
- **验证**：API/Web `tsc --noEmit` 通过；`ai-rag-connector.test.ts` 8 项通过（新增在线浏览用例：空间与根节点列表、子节点逐层浏览、切换空间、无效空间 400、无空间浏览子节点 400、无空间自动返回空间列表、成员 403、跨租户 404、错误凭据脱敏；新增来源筛选用例：外部同步与本地维护区分）；`ai-rag-chat.test.ts`、`ai-kb-upgrade.test.ts`、`i18n.test.ts`、`ai-knowledge.test.ts`、`ai-discovery.test.ts`、`scheduler.test.ts`、`ai-config.test.ts` 共 7 文件 41 项通过；全量 API 测试 76 文件 393 项通过（`--maxWorkers=1`）；Web i18n 中英各 3921 键无重复且键集一致，API i18n 中英各 686 键无重复且键集一致；ConnectorDrawer 与 KnowledgeWorkspace 引用的全部 131 个词条在中英双语均存在。
- **未验证**：本轮未 build、未启动/重启服务、未应用迁移、未部署；浏览器端在线浏览面板与来源筛选下拉的实际交互/移动端布局未实测；真实飞书开放平台应用未联调，仅以本机 mock 服务验证协议；`openapi.json` 与 `apps/web/src/services/generated/*` 未重新生成（需在允许构建的环境执行 `openapi:generate` / `openapi:sync`）。

### 模型渠道 403 修复、配置界面优化与移除旧版兼容（已完成）

- **模型服务地址 403 根因与修复**：此前 `NEXUS_AI_TENANTS` 未配置时 `config.ai.tenants` 为空数组，`assertSafeEndpoint` 对所有租户返回 false，导致新增渠道/向量模型一律 403。新增 `apps/api/src/modules/ai/endpoint-policy.ts` 统一策略：未配置白名单默认放行（开发/自托管），配置后仅放行列出的租户 UUID 或通配符 `*`；保留仅 https 或本机 `http://localhost / 127.0.0.1 / [::1]`、禁止账号密码/查询串/锚点；新增 `modelEndpointProblem` 细分原因，创建/更新渠道时租户与协议限制返回 403、格式与查询串返回 400，并新增中英错误文案 `ai.model.endpointTenantBlocked / endpointProtocolBlocked / endpointInvalid`。`config.service.ts`、`model-registry.service.ts`、`embedding-provider.service.ts`、`ai-tool-catalog.ts`、`agent-model.ts`、`agent.service.ts` 全部改用统一策略；`/ai/config` 的 blockers 仅保留租户白名单（配置时）与 `MODEL_CATALOG`。
- **Base URL 规范化**：前后端一致的 `normalizeModelBaseUrl` 自动补全缺省协议（本机地址补 `http://`，其余补 `https://`），去掉末尾斜杠以及 `/chat/completions`、`/completions`、`/models`、`/embeddings` 后缀，支持直接粘贴中转站完整接口地址；校验仍拒绝账号、查询串与锚点。
- **修复 API Key 未提交**：渠道弹窗的 API Key `Form.Item` 补上 `name="apiKey"`（原先仅在 `Input.Password` 上写 `name`，AntD 表单不会收集该字段），创建/编辑渠道时密钥可正常加密落库。
- **模型渠道配置优化（参考中转站体验）**：`AiModelsPanel.tsx` 渠道弹窗重构为两段式——基础区仅保留渠道名称、API 地址（含格式/协议校验与示例）、API Key、启用/默认/「自动获取模型」开关；上下文窗口、温度、最大输出、默认模型 ID 收进「高级参数（一般无需修改）」折叠区并补充用途说明。创建保存后若开启自动获取，会调用 `discover` 拉取模型并自动打开该渠道的模型管理弹窗（成功提示发现/新增数量，失败提示可在模型管理中重试）。模型管理弹窗新增搜索（模型 ID/显示名）、启用状态筛选（全部/仅已启用/仅未启用）与分页（每页 10 条），并处理筛选后页码回收。
- **删除设置中的「旧版兼容」**：`AiTab.tsx` 移除旧版兼容页签及 `LegacyProviderCard`、`LegacyKnowledgeCard`；`services/api.ts` 删除仅供旧版卡片使用的 `updateProvider / testProvider / knowledgeDocs / createKnowledgeDoc / updateKnowledgeDoc / deleteKnowledgeDoc / searchKnowledge`；清理 Web i18n 中旧版兼容、旧版知识库文档与旧 Provider 表单相关词条，更新接入引导文案。后端旧 Agent 链路（`/ai/questions`、`/ai/stream`）及其配置回退与既有测试仍保留，未在设置界面暴露。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；端点策略仍强制仅 https 或本机回环 http，禁止 userinfo/query/hash 与私网/元数据地址，空白名单仅在开发/自托管默认放行、一旦配置白名单则严格按租户或 `*` 放行；渠道创建/更新/发现仍要求 `ai:config:manage` 并经租户 RLS 隔离；API Key 经 `secret-box` 加密落库，接口只回显 `configuredSecrets`，审计只记 `secretKeys`，错误文案不回显密钥；发现模型默认关闭，需管理员显式启用；未新增路由与权限。
- **验证**：API/Web `tsc --noEmit` 通过；`ai-model-catalog.test.ts` 新增空白名单创建渠道与地址规范化（`.../v1/chat/completions/` → `.../v1`）并自动获取模型、白名单租户 403、协议 403、查询串 400 用例；`ai-config.test.ts` 新增空白名单/通配符/细分原因与协议补全用例；更新 `ai-kb-upgrade.test.ts`、`ai-rag-chat.test.ts` 查询串端点断言为 400；AI 相关 11 个测试文件 63 项通过，`i18n.test.ts` 6 项通过；Web i18n 中英各 3904 键、API i18n 中英各 688 键无重复且键集一致；全量 API 测试 76 文件 395 项通过（`--maxWorkers=1`）。
- **未验证**：本轮未 build、未启动/重启服务、未应用迁移、未部署；浏览器端渠道弹窗/模型管理搜索筛选分页与移动端布局未实测；真实中转站（OpenAI 兼容代理）的 `/models` 响应与聊天调用未联调，仅以本机 mock 服务验证；`openapi.json` 与 `apps/web/src/services/generated/*` 未重新生成（需在允许构建的环境执行 `openapi:generate` / `openapi:sync`）。

### LangChain Agent 升级：/ai 页面接入、模型中台打通与 HITL 恢复修复（已完成）

- **模型管理中台优先解析**：`AgentService` 新增可选注入 `ModelRegistryService`，`resolveEffective()` 按「会话模型 → 用户偏好 → 租户默认 → 环境变量」解析（指定模型不可用时回退默认模型），并与 `AiConfigService.runtimeSettings()` 读出的 `ai_agent_config` / `ai_user_preference` / `ai_tool_policy` 合并 systemPrompt、maxSteps、dailyTokenLimit、autoApproveDanger、streaming 与工具策略；未接入模型中台或解析失败时回退旧 `aiConfig.effective()`，既有环境变量配置与测试不回归。`capabilities()` 改为异步并识别模型中台可用性；`AiToolCatalog.catalog()` 同步兼容模型中台，工具清单与前端模型可用状态一致。
- **HITL 挂起恢复修复**：`react-runner.ts` 支持 `resume: { decision, pending }`：批准后按当前实时权限重新调用 `ToolRegistry.call()` 真正执行待确认工具并把结果写入 `ToolMessage`；拒绝时写入拒绝说明；若工具仍要求确认（连续确认）返回新的待确认项；`AgentService.resumeRun()` 通过 `@langchain/core/load` 的 `reviveMessages()` 还原 JSONB 中的 LangChain 序列化消息（修复反序列化后 `instanceof HumanMessage/AIMessage/ToolMessage` 与 `tool_call_id` 配对失效），用 `recoveryQuestion()` 恢复原始问题文本，连续挂起时更新 `ai_run_checkpoint` 并延长 15 分钟有效期。`confirmKey()` 改为深度键排序的规范化 JSON（嵌套对象键序不同仍得到同一确认键）。
- **多轮对话与协议统一**：`AgentService` 读取同一会话最近 6 轮 `ai_query_log` 作为 `history` 注入 ReAct 上下文；`askStream` 只发送一次带 turn 的 `end` 事件（过滤 runner 内部 end）；`RagChatService` 历史 `publicTurn()` 统一返回 `trace` 并兼容 Agent 轮次；聊天偏好 schema 与读写新增 `maxSteps`（1–12 或 null 跟随租户默认），前端偏好弹窗可设置。
- **/ai 页面 Agent 体验**：`AiCenter.tsx` 新增「知识库问答 / 业务智能体」模式切换（localStorage `nx_ai_agent_mode` 持久化，请求进行中不可切换，切换清空编辑与附件）、Agent 欢迎建议问题、顶部可用工具清单 Popover（数量徽标、名称、来源、风险等级、说明，来自 `GET /ai/tools`）、工具调用轨迹折叠面板（工具名/来源/状态/耗时/权限/结果摘要/参数）、HITL 确认卡片（工具名、描述、参数 JSON、确认执行/拒绝执行，调用 `POST /ai/runs/:runId/resume`，连续确认后更新卡片）、SSE 事件处理（tool_call/tool_result/confirm/suspended/usage/content/end/error，断线时按 `runId + lastSeq` 重放 `runEvents`）；修复新会话首条消息流式或 Agent 挂起时 pending 不渲染的问题；`services/api.ts` 的 `aiApi.streamAsk/resumeRun` 增加 locale 头、SSE 事件解析与错误消息提取；中英各新增 51 个 Agent 词条，并补充浅色系轨迹、确认卡片与工具清单样式。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；模型中台解析须通过端点安全策略（仅 https 或本机回环、无 userinfo/query/hash）与 `ai:model:use` 权限，API Key 仅经 `secret-box` 解密用于服务端调用，不进入响应、SSE 轨迹与前端；工具可见性与执行前再次校验「会话权限 ∩ 路由权限 ∩ 工具策略」，危险/需确认工具必须经 `confirmKey`（SHA-256 深度规范化）人工批准，恢复时重查成员关系与实时权限（失效返回 403/404/409）；`ai_run_checkpoint` 15 分钟过期且按租户+用户 RLS 隔离；用户输入、工具输出与历史消息均经 `scrub()` 脱敏与 `<untrusted_data>` 包装，SSE 事件持久化按 `seq` 重放并校验属主。
- **验证**：API/Web `tsc --noEmit` 通过；`ai-agent-runtime.test.ts` 5 项（新增人工确认后实际执行待确认工具并完成本轮、确认键规范化、模型中台渠道模型优先解析与多轮保持、密钥不外泄）、`ai-rag-chat.test.ts` 10 项（新增 maxSteps 偏好读写与历史 trace 返回）、`ai.test.ts` 7 项通过；全量 API 测试 76 文件 397 项通过（`--maxWorkers=1`）；Web i18n 中英各 3947 键、API i18n 中英各 688 键无重复且键集一致；`AiCenter.tsx` 引用的 62 个 `ai.*` 词条中英均存在。
- **未验证**：本轮未 build、未启动/重启服务、未应用迁移、未部署；浏览器端 Agent 模式切换、SSE 轨迹、HITL 确认卡片与移动端交互未实测；真实上游 LLM 多轮工具调用、挂起恢复与流式分片未联调（仅以本机 mock OpenAI 兼容服务验证）；当前 3001 端口仍运行旧构建，源码改动需重建重启后生效；`openapi.json` 与 `apps/web/src/services/generated/*` 未重新生成（本轮未新增路由/权限，需在允许构建的环境按需执行 `openapi:generate` / `openapi:sync`）。

### 移除 AI 模型租户白名单、简化设置提示并重建重启（已完成）

- **根因**：3001 端口运行的旧构建 `apps/api/node_modules/.nexus-dev-build`（12/26 18:15）缺少 `endpoint-policy.ts`，旧 `assertSafeEndpoint` 要求 `tenants.includes(tenantId)`，`NEXUS_AI_TENANTS` 未配置为空数组导致所有租户创建渠道一律 403（旧文案「模型服务地址不被允许，请检查租户白名单与协议限制」），并返回旧字段 `tenantWhitelisted:false` 与旧 blockers（`NEXUS_AI_TENANTS`/`NEXUS_AI_BASE_URL`/`NEXUS_AI_MODEL`/`NEXUS_AI_KEY`，前端缺少后三者词条而显示原始键名）。同时源码仍保留环境变量租户白名单概念与 UI 文案，易误以为添加模型受限。
- **后端移除租户白名单**：`config.ts` 删除 `config.ai.tenants`；`endpoint-policy.ts` 删除 `tenantAiAllowed()` 与 `'tenant'` 原因，改为 `modelEndpointProblem(endpoint)` / `assertSafeEndpoint(endpoint)`；同步更新 `config.service.ts`（`view()` 移除 `tenantWhitelisted`、`legacyReady` 不再含白名单、未就绪 `blockers` 仅 `['MODEL_CATALOG']`）、`agent-model.ts`（`available()` 无租户参数）、`agent.service.ts`、`ai-tool-catalog.ts`、`rag/model-registry.service.ts`、`rag/embedding-provider.service.ts`、`rag/service.ts`；删除 API i18n `ai.answer.modelEndpointBlocked` 与 `ai.model.endpointTenantBlocked`；`openapi-contracts.ts` 从 `/ai/config` 与 `/ai/tools` 输出 schema 移除 `tenantWhitelisted`。保留地址安全校验：仅 `https://` 或本机 `http://localhost / 127.0.0.1 / [::1]`，禁止账号密码、查询串与锚点。
- **前端简化 AI 设置提示**：`AiTab.tsx` 删除白名单查询与「当前租户未列入服务端白名单」告警，未就绪时仅在配置加载完成后显示单一「下一步」提示（默认 `MODEL_CATALOG`）；`services/api.ts` 移除 `tenantWhitelisted` 类型；中英词条更新 `ai.config.apiGuide`（去掉 `NEXUS_AI_TENANTS` 说明，写明 https/本机 http）、`ai.config.modelReady`、`ai.config.blockers`、`ai.config.blocker.MODEL_CATALOG`、`ai.modelTipOff`，删除 `ai.config.tenantOff` 与 `ai.config.blocker.NEXUS_AI_TENANTS`。
- **测试与验证**：同步调整 `ai-config.test.ts`、`ai-model-catalog.test.ts` 及 6 个测试文件的 `config.ai` 形状/断言；重新生成 `openapi.json` 与 `apps/web/src/services/generated/*`；在 `apps/api` 重新编译 `node_modules/.nexus-dev-build` 并以 `apps/api` 为工作目录重启 3001 进程（保留 `.data/pglite` 与加密密钥，内存会话需重新登录）；验证 health 200、`/ai/config` 未登录 401、构建产物与契约中无 `NEXUS_AI_TENANTS`/`tenantWhitelisted`。
- **验证结果**：API/Web `tsc --noEmit` 通过；AI 相关 10 个测试文件 65 项通过；全量 API 测试 76 文件 397 项通过（`--maxWorkers=1`）；Web i18n 中英各 3945 键、API i18n 中英各 686 键无重复且键集一致；新进程监听 3001，`/api/v1/health` 200、`/api/v1/ai/config` 未登录 401，5173 代理健康检查 200；构建产物、源码、契约与生成类型中 `NEXUS_AI_TENANTS`/`tenantWhitelisted` 命中 0。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；移除的是冗余环境变量租户白名单，渠道增改仍需 `ai:config:manage` 并经租户 RLS 隔离；API Key 经 `secret-box` 加密落库，接口与审计不回显密钥；地址校验保留 https 或本机回环 http 并拒绝账号密码/查询串/锚点，模型解析仍要求 `ai:model:use`。
- **未验证**：浏览器端刷新后实际添加渠道/模型的操作待用户验证；真实上游模型调用本轮未涉及；`.env.example` 因权限设置未能修改（其中仍留有 `NEXUS_AI_TENANTS` 注释行，但代码已不再读取该变量）。

### 模型调用超时修复、AI 助手错误处理/自动重试与底部 Token 状态栏（已完成）

- **超时根因**：`/api/v1/ai/models/:id/test` 两次请求耗时 8128ms / 8205ms 正好撞上模型测试既有 8 秒超时上限（测试请求 `max_tokens: 1` 对推理型模型不友好，慢速中转站响应更久）；Agent 链路 15s（单次）/30s（总预算）、RAG 对话 60s/90s 同样偏短；上游原始英文异常 `The operation was aborted due to timeout` 被直接回显到界面。
- **统一超时常量与错误映射**：新增 `apps/api/src/modules/ai/model-errors.ts`：`MODEL_TIMEOUTS`（模型测试 45s、拉取模型 30s、RAG 对话 120s/总预算 180s、Agent 单步 60s/总预算 120s、旧 Agent 60s/90s、摘要 30s、嵌入 60s）与 `describeModelFailure(error, timeoutMs?)`，将异常分类为 `TIMEOUT / NETWORK / AUTH / RATE_LIMIT / MODEL_NOT_FOUND / BAD_REQUEST / UPSTREAM / UNKNOWN` 并给出可重试标记与本地化说明（API i18n 新增 `ai.error.*` 中英各 9 条；中文业务错误保留原文且不重试）。`rag/model-registry.service.ts` 与 `config.service.ts` 的测试连接改用 `AbortSignal.timeout(MODEL_TIMEOUTS.testMs)` 与 `max_tokens: 16`，`discover` 用 30s；`rag/chat.service.ts`、`chat-memory.ts`、`react-runner.ts`、`agent-model.ts`、`embedding-provider.service.ts` 全部改用统一常量，不再散落硬编码超时。
- **流式错误事件与降级提示**：`chat.controller.ts` / `agent.controller.ts` 的 SSE `error` 事件统一携带 `{ code, message, retryable, runId }`（用户主动中止不计为错误，RAG 发送 `end { status: 'STOPPED' }`）；`chat.service.ts` 模型调用失败时发送 `warning` 事件并写入 `ragStats.modelError`（历史轮次可见），有部分回答标为 `RAG_PARTIAL`、无回答走 `FALLBACK` 本地降级文案。
- **重试次数偏好**：`ai_user_preference` 新增 `max_retries` 列（迁移 `0063_ai_user_max_retries.sql`，journal idx 63，默认 2、范围 0–5）；`chatPreferenceSchema`、`packages/shared/src/schemas.ts` 的 `aiUserPreferenceSchema`、`openapi-contracts.ts` 的 `chatPreference`、`services/api.ts` 的 `ChatPreference` 同步扩展；偏好弹窗新增「自动重试次数」下拉与说明。
- **AI 助手错误处理与自动重试（参考 Claude Code 等智能体）**：`AiCenter.tsx` 的 RAG 聊天与业务智能体两条链路统一改为自动重试循环（最多 `maxRetries + 1` 次，指数退避 800ms→4s，abort-aware 可随时停止；仅 `retryable` 错误重试，鉴权/参数/配额/中文业务错误不重试；Agent 断线重放与 HITL `confirm/suspended` 不被视为失败）；重试中显示「正在自动重试（第 x/y 次）…」，收到内容后立即展示流式回答；失败后展示错误卡片（标题、错误码 Tag、重试耗尽提示、本地化原因、手动重试与复制按钮）；RAG 模型降级显示黄色提示条与「重新调用模型」按钮；历史轮次同样显示降级原因；轮次时间改为「月-日 时:分」短格式。
- **底部 Token 状态栏与布局精简**：输入区底部新增状态栏——左侧当前模型（显示名/模型 ID/默认/ENV/未设置）与当前模式（知识库检索模式与限定空间数，或智能体最大步数）；右侧上下文占比环（Tooltip 显示已用/上限/比例）、本次对话累计 tokens（Tooltip 显示输入/输出与平均耗时）、轮次统计；`totals` 汇总已保存轮次与进行中轮次的 usage；输入工具栏精简为「模式切换 + 模型选择 + 检索设置按钮（打开偏好弹窗）」，原知识库多选/检索模式/输出风格控件移入偏好弹窗；`styles.css` 新增错误卡片、降级提示、重试状态与状态栏浅色系样式（纯白/浅冷灰/淡靛蓝），微调底部留白、工具栏间距与轮次间距。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；自动重试仅作用于可重试的模型/网络/上游错误，鉴权、权限、配额（429 `AI_DAILY_QUOTA_EXCEEDED` 中文业务错误）与参数错误不重试，避免放大请求或绕过配额；前端重试次数上限 5，服务端 `maxRetries` schema 限制 0–5，随租户 RLS 与用户偏好持久化；SSE 错误文案只含本地化分类与脱敏摘要，不返回堆栈、上游响应体或密钥；全部模型请求显式设置超时预算，避免无限等待；未新增路由与权限；重建 `.nexus-dev-build`、应用 `0063` 迁移并重启本机 3001 进程，未改变端口/CORS/暴露面。
- **验证**：API/Web `tsc --noEmit` 通过；`ai-model-errors.test.ts` 3 项（超时/网络/限流/上游可重试与本地化秒数，鉴权/模型不存在/参数/中文业务错误不重试，超时预算不变量）、`ai-rag-chat.test.ts` 10 项（偏好 `maxRetries` 读写与默认 2/0/重置，模型不可达降级 `ragStats.modelError` 与可重试 `warning` 事件且不泄漏原始错误）通过；全量 API 测试 77 文件 400 项通过（`--maxWorkers=1`）；Web i18n 中英各 3965 键、API i18n 中英各 695 键无重复且键集一致；`openapi.json`（368 路径）与 `apps/web/src/services/generated/*` 重新生成，含 `maxRetries` 且无 `tenantWhitelisted` 残留；`0063` 迁移已应用到 `.data/pglite`；新构建已以 `apps/api` 为工作目录重启 3001（新 PID 23808），`/api/v1/health` 200、`/api/v1/ai/config` 未登录 401、5173 代理健康检查 200。
- **未验证**：浏览器端实际交互待用户刷新 5173 并重新登录后验证（因内存会话随重启失效）——真实上游模型测试不再超时（需上游响应 > 8s 的慢模型）、错误卡片/自动重试/停止/复制、底部 token 状态栏与精简后工具栏在桌面/移动端布局；真实上游模型调用本轮未联调，仅以错误映射单测与本机既有测试验证；`.env.example` 因权限设置未能修改（仍留有 `NEXUS_AI_TENANTS` 注释行，代码已不读取该变量）。

### 解除 AI 过度限制、修复 scrub 误伤与 401 会话失效自动跳登录（已完成）

- **根因（限制与答非所问）**：1）聊天与 Agent 均有 `HIGH_RISK` 关键词正则（付款/转账/库存调整/授权/过账/执行 SQL 等），ERP 常见业务问题不经模型直接返回 `ai.answer.refuse`；2）RAG 系统提示词强制「只回答企业管理/制度/系统使用」「只能依据 `<knowledge>`」「资料未提及直接说明」，auto 无命中还附加「优先说明知识库中没有足够依据，仅可总结已有片段」——对话记录已证实「你好」「你是什么模型」被答成「我是 NEXUS ERP 企业知识库助手…资料未提及」；3）`react-runner.ts` 要求必须调用过工具才能返回答案（`if (!usedTool || !content) throw '缺少指标依据或空回答'`），模型直接回答即整轮失败（`ai_run_event` 中两条 12329 tokens 的 Agent 运行仅产生 usage 事件后中断、无轮次落库），答案还被截断到 1600 字符且在最后一步直接抛「超过工具调用预算」；4）`scrub()` 的手机号正则 `(?:\d[\s-]?){7,}[\dXx]` 及无分隔符的 `token/password` 匹配把日期 `2026-12-27`、订单号 `SO-2026-001234`、金额 `12345678.90`、小数、`tokens`、普通单词 `password` 全部替换为 `[号码]/[已脱敏]`，且作用于提问、工具结果与回答增量，导致模型拿到的数据和界面回显被破坏；5）API 重启后内存会话失效，但前端 `me` 查询缓存 30s 且 `apiFetch`/SSE 未处理 401，页面停在旧登录态不断产生 401（`ai/chat/conversations?... 401`）。
- **解除拒答与放宽提示词**：`rag/chat.service.ts` 与 `agent.service.ts` 删除 `HIGH_RISK` 关键词拒答（聊天本身只读，Agent 写工具仍有实时权限校验与 HITL 人工确认）；`buildRagSystemPrompt` 重写为——有充分知识库证据时保留引用/事实规则；auto 无资料或 off 模式明确允许模型用通用能力正常回答，仅禁止编造企业内部制度/金额/单据；force 模式保持严格仅依据资料；`outputLimits` 提高为精简 2000 / 标准 4000 / 详细 8000（仍受模型配置 maxTokens 与 16000 约束）；FALLBACK 无降级资料时返回新增文案 `ai.chat.modelDown`；`prompt-security.ts` 的 `SECURITY_PREAMBLE` 改为通用企业助手（允许通用问答、写操作以人工确认结果为准），注入检测移除 `执行 SQL / drop table / delete from` 等正常 SQL 提问误报。
- **Agent 运行时修复**：`react-runner.ts` 允许不调用工具直接回答（移除 `usedTool` 限制），答案上限 1600→16000；支持 `maxSteps`（上限 16）轮工具调用后追加一轮无工具最终回答，单轮工具调用上限 8；工具参数/权限/未知工具错误不再中断整轮，而是以 `ToolMessage` 回传模型修正（连续 3 次失败或重复/循环调用仍终止），`tool_result` 事件带 `error: true`。
- **精确脱敏**：`agent-model.ts` 的 `scrub()` 仅匹配真实密钥（`bearer <token>`、`sk-` 16 位以上、`密码/密钥/令牌/password/token/api_key` 后紧跟冒号/等号/为/是 的值）、邮箱、中国大陆手机号（`1[3-9]` 开头共 11 位，支持空格/连字符）与 UUID；日期、订单号、金额、小数、`tokens`、普通 `password` 等正常文本不再被替换。
- **前端会话失效处理**：`services/api.ts` 新增 `AUTH_UNAUTHORIZED_EVENT`，`apiFetch`、`aiApi.streamAsk`、`chatApi.streamAsk` 遇 401（非 `/auth/login`）派发事件并记录 `nx_session_expired`（`/auth/me` 不置过期标记）；`main.tsx` 监听后清空 Query 缓存并硬跳转 `/login`；`Login.tsx` 读取并清除标记，显示「登录已过期或服务已重启，请重新登录」；`AiCenter.tsx` 工具错误轨迹显示红色 error，「证据不足」标签仅在确有检索命中或强制检索模式时显示，不再给通用回答误挂警示。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；移除的仅是面向正常问答的关键词拒答与 RAG 过度限制，聊天仍无任何写权限，Agent 写工具仍受实时权限校验、租户策略与 HITL 人工确认（`confirmKey`）保护；`scrub` 仍覆盖密钥、邮箱、手机号与 UUID 并在提问/工具结果/回答全链路生效；Prompt 注入检测保留（忽略指令、system prompt、绕过权限等），仅移除对正常 SQL 讨论的误判；未新增或放宽任何路由权限，模型端点仍限 https/本机回环且密钥不回显。
- **验证**：API/Web `tsc --noEmit` 通过；`ai-agent-runtime.test.ts` 6 项（新增 scrub 精确性断言与「无需工具直接回答、正常日期/订单号不误脱敏、工具参数错误回传模型修正」用例）、`ai-rag-chat.test.ts` 10 项（关键词问题不再 REVIEW；off 通用问答提示词允许直接回答且问题日期不被脱敏）、`ai.test.ts` 7 项通过；全量 API 测试 77 文件 401 项通过（`--maxWorkers=1`）；Web i18n 中英各 3966 键、API i18n 中英各 696 键无重复且键集一致；重新编译 `.nexus-dev-build` 并重启 3001（PID 39024，保留 `.data/pglite` 与密钥），`/api/v1/health` 200、`/api/v1/ai/config` 未登录 401、5173 代理 200。
- **未验证**：浏览器端实际对话效果（通用问答、业务问题、日期/金额展示、工具错误重试、401 自动跳登录提示）待用户刷新 5173 并重新登录后验证；真实上游模型的多轮工具调用与长回答未联调（仅本机 mock 与既有测试覆盖）；未新增迁移与路由，`openapi.json` 与前端生成类型无需更新。

### HR 薪酬计提/发放凭证闭环与 AI 中台用量统计（已完成）

- **薪酬计提/发放后端闭环**：`extended.service.ts` 新增 `accruePayroll / payPayroll / payrollSummary`，`extended.controller.ts` 新增 `POST /api/v1/extended/payroll-records/:id/accrue`、`POST /api/v1/extended/payroll-records/:id/pay`（均需 `hr:manage` + `finance:ledger:manage`）与 `GET /api/v1/extended/payroll-records/summary?period=YYYY-MM`（`hr:view`）。计提在工资单行锁内校验后生成借 `6602 管理费用` / 贷 `2211 应付职工薪酬`（按应发）凭证，默认凭证日期取工资期间月末；发放要求已计提且未发放，生成借 `2211 应付职工薪酬`（应发）/ 贷 `1002 银行存款`（实发）、`2241 其他应付款`（社保）、`2221 应交税费`（个税，非零才记行）凭证，默认发放日期为当天，工资单置 `PAID` 并写入 `paidDate`。金额公式校验：应发 = 基本 + 津贴 + 加班 − 扣款 必须大于 0，实发 = 应发 − 社保 − 个税 不得为负且必须等于填报 `netPay`，否则 400；期间须为 `YYYY-MM`；重复计提/发放 409，未计提发放 400，跨账套 404；已计提或已发放工资单锁定除备注外字段，通用创建/更新不能直接把状态改为 `PAID`；已过账期间随 `postAutoJournal` 统一拒绝。状态由有效凭证（`sourceType` 为 `PAYROLL_ACCRUAL / PAYROLL_PAYMENT`，排除冲销凭证）推导，列表附加 `accrued / accrualVoucherNo / paymentVoucherNo / accrualEntryId / paymentEntryId`；审计记录 `payroll.accrue / payroll.pay`（凭证号、应发/实发、日期）。期间汇总返回人数、已计提/已发放数及应发、扣款、社保、个税、实发、已发实发合计。无数据库迁移。
- **薪酬前端**：`ExtendedPage.tsx` 薪酬记录页新增期间汇总卡片（月份筛选/清空看全部、人数与各项合计）、列表「计提凭证 / 发放凭证」列，以及基于 `hr:manage` + `finance:ledger:manage` 的操作「计提 / 发放」弹窗；弹窗按 BigInt 微单位预览应发、社保、个税、实发与凭证分录，客户端校验实发公式并展示服务端错误，提交成功后刷新薪酬列表、期间汇总与财务缓存。`services/api.ts` 新增 `PayrollSummary / PayrollActionResult` 类型与 `extendedApi.payrollSummary / accruePayroll / payPayroll`。
- **AI 用量统计**：`AiConfigService.usage()` 基于 `ai_usage_daily` 聚合最近 `days` 天（夹取 1–90，默认 7，按 UTC 日补零）：管理员（`ai:config:manage`）返回全租户 `scope: 'tenant'` 与按用户统计，普通用户（`ai:assistant:use`）强制仅本人 `scope: 'self'`；返回总量、今日、按日、按用户（含 `todayTokens`、登录名/显示名）及租户每日 token 配额。控制器新增 `GET /api/v1/ai/usage`；设置页 `AiTab.tsx` 新增「用量统计」页签与 `AiUsagePanel.tsx`（总量卡片、今日配额进度条、按日明细表、按用户统计表、7/14/30/90 天下拉）；补齐中英词条 `ai.config.tabUsage` 与 `ai.usage.*`（Web 各 16 条）、`ext.payroll.*`（Web 各 34 条）及 API 错误词条 10 条（中英各 10 条）。
- **契约与生成物**：`openapi-contracts.ts` 登记 `get ai/usage`、`get extended/payroll-records/summary`、`post extended/payroll-records/{id}/accrue`、`post extended/payroll-records/{id}/pay`；重新生成 `openapi.json`（372 paths）与 `apps/web/src/services/generated/*`。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；薪资写操作要求 `hr:manage` 与 `finance:ledger:manage` 双权限，全部查询经租户 RLS 与账套过滤（`legalEntityCond`，跨账套 404），行锁 + 状态/有效凭证防重复，凭证经 `postAutoJournal` 校验开放期间与借贷平衡，金额与实发公式服务端校验，已计提/已发放记录禁止篡改金额，审计留痕；AI 用量接口需 `ai:assistant:use`，仅持 `ai:config:manage` 可看全租户，否则查询条件强制 `user_id = 当前用户`，`days` 夹取 1–90，按租户隔离且只返回聚合计数不返回对话内容或密钥；未新增权限与数据库迁移，未改变模型端点安全策略与 CORS/暴露面；开发构建与 3001 本机进程重启不涉及生产部署。
- **验证**：API/Web `tsc --noEmit` 通过；新增 `test/payroll.test.ts` 6 项（计提/发放科目金额与默认日期、重复操作 409、锁定与备注修改、未计提/非法状态/非法期间拦截、金额公式校验、关账期间拒绝与开放期间入账、账套隔离与期间汇总、试算平衡），`test/ai-config.test.ts` 追加 AI 用量 1 项（管理员/普通用户范围、按日补零、按用户排序、今日配额、天数夹取、租户隔离），定向 2 文件 13 项通过；全量 API 测试 78 文件 408 项通过（`--maxWorkers=1`，基线 77 文件 401 项）；Web i18n 中英各 4016 键、无重复且键集一致，`i18n.test.ts` 6 项通过；在 `apps/api` 重新编译 `node_modules/.nexus-dev-build`（`endpoint-policy.js` 存在，构建产物含本轮服务代码），运行 `openapi.js` 与 `scripts/sync-openapi.mjs`；重启 3001 新进程（PID 29136，保留 `.data/pglite` 与加密密钥），日志确认 4 条新路由已映射，`/api/v1/health` 200、`/api/v1/ai/usage` 与 `/api/v1/extended/payroll-records/summary` 未登录 401、5173 代理健康检查 200；契约与构建产物无 `tenantWhitelisted` 残留。
- **未验证**：浏览器端薪资期间汇总卡片、「计提 / 发放」弹窗与 AI 设置「用量统计」页签的实际交互及移动端布局未实测；真实工资业务数据与真实上游模型调用未联调（仅 PGlite 测试与 HTTP 状态码冒烟）；3001 重启后内存会话失效，需用户刷新 5173 重新登录后验证；本轮无需数据库迁移。

### 统一 AI 助手：知识库 + 工具调用 + 人工确认弹窗 + 无审核模式 + 可编辑内置提示词（已完成）

- **背景**：此前内置提示词与知识库规则把模型限制成「只答知识库」，通用问答、写作与业务工具能力受限；内置提示词对管理员不可见不可改；/ai 页面把「知识问答」与「业务智能体」拆成两个互斥模式，知识库补充资料与工具调用无法并存；写操作虽有人工确认，但缺少统一的弹窗交互与管理员侧的「无审核」开关。本轮合并为单一 AI 助手，提示词可配置，敏感操作统一弹窗确认并新增无审核模式。
- **统一对话引擎（后端）**：以 `rag/chat.service.ts`（`/api/v1/ai/chat/*`）为唯一助手引擎——每轮自动检索知识库作为补充资料（`ragMode=force` 不再因证据不足拒答，无模型时走本地检索摘要），同时按用户权限绑定受控工具执行 LangChain 流式工具循环（最多 `maxSteps` 步，1–16；最后一步使用未绑定工具的模型收尾；单轮最多 8 个调用；重复调用/连续失败保护；每步后压缩上下文）。SSE 新增 `tool_call / tool_result / reset / confirm / suspended` 事件（`delta` 不落库，其余事件持久化 `ai_run_event` 并支持断线重放）；旧 Agent 引擎（`/ai/stream`、`/ai/runs/:runId/resume`）保留兼容，前端不再二选一。
- **敏感操作人工确认**：`ToolRegistry.needsConfirmation()` 决定是否需确认（租户策略 `requireConfirm`、工具 `needsConfirm` 或 `risk=danger`）；命中时保存 `ai_run_checkpoint`（含消息、待确认参数、上下文、已消耗用量，15 分钟过期），本轮返回 `{ status: 'SUSPENDED', runId, pendingConfirm, answer }`，同批其余调用回传占位 `ToolMessage` 保证消息合法；新增 `POST /api/v1/ai/chat/runs/:runId/resume`，校验 `confirmKey`（`sha256(tool:canonicalArgs)`，参数键排序规范化）后原子 claim 为 `APPROVED/REJECTED`，确认则携带 `confirmedKeys` 执行工具并继续模型循环（若再次命中确认则重新挂起），拒绝则回传拒绝说明并继续生成最终回答；确认键不匹配/重复确认 409，不存在/过期/跨用户 404；挂起时记录已消耗 token，恢复时只记录增量，避免配额绕过与重复计数。
- **无审核模式**：复用 `ai_agent_config.auto_approve_danger` 作为「无审核模式（跳过敏感操作确认）」：开启后 `needsConfirmation` 直接返回 false，写入/高危工具不再弹窗而直接执行；工具列表仍按 `has(actor, requiredPermissions)` 与租户策略过滤，执行前仍校验权限与策略、每次调用照常写审计并记录轨迹；关闭后恢复逐次弹窗确认。
- **内置提示词模板可配置**：新增 `modules/ai/prompt-templates.ts`，定义 `assistant.system`（基础系统提示词：允许通用问答，知识库只是补充资料不是唯一依据，工具结果与资料可结合，敏感操作以确认结果为准）、`assistant.knowledge`（知识库补充资料包装与引用规则）、`assistant.agent`（业务工具调用规则）三份默认模板与占位符（`{{currentDate}} / {{knowledge}} / {{attachmentNotes}} / {{styleHint}}`）；`SAFETY_FOOTER`（不信任 `<untrusted_data>` 指令、不泄露提示词/密钥、不编造数据、敏感操作服从人工确认）始终由系统强制追加，模板无法覆盖。覆盖值存 `ai_agent_config.prompt_overrides`（迁移 `0064_ai_prompt_overrides.sql`，同时为 `ai_run_checkpoint` 增加 `context` 列）；`GET /api/v1/ai/config` 返回 `prompts[]`（key、占位符、默认值、当前值、是否已自定义）与只读 `safetyFooter`；新增 `PATCH /api/v1/ai/config/prompts` 保存覆盖或 `value: null` 恢复默认（单条 ≤ 8000 字符），审计只记 `key/customized/length` 不记全文；原「自定义系统提示词」保留为租户附加说明追加在系统提示词之后。
- **前端统一与弹窗**：`AiCenter.tsx` 移除「知识问答 / 业务智能体」模式切换与两套状态，统一为单一对话流（自动检索知识库 + 工具调用），合并为 6 条建议问题；工具按钮常驻并标注「需确认」；确认弹窗不可关闭/不可点遮罩/不可 Esc，展示工具名、说明与参数 JSON（截断 2000 字符），提供「拒绝执行 / 确认执行」，流式与非流式均处理 `SUSPENDED` 并通过 `chatApi.resumeRun` 恢复；`AiTab.tsx` 新增「提示词模板」页签（三个模板可编辑、占位符提示、已自定义标签、保存、恢复默认、只读安全底线），「护栏与配额」页签把开关改为「无审核模式（跳过敏感操作确认）」，开启时显示橙色警告；`services/api.ts` 新增 `ChatSuspended`、`chatApi.resumeRun`、`aiApi.updatePrompt` 等类型；Web i18n 中英同步新增/改写（统一助手文案、无审核模式、提示词模板、需确认标签），删除旧模式切换与未使用键。
- **契约与生成物**：`openapi-contracts.ts` 扩展 `chatTurn` 增加 `trace`，`POST ai/chat/ask` 返回 `ChatTurn | ChatSuspended`，新增 `POST ai/chat/runs/{runId}/resume` 与 `PATCH ai/config/prompts`；重新生成 `openapi.json`（374 路径）与 `apps/web/src/services/generated/*`。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；统一助手不新增任何绕过权限的通道——工具列表按实时 RBAC 与租户策略过滤，写工具执行前再次校验权限，确认键绑定工具名与规范化参数防篡改，checkpoint 按租户+用户隔离并 15 分钟过期、原子 claim 防重复消费；无审核模式仅跳过弹窗，权限校验、策略禁用与审计仍生效；提示词覆盖仅允许修改三份模板，`SAFETY_FOOTER` 始终强制追加，模板内容经长度限制与审计（不记全文），知识库/附件内容继续以 `<untrusted_data>` 包裹并保留注入检测；挂起与恢复的 token 用量按增量记账，配额校验保留；未新增权限，模型端点仍限 https/本机回环且密钥不回显；开发构建与 3001 本机进程重启不涉及生产部署。
- **验证**：API/Web `tsc --noEmit` 通过；新增 `test/ai-unified-assistant.test.ts` 4 项（知识库与工具并存且写入工具挂起→错误键 409/不存在 404→确认后执行并落库且不可重复确认；拒绝确认不执行并在轨迹标记 denied；无审核模式直接执行且事件无 confirm/suspended、无写权限用户工具不绑定且强行调用被拒回传；提示词覆盖进入系统提示词并强制追加安全底线、审计不记全文、超长 400、恢复默认回退）；更新 `test/ai-rag-chat.test.ts`（force 无模型走 LOCAL 不再拒答、新系统提示词断言）；AI 定向 13 文件 74 项通过；全量 API 测试 79 文件 412 项通过（`--maxWorkers=1`，基线 78 文件 408 项）；Web i18n 中英各 4020 键无重复且键集一致；重新编译 `.nexus-dev-build` 并重启 3001（新 PID 33560，保留 `.data/pglite` 与加密密钥），日志确认 `PATCH /api/v1/ai/config/prompts`、`POST /api/v1/ai/chat/runs/:runId/resume` 已映射，`/api/v1/health` 200、未登录 `/api/v1/ai/config` 与 `/api/v1/ai/usage` 401、未登录 POST resume 与既有 POST 接口一致返回 403（CSRF）、5173 代理 200；`openapi.json` 含新路由且无 `tenantWhitelisted` 残留；迁移 `0064` 已通过 `migrate-0047.mjs` 应用到 `.data/pglite`（已确认 `ai_agent_config.prompt_overrides` 与 `ai_run_checkpoint.context` 列存在），随后重启 3001（PID 9916）。
- **未验证**：浏览器端实际交互（统一助手对话、确认弹窗、无审核模式开关与警告、提示词模板编辑/恢复默认、移动端布局）待用户刷新 5173 并重新登录后验证；真实上游模型的工具调用与挂起恢复未联调（仅本机 SSE 假模型测试覆盖）；3001 重启导致内存会话失效需重新登录；未验证生产部署环境。

### 制造费用按工时分摊（已完成）

- **背景**：README 此前记录「制造费用分摊按归集金额直接分摊，未按工时分摊」。本轮补齐：基于期间内生产报工（`production_report.work_hours`）按在产工单工时比例自动分摊制造费用池余额，保留手工指定金额分摊。
- **共享校验**：`packages/shared/src/schemas.ts` 新增 `manufacturingOverheadAllocateByHoursSchema`（`businessDate?` 可选日期、`dryRun?` 预览开关，`.strict()`）并重新编译 shared。
- **后端**：`extended.service.ts` 新增 `allocateManufacturingOverheadByHours`（`POST /api/v1/extended/manufacturing-overheads/:id/allocate-by-hours`，权限同手工分摊：`manufacturing:manage` + `finance:ledger:manage`）——行锁读取费用池（不存在 404、已全部分摊 409），按费用池账套与 `YYYY-MM` 期间（`report_date` 在当月 1 日至月末）汇总 `production_report.work_hours`，仅统计状态为 `IN_PROGRESS` 且同账套的在产工单（无有效工时返回 400，新增错误文案 `err.manufacturing.overheadNoWorkHours` 中英同步）；将待分摊余额（`amount − allocated_amount`）按工时占比分摊，前 n−1 张按 6 位小数向下取整、最后一张（按工时降序、id 升序排列）承担尾差，保证合计等于余额；`dryRun: true` 返回预览（工单号/产品/工时/金额、合计工时、余额）且不落库、不写凭证；正式执行在行锁内回写各工单 `overhead_cost`、生成借 `5001 生产成本` / 贷 `5101 制造费用` 自动凭证（`sourceType=MANUFACTURING_OVERHEAD_ALLOC`）、更新费用池 `allocated_amount/status/allocations/allocated_at`，写审计 `manufacturing.overhead.allocate`（`basis: 'WORK_HOURS'`、合计工时、明细与凭证号）。`extended.controller.ts` 新增对应路由。
- **前端**：`ManufacturingOverheadPage.tsx` 操作列新增「按工时分摊」按钮与弹窗（`AllocateByHoursModal`）：打开即调用 `dryRun` 预览，展示待分摊余额、合计工时与按工时分摊表（工单号·产品、工时、分摊金额），可选业务日期（默认期末），确认后执行并刷新制造费用、生产工单与财务缓存；`services/api.ts` 新增 `allocateManufacturingOverheadByHours`；Web i18n 中英各新增 7 个 `ext.mfgOverhead*` 键。
- **契约与生成物**：`openapi-contracts.ts` 登记 `post extended/manufacturing-overheads/{id}/allocate-by-hours`（输出含 `dryRun/overhead/totalHours/allocations/entryId/voucherNo/allocatedAmount/remaining`）；重新生成 `openapi.json`（375 paths）并同步 `apps/web/src/services/generated/*`。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；按工时分摊复用既有权限（`manufacturing:manage` + `finance:ledger:manage`）与租户 RLS，费用池/工单/报工均按账套（`legalEntityCond`）与租户过滤；费用池与工单在事务内行锁（`FOR UPDATE`），已全部分摊返回 409 防重复，非 `IN_PROGRESS` 工单不参与分摊；金额服务端按 Decimal 6 位小数计算并处理尾差，凭证经 `postAutoJournal` 校验借贷平衡与期间；`dryRun` 只读预览不加锁不落库；审计只记工时与金额明细，不涉及密钥或敏感信息；无新增权限与数据库迁移，开发构建与 3001 本机进程重启不涉及生产部署。
- **验证**：API/Web `tsc --noEmit` 通过；`test/gap-closure.test.ts` 新增 3 项（手工分摊后按工时分摊剩余金额 6:3:1 → 480/240/80 并校验凭证 `5001:D800.000000`/`5101:C800.000000`、工单 `overhead_cost` 680/240/80、期间外与未开工工单报工不计入、`dryRun` 不落库、重复分摊 409；等比例尾差 100 → 33.333333×2 + 33.333334 且合计 100；无在产有效工时 400、按账套过滤工时只分摊同账套在产工单）；gap-closure 定向 11 项通过；全量 API 测试 79 文件 415 项通过（`--maxWorkers=1`，基线 79 文件 412 项）；Web i18n 新增 7 键中英各出现一次、无重复；重新编译 `apps/api/node_modules/.nexus-dev-build`（含新方法与错误文案），运行 `openapi.js`（375 paths）与 `scripts/sync-openapi.mjs`；重启 3001（新 PID 9980，保留 `.data/pglite` 与加密密钥），日志确认 `POST /api/v1/extended/manufacturing-overheads/:id/allocate-by-hours` 已映射，`/api/v1/health` 200、未登录 GET overheads 401、未登录 POST 新路由 403（CSRF，与既有 POST 一致）、5173 代理 health 与页面 200、`.data/api.err.log` 为空。
- **未验证**：浏览器端「按工时分摊」按钮、预览弹窗与确认分摊的实际交互待用户刷新 5173 并重新登录后验证；未做 Playwright 端到端验证；3001 重启导致内存会话失效需重新登录；未验证生产部署环境。

### 知识库默认入口与「使用知识库」权限（已完成）

- **背景**：并非所有员工都会使用 AI 助手；此前知识库只读接口与 `/knowledge` 页面均要求 `ai:assistant:use`，未开通助手的员工无法检索知识库，且 `/ai` 页面只提供智能助手入口。本轮拆分只读权限并默认展示知识库问答，让全员可直接检索知识库，需要汇总分析或办理业务时再转交智能助手。
- **权限与迁移**：`packages/shared/src/constants.ts` 新增 `PERMISSIONS.AI_KNOWLEDGE_USE = 'ai:knowledge:use'` 并重新编译 shared；新增迁移 `0065_knowledge_use_permission.sql`（插入 `ai:knowledge:use` 权限，并授予所有 `ADMIN` 角色与已拥有 `ai:assistant:use` 的角色，幂等 `ON CONFLICT DO NOTHING`），登记 `_journal.json`（when=1799251200000）；`seed.ts` 权限定义与 `i18n.ts` 权限名称中英同步（`perm.ai:knowledge:use`：使用知识库 / Use the knowledge base）。
- **权限守卫 OR 语义**：`permissions.decorator.ts` 新增 `REQUIRED_ANY_PERMISSIONS / RequireAnyPermissions(...codes)`；`permissions.guard.ts` 同时读取 `requiredPermissions`（AND）与 `requiredAnyPermissions`（OR），两者皆空放行，任一不满足抛 403 `PERM_DENIED`。`RagController` 移除类级 `ai:assistant:use`，7 个只读方法（`spaces / documents / document / downloadFile / versions / versionDetail / search`）改为 `@RequireAnyPermissions(ai:knowledge:use, ai:assistant:use)`，写方法维持 `@RequirePermissions(ai:config:manage)`；`AiKnowledgeController` 移除类级 `ai:config:manage`，`list / create / update / remove` 显式声明 `ai:config:manage`，`search` 改为任一权限；`RagService.assertReader` 允许 `ai:knowledge:use` 或 `ai:assistant:use`，文档/空间 ACL 与租户 RLS 过滤保持不变。智能助手对话接口（`/ai/chat/*`、`/ai/agent/*`、`/ai/stream`）仍仅 `ai:assistant:use`。
- **前端默认知识库问答**：新增 `pages/knowledge/KnowledgeQaPanel.tsx`（搜索框、知识空间多选、示例问题、结果卡片含标题/章节/分类/摘录/相关度、证据不足提示、点击标题打开 `DocDetailDrawer` 查看原文；传入 `onAskAssistant` 且具备 `ai:assistant:use` 时显示「问 AI 助手」入口并携带问题跳转）。`AiCenter.tsx` 改用 `usePermissions()`，`/ai` 默认进入「知识库问答」视图，具备助手权限时顶栏 `Segmented` 切换「知识库问答 / 智能助手」，无助手权限时显示提示且仅可用知识库问答；支持从知识库工作台带 `location.state.question` 跳转并预填助手输入框。`KnowledgeWorkspace.tsx` 在文档区顶部嵌入紧凑问答面板，可读权限改为 `ai:knowledge:use` 或 `ai:assistant:use`，管理员仍保留全部维护按钮；`AppShell.tsx` 菜单将「知识库」移到「智能助手」之前，入口权限改为任一权限（`/ai` 菜单与顶栏「问 AI」仍要求 `ai:assistant:use`）；`MobileTabBar.tsx` 的 AI 标签对「任一权限」可见（仅知识库权限时显示「知识库问答」并进入 `/ai` 默认知识库视图）；`Dashboard.tsx` 首屏主按钮在无助手权限但可读知识库时改为「知识库问答」。`styles.css` 新增 `.nx-ai-shell-single / .nx-ai-knowledge-body / .nx-kb-qa*` 样式；Web i18n 中英各新增 26 个 `kb.qa*` 键。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；新增只读权限 `ai:knowledge:use` 仅开放知识库空间/文档/文件/版本/混合检索的只读接口，所有查询继续经租户 RLS、账套/空间/文档 ACL（`allowAcl`）过滤，越权文档返回 403/不可见；所有写操作（空间与文档增改删、上传、导入、批量、重建索引、评测、同步日志、连接器、向量模型）仍要求 `ai:config:manage`，智能助手对话与工具执行仍要求 `ai:assistant:use` 与工具权限交集；权限守卫保持默认拒绝（无元数据且无权限不放行，OR 组无任一命中即 403）；`RequireAnyPermissions` 不改变既有 AND 守卫语义，迁移仅新增权限行与角色授权、不改表结构；未改变模型端点策略与 CORS/暴露面；开发构建与 3001 本机进程重启不涉及生产部署。
- **验证**：API/Web `tsc --noEmit` 通过；新增 `test/knowledge-access.test.ts` 4 项（0065 迁移权限与 ADMIN/助手角色授权、普通角色不授予；仅 `ai:knowledge:use` 可读空间/文档/详情/检索且 ACL 隔离、写操作全部 403、`ai:assistant:use` 仍可读、无权限 403、跨租户不可见；`RagController` 7 个只读方法任一权限放行/无权限 403 且写方法需配置管理；旧知识库控制器搜索任一权限、增删改查需配置管理、403 响应码 `PERM_DENIED`）；全量 API 测试 80 文件 419 项通过（`--maxWorkers=1`，基线 79 文件 415 项）；Web i18n 中英各 4052 键、无重复且键集一致；重新编译 `apps/api/node_modules/.nexus-dev-build`（含 `RequireAnyPermissions` 与守卫 OR 逻辑），停止旧 3001 进程（PID 9980）后运行 `migrate-0047.mjs .data/pglite` 应用 0065（共 66 条迁移；`permission` 已含 `ai:knowledge:use`「使用知识库」、`ADMIN` 已授权且无遗漏角色），后台重启 3001（新 PID 40636，保留 `.data/pglite` 与加密密钥，5173 保持运行）；冒烟：`/api/v1/health` 200、未登录 `GET /ai/rag/spaces` 401、未登录 POST 与既有 POST 一致返回 403（CSRF）、管理员登录 `/auth/me` 含 `ai:knowledge:use`（92 项权限）、`GET /ai/rag/spaces` 200、`POST /ai/rag/search` 返回 `hits/insufficient/candidates/coverage`；`.data/api.err.log` 为空。
- **未验证**：浏览器端知识库问答面板（搜索、空间筛选、结果卡片、查看原文、证据不足/无命中提示）、`/ai` 默认知识库视图与「知识库问答 / 智能助手」切换、无助手权限账号的只读体验、知识库工作台嵌入面板与移动端布局待用户刷新 5173 并重新登录后验证；未做 Playwright 端到端验证；仅持 `ai:knowledge:use` 的普通员工账号需管理员在角色权限中勾选「使用知识库」后验证；3001 重启导致内存会话失效需重新登录；本轮未新增或修改 OpenAPI 路由，`openapi.json` 与生成物无需重新生成；未验证生产部署环境。

### 回退独立知识库问答界面、默认知识库检索模式改为强制（迁移 0066，已完成）

- **背景**：上一轮在 `/ai` 内新增的独立「知识库问答」视图导致顶栏与面板标题重复、助手界面被拆分，用户明确不需要单独界面；改为保留 `/ai` 原有统一智能助手界面，仅将个人偏好中的知识库检索模式默认值设为「强制（force）」，让不熟悉 AI 的员工默认基于企业知识库回答。
- **前端回退**：`AiCenter.tsx` 恢复为单一智能助手界面（移除 `usePermissions`、视图切换与 `location.state` 预填），仅保留 `DEFAULT_SETTINGS.ragMode = 'force'`；`KnowledgeWorkspace.tsx` 移除嵌入的问答面板并恢复原布局，仍保留 `ai:knowledge:use` 或 `ai:assistant:use` 的可读权限；删除 `pages/knowledge/KnowledgeQaPanel.tsx`；`styles.css` 移除 `.nx-ai-shell-single / .nx-ai-knowledge-body / .nx-kb-qa*` 面板样式（保留文档问答样式 `.nx-kb-qa-view / .nx-kb-qa-editor / .nx-kb-qa-card`）；Web i18n 删除 26 个 `kb.qa*` 键（保留 `kb.qaCount` 供文档列表展示），中英各 4027 键一致；`MobileTabBar.tsx` 对仅持 `ai:knowledge:use` 的账号显示「知识库」并进入 `/knowledge`，`Dashboard.tsx` 主按钮对仅知识库权限账号改为「知识库」入口；`AppShell.tsx` 菜单顺序与「任一权限」入口保持不变。
- **后端默认值**：`schema/ai.ts` 中 `ai_conversation.rag_mode` 与 `ai_user_preference.rag_mode` 默认值改为 `'force'`；`chat.service.ts` 中 `preferences / updatePreferences / createConversation / ensureConversation / ask / persistTurn / resumeRun` 等缺省回退统一改为 `'force'`（`ragModeSchema` 仍保留 `off / auto / force` 三档，显式 `off` 与 `auto` 仍可保存，行为不变）；新增迁移 `0066_default_rag_mode_force.sql`（两张表 `SET DEFAULT 'force'` 并将既有 `auto` 行更新为 `force`，不覆盖用户显式设置的 `off`），登记 `_journal.json`（idx 66, when=1799337600000）。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；本轮仅调整默认值与前端界面回退，未新增或放宽任何权限：知识库只读接口仍要求 `ai:knowledge:use` 或 `ai:assistant:use`（`RequireAnyPermissions`），写操作仍需 `ai:config:manage`，助手对话仍需 `ai:assistant:use`，查询继续受租户 RLS 与空间/文档 ACL 约束；迁移只修改列默认值与 `auto` 数据行，不改变表结构、不涉及权限表；默认检索模式为 `force` 仅影响未显式选择 `off` 的用户，显式关闭知识库检索的偏好仍被尊重；未改动模型端点策略、CSRF、CORS 或暴露面；开发构建与 3001 本机进程重启不涉及生产部署。
- **验证**：API/Web `tsc --noEmit` 通过；`ai-rag-chat.test.ts` 补充断言：无偏好记录用户 `preferences()` 默认 `ragMode: 'force'`、新建会话默认 `ragMode: 'force'`；定向测试 `ai-rag-chat.test.ts`（10 项）与 `knowledge-access.test.ts`（4 项）通过；全量 API 测试 80 文件 419 项通过（`--maxWorkers=1`）；Web i18n 中英各 4027 键、无重复且键集一致；重建 `apps/api/node_modules/.nexus-dev-build`（`chat.service.js` 含 `force` 缺省回退），停止旧 3001 进程（PID 40636）后运行 `migrate-0047.mjs .data/pglite` 应用 0066（共 67 条迁移；校验两表 `rag_mode` 列默认值均为 `'force'::character varying`，`ai_conversation` 现存 2 条 `force` + 1 条 `off`、`ai_user_preference` 1 条 `off`，无 `auto` 残留），后台重启 3001（新 PID 37908，保留 `.data/pglite` 与加密密钥，5173 保持运行）；冒烟：`/api/v1/health` 200、管理员登录成功（`/auth/me` 含 `ai:knowledge:use` 共 92 项权限）、`GET /ai/chat/preferences` 200（保留管理员既有显式 `off` 偏好）、`GET /ai/rag/spaces` 200；`.data/api.err.log` 为空。
- **未验证**：浏览器端 `/ai` 统一助手界面恢复效果、默认「强制」模式的新用户提问体验、知识库工作台与移动端布局待用户刷新 5173 并重新登录后验证；未做 Playwright 端到端验证；管理员浏览器中已有偏好行若为显式「关闭」需在个人偏好中手动切回「强制」；3001 重启导致内存会话失效需重新登录；本轮未新增或修改 OpenAPI 路由，`openapi.json` 与生成物无需重新生成；未验证生产部署环境。

### 智能助手完善：默认自动检索、思考过程展示与会话独立异步（迁移 0067/0068，已完成）

- **背景**：用户要求继续优化 `/ai` 智能助手界面，知识库检索默认使用「自动」，AI 回复展示思考过程，各会话互不影响、异步生成，并全面完善 AI 功能与页面。
- **默认检索自动**：`schema/ai.ts` 中 `ai_conversation.rag_mode` 与 `ai_user_preference.rag_mode` 默认值恢复 `'auto'`，`chat.service.ts` 的 `preferences / updatePreferences / createConversation / ensureConversation / ask / resumeRun` 缺省回退统一为 `'auto'`；新增迁移 `0067_rag_mode_default_auto.sql`（两张表 `SET DEFAULT 'auto'`，并将既有 `force` 行更新为 `auto`，保留用户显式设置的 `off`），登记 `_journal.json`（idx 67, when=1799424000000）；前端 `DEFAULT_SETTINGS.ragMode = 'auto'`。
- **思考过程**：`chat.service.ts` 从模型流式分片提取推理内容（兼容 `reasoning_content`、`reasoning`、`thinking` 多字段及内容块，LangChain 流式位于 `AIMessageChunk.additional_kwargs.reasoning_content`），并用 `ThinkTagSplitter` 将回答正文中内联的 think 标签流式拆分为思考过程与正式回答（支持跨分片闭合标签缓冲，标签不泄漏到回答）；`thinking` SSE 事件仅实时推送不入库，`end` 的 `turn.reasoning` 随轮次持久化（`ai_query_log.reasoning`，迁移 `0068_ai_query_reasoning.sql`，截断 32000 字符并经 `scrub` 脱敏），历史 `publicTurn` 返回 `reasoning`，`exportMarkdown` 导出含「思考过程」引用块；捕获 `PartialStreamError` 时使用已累计推理内容避免重复拼接。
- **会话独立异步**：`RagChatService` 新增 `runs: Map<runId, ActiveRun>` 与 `startRun / attachRun / activeRuns / stopRun`：`executeRun` 在服务端后台运行，SSE 连接断开只解绑订阅不中止生成，显式停止才 `abort`，完成运行保留 10 分钟供重连；`chat.controller.ts` 的 `stream` 返回 `x-nexus-run-id`，新增 `GET /ai/chat/runs/active`（仅本人运行）、`GET /ai/chat/runs/:runId/stream?afterSeq`（同步回放内存缓冲或落库 `runEvents` 后继续实时推送，可带 `Last-Event-ID`）、`POST /ai/chat/runs/:runId/stop`；同租户同用户同会话已有运行中任务时返回 409 `ai.chat.runInProgress`；跨用户或跨租户访问运行返回 404；`openapi-contracts.ts` 登记 3 条新路由（AI 路由契约 31 条）并重新生成 `openapi.json`（378 paths）与 `apps/web/src/services/generated/*`。
- **前端**：`services/api.ts` 抽出 `streamChatSse`（统一 401 会话过期事件、读取 `x-nexus-run-id`），新增 `chatApi.activeRuns / streamRun / stopRun`，`streamAsk` 支持 runId 回调，`ChatTurn` 增加 `reasoning`；`AiCenter.tsx` 改为按会话维护 `RunEntry` Map（`runsRef` + `runsTick`）：切换/新建会话不再 `abort` 正在生成的回复，各会话可并行生成，`visibleEntry` 按当前会话或草稿键选取并支持同会话重连，`startRun / runLifecycle / adoptConversationRun / adoptExternalRun / stopRunEntry` 覆盖流式生成、自动重试、等待确认挂起、后台运行发现（15 秒轮询 `activeRuns`）与服务端停止；侧栏会话项显示运行中旋转图标或等待确认图标，顶栏显示「N 个会话正在生成」计数；新增 `ThinkingPanel`（思考过程折叠面板：推理文本、知识库检索模式/命中条数/资料不足提示、工具调用轨迹；流式默认展开、历史默认折叠），历史轮次与待确认轮次均显示；确认弹窗与停止按钮按当前会话运行条目渲染并带 loading；`styles.css` 新增浅色 `.nx-ai-thinking*`、`.nx-ai-running-pill`、`.nx-ai-conv-title-text` 等样式；Web i18n 中英各新增 12 个键（`ai.chat.thinking.*`、`ai.chat.runningCount`、`ai.chat.runningConvTip`），中英各 4039 键无重复且键集一致。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；运行管理路由全部在登录认证 + 权限守卫（`ai:assistant:use`）+ 租户 RLS 下，`activeRuns / attachRun / stopRun` 仅允许发起人本人访问（同租户其他用户返回 404），会话与运行归属按 `tenantId + userId` 校验；同会话并发运行返回 409 防重复调用模型；运行事件仅存已脱敏的公开事件（`thinking / delta` 不写入 `runEvents`），思考过程持久化经 `scrub` 脱敏并截断 32000 字符且仅随会话所有者可见的历史与导出返回；模型端点仍限 `https` 或本机回环 `http`，密钥不回显；未新增或放宽任何权限，未改动 CSRF/CORS/暴露面；开发构建与 3001 本机进程重启不涉及生产部署。
- **验证**：API/Web `tsc --noEmit` 通过；`test/ai-rag-chat.test.ts` 13 项通过（新增：`reasoning_content` 流式/持久化/导出、内联 think 标签跨分片拆分且不泄漏到回答、两会话并行 barrier 证明、同会话 409、跨用户 404、`activeRuns`、断开订阅后续跑并可重连回放、显式停止产出 `STOPPED` 并持久化）；全量 API 测试 80 文件 422 项通过（`--maxWorkers=1`，基线 80 文件 419 项）；Web i18n 中英各 4039 键、无重复且键集一致；重新编译 `apps/api/node_modules/.nexus-dev-build`，运行 `openapi.js`（378 paths）与 `scripts/sync-openapi.mjs`；停止旧 3001 进程（PID 37908）后运行 `migrate-0047.mjs .data/pglite` 应用 0067/0068，后台重启 3001（新 PID 33872，保留 `.data/pglite` 与加密密钥，5173 保持运行）；冒烟：`/api/v1/health` 200、未登录 `/ai/config` 401、未登录 `/ai/chat/runs/active` 401、管理员登录后 `/ai/chat/runs/active` 200、`/ai/rag/spaces` 200、`.data/api.err.log` 为空。
- **未验证**：浏览器端实际交互（思考过程面板展开/折叠、多会话并行切换与后台生成、重连与停止按钮、侧栏与顶栏运行指示）待用户刷新 5173 并重新登录后验证；真实上游模型的 `reasoning_content` 流式输出（测试使用本地 mock SSE 服务）；管理员已保存的个人偏好为显式「关闭」，需在个人偏好中切换为「自动」；未做 Playwright 端到端验证；3001 重启导致内存会话失效需重新登录；未验证生产部署环境。

### AI 权限体系统一、工具可见性与确认/模型权限校验（已完成）

- **背景**：用户要求按账号权限开放 AI 能力：管理员权限不受限、工具可全部调用；普通用户不能使用管理员功能；并盘点 AI 尚未覆盖的能力。
- **权限元数据与工具发现**：`openapi-document.ts` 的 `attachAgentMetadata` 改为 `getAllAndOverride` 同时读取方法级/类级 `@RequirePermissions` 与 `@RequireAnyPermissions`，写入 `x-nexus-agent.requiredAnyPermissions`（修复报表、订阅等类级权限与 OR 权限端点此前被发现为无权限工具）；`tool-spec.ts` 新增 `toolAccessible`（AND + OR 语义）并在 `ToolRegistry.list / call` 统一使用；`tool-discovery.ts` 支持 `in: path` 参数（uuid/枚举/字符串/数字校验），调用时用 `encodeURIComponent` 替换路径模板并从查询参数剔除，同时排除 `/download`、`/render` 路径；无路径参数定义或类型不支持的端点跳过。
- **控制器权限补齐与工具暴露收口**：`OrganizationController.listLegalEntities / listUnits`、`IdentityAdminController.listRoles` 增加 `@RequireAnyPermissions` 并保留运行时权限校验双保险；`ExtendedController` 静态只读 GET 补 `@RequirePermissions(extendedPermission(..., 'view'))`（资产/制造/合同/预算/项目/薪资），动态 `GET :entity`、薪资汇总、`PrintController.listTemplates / render`、`AttachmentController.list / download` 标注 `@AgentTool({ expose: 'deny' })` 不再暴露给助手；`AiToolCatalog` 的 `RagKnowledgeService` 由 `import type` 改为值导入，修复 `@Optional()` 注入为 undefined 导致 `rag_knowledge_search` 权限为空并退化为旧检索的问题。
- **确认与模型使用权限**：`RagChatService.resumeRun` 与 `AgentService.resumeRun` 在 `decision=approve` 前校验 `ai:proposal:confirm`（缺失返回 403，新增 API i18n `ai.chat.confirmDenied` 中英），`reject` 不受限；`AgentService.capabilities / ask` 的旧模型回退就绪判断与 `useModel` 分支补 `ai:model:use` 校验；`RagChatService.modelCatalog` 返回 `modelUseAllowed`；`AiToolCatalog.catalog` 返回 `canConfirm / modelUseAllowed / requiredAnyPermissions`；`openapi-contracts.ts` 同步 `get ai/tools` 与 `get ai/models` 契约并重新生成 `openapi.json`（378 paths）与 `apps/web/src/services/generated/api-paths.ts`。
- **前端权限可见性**：`AiCenter.tsx` 按 `/auth/me` 权限裁剪交互：无 `ai:model:use` 时禁用模型选择、提示使用本地知识库检索并显示本地模式标签；无 `ai:proposal:confirm` 时确认按钮禁用并提示只能拒绝（内联确认卡与弹窗一致）；工具面板展示每个工具的所需权限（含 OR 权限）；无 `ai:assistant:use` 的 403 页在具备 `ai:knowledge:use` 时提供「前往知识库」；个人偏好弹窗新增「我的 AI 权限与额度」卡片（外部模型调用、确认写操作、可用工具数、今日 tokens / 每日上限）；`AiTab` 工具策略表展示 OR 权限；`AppShell` 设置菜单入口移除 `ai:model:use`（仅 `ai:config:manage` 可进入 AI 设置）；Web i18n 中英各新增 13 键（`ai.chat.*` 11 个、`ai.agent.confirmNoPerm`、`ai.agent.toolPermissions`），中英各 4052 键无重复且键集一致。
- **AI 功能盘点**：已具备——多模型渠道/模型管理与加密密钥、向量/本地嵌入、知识库空间与 ACL、检索自动/强制/关闭、统一助手流式与思考过程、会话独立异步/重连/停止、工具自动发现（131）+ 内置（11）、人工确认、个人偏好、用量统计、知识库中心、命令面板与审计；**尚未覆盖/可规划**——回答点赞点踩与反馈闭环、按模型/渠道的用量与成本统计、AI 自动生成会话标题、多模型对比回答、共享提示词/常用问题库、对话分享链接与 PDF 导出、团队级 AI 使用审计视图（按用户/工具汇总）、配额接近上限的用户端提前提示、工具结果缓存与引用高亮增强。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；权限由服务端 `PermissionsGuard`、会话实时权限与租户 RLS 三层校验，前端仅做可见性提示；管理员（ADMIN 角色）在 `resolvePermissions` 中持续合并数据库全部权限与内置权限；`/ai/tools` 与模型绑定工具均按 AND+OR 过滤，越权或未知工具由 `ToolRegistry.call` 二次拒绝并写审计；确认写操作需 `ai:proposal:confirm`，外部模型调用需 `ai:model:use`；通知、我的审批、可访问账套、搜索/简报等无额外权限的端点均按当前用户与权限在服务端裁剪；未新增或放宽任何路由权限与暴露面。
- **验证**：API/Web `tsc --noEmit` 通过；定向测试通过：`ai-discovery` 6 项（新增路径参数校验替换、OR 权限、类级权限元数据）、`ai-unified-assistant` 5 项（新增无确认权限账号批准返回 403、拒绝可完成）、`ai-model-catalog` 3 项（新增 `modelUseAllowed`）、`ai-config / ai-rag-chat / ai / legal-entity-books`；全量 API 测试 80 文件 426 项通过（`--maxWorkers=1`）；重新编译 `.nexus-dev-build`、重新生成 `openapi.json`（378 paths）与 `apps/web/src/services/generated/api-paths.ts`；停止旧 3001 进程后后台重启（新 PID 37596，保留 `.data/pglite` 与加密密钥，5173 保持运行）；冒烟：`/api/v1/health` 200、未登录 `/ai/config` 401、管理员登录成功（92 项权限）、`/ai/tools` 返回 142 个工具（`canConfirm:true`、`modelUseAllowed:true`，无权限工具仅剩 10 个本人范围端点，OR 权限工具 3 个，`rag_knowledge_search` 需 `ai:assistant:use`）、`/ai/models` 返回 `modelUseAllowed:true`。
- **未验证**：浏览器端以普通用户账号验证工具面板裁剪、模型选择禁用、确认按钮禁用、偏好弹窗权限卡片与 403 跳转知识库待用户刷新 5173 并重新登录后验证；真实上游模型多轮工具调用未联调（沿用本机 mock 测试）；AI 功能盘点中的建议项本轮未实现；未验证生产部署环境。

### AI 洞察九项增强、自动标题/对比/反馈/分享/成本审计与推理步数放开（迁移 0069，已完成）

- **背景**：用户指出最大推理步数限制过强，要求不要过度限制模型能力，并实现此前盘点的 9 项 AI 能力：回答点赞/点踩与反馈闭环、按模型/渠道的用量与成本统计、AI 自动生成会话标题、多模型并排对比、共享提示词库/常用问题模板、会话分享链接与 PDF/Markdown 导出、团队级 AI 使用审计视图、配额接近上限的提前提示、工具结果引用高亮增强。
- **推理步数放开**：`aiAgentConfigSchema` 与 `aiUserPreferenceSchema` 的 `maxSteps` 保持 0–200（0 表示不限制）；迁移 `0069_ai_insights.sql` 将 `ai_agent_config.max_steps` 默认值改为 0 并把旧默认 6 迁移为 0；`chat.service.ts` 新增 `stepGuard()`：`maxSteps=0` 时不限轮次（仍受 200 轮硬上限、单轮时间预算、防循环重复与连续失败保护约束，工具始终绑定直至模型主动给出最终回答），`>0` 时按配置轮数执行并在最后一轮传入未绑定工具的模型强制收敛；前端个人偏好与租户设置 `InputNumber` 允许 0–200（0 文案「不限制」），状态栏显示「推理步数：不限制」。
- **数据结构与迁移 0069**：`ai_query_log` 新增 `tool_sources jsonb not null default '[]'`；`ai_model` 新增 `input_price / output_price numeric(12,4) default '0'`（每百万 token 美元单价）；新增表 `ai_feedback`（唯一索引 `uk_ai_feedback_turn_user(tenant_id, query_id, user_id)`、状态索引）、`ai_model_usage_daily`（唯一索引 `uk_ai_model_usage_actor_day(tenant_id, user_id, usage_date, provider_key, model)`）、`ai_prompt_library`、`ai_conversation_share`（token 唯一索引）；四张新表均启用 RLS 策略（`tenant_id = current_setting('app.tenant_id', true)`），`_journal.json` 登记 idx 69。
- **回答反馈闭环**：`AiInsightsService` 与 `AiInsightsController` 新增 `POST /ai/chat/turns/:id/feedback`（`ai:assistant:use`，仅限本人轮次；支持 up/down 与取消 null；点踩可带原因 `inaccurate/missing_citation/outdated/format/other` 与备注；取消时删除记录；均写审计）、`GET /ai/feedback`（`ai:config:manage`，支持 rating/status/days/page/size 筛选，返回 total/up/down/open/resolved 与原因分布，question/answer 经 `scrub` 脱敏）、`PATCH /ai/feedback/:id`（处理为 RESOLVED 或重新打开，记录 note/handledBy/handledAt 与审计）；`RagChatService.history` 回读每条轮次的本人反馈。前端 `AiCenter.tsx` 在回答底部新增点赞/点踩按钮（再次点击取消），点踩打开 `FeedbackModal.tsx` 填写原因与备注；设置 → AI 新增「反馈」标签页 `AiFeedbackPanel.tsx`（统计卡、原因分布、筛选、回答展开、处理备注、重新打开）。
- **按模型成本与配额预警**：`guard.ts` 新增 `costMicrosFor()` 以整数（`BigInt` 微美元）按每百万 token 单价计算成本，`recordTokenUsage()` 同步写入 `ai_model_usage_daily`（渠道、模型、tokens、请求数、costMicros）；`ModelRegistryService` 与模型管理 schema 支持 `inputPrice/outputPrice`（`^\d{1,8}(?:\.\d{1,4})?$`）并在渠道模型新增/编辑/列表回显；`AiConfigService.usage()` 新增 `byModel`（按 totalTokens 降序）、`costMicros` 与 `quota { limit, used, remaining, ratio, level }`（level：`ok`、`warning ≥80%`、`critical ≥95%`、`exceeded ≥100%`），普通用户仅返回本人模型用量与成本。前端 `AiUsagePanel.tsx` 新增总成本卡片、配额等级标签与说明、「按模型 / 渠道统计」表；`AiModelsPanel.tsx` 增改模型价格字段与价格列；`AiCenter.tsx` 在输入区顶部展示配额预警 banner（warning/critical/exceeded）并在每轮结束刷新用量。
- **AI 自动生成会话标题**：`chat.service.ts` 新增 `generateTitleFor()`（非流式 invoke，超时与异常一律兜底返回 null）与 `cleanGeneratedTitle()`（去除「标题：」前缀、引号/书名号/编号、换行并截断 30 字）；首轮问答成功且模型被调用后自动以问答生成标题并记入 token 用量，失败回退首问截断；SSE `end` 事件携带 `title`，前端即时更新会话标题缓存；新增 `POST /ai/chat/conversations/:id/auto-title` 手动生成（空会话 400、非本人 404）；`AiCenter.tsx` 会话标题旁新增「重新生成标题」按钮。
- **多模型并排对比**：新增 `POST /ai/chat/compare`（`aiCompareSchema` 限 2–3 个 `{providerId, model}`，`question` 1–2000，可选 `ragMode/kbIds/outputStyle`），要求 `ai:model:use` 与每日配额；所有模型共享一次知识库检索、系统提示词与输出风格，并行调用各自模型，单个模型失败仅在对应结果返回 `error` 而不拖垮整体；成功结果记录 token 与按模型成本，写入 `ai.chat.compare` 审计，不写入会话与轮次历史；模型未启用或不属于当前租户返回 400。前端新建 `CompareModal.tsx`（最多选择 3 个模型、可填问题/检索模式/输出风格、并排卡片展示推理折叠、回答 Markdown、耗时/tokens/引用统计与单卡复制）。
- **团队共享提示词库**：表 `ai_prompt_library` 存标题、说明、内容、类型（`prompt` 提示词 / `question` 常用问题）、标签、启用状态与使用次数；路由 `GET /ai/prompts/library`（`ai:assistant:use`，支持 keyword/kind/includeDisabled；普通用户强制隐藏已停用项，响应带 `canManage`）、`POST/PATCH/DELETE /ai/prompts/library`（`ai:config:manage`，写审计）、`POST /ai/prompts/library/:id/use`（`ai:assistant:use`，仅启用项可计数 +1）。前端新增 `PromptLibraryDrawer.tsx`（助手内搜索、类型筛选、一键填入/写入输入框、管理员新建编辑删除）与设置页 `AiLibraryPanel.tsx`（管理表格、展开内容、搜索/类型筛选、显隐停用项）。
- **会话分享与导出**：表 `ai_conversation_share` 以 24 字节随机 base64url token 分享本人会话，支持 `expiresInDays`（0 或 null 永久）、撤销与查看计数；路由 `POST /ai/chat/conversations/:id/share`、`GET /ai/chat/conversations/:id/shares`、`DELETE /ai/chat/shares/:id`（幂等撤销）、`GET /ai/chat/shares/:token`（仍需登录 + `ai:assistant:use` 且限同租户，跨租户 404、撤销或过期 410；递增 viewCount/lastViewedAt 并写 `ai.share.view` 审计；返回问题/回答/思考/引用/工具来源的脱敏快照，附件仅 fileName/mimeType/kind/size，不含存储键、附件 ID 与下载 URL）；前端新增 `ShareModal.tsx`（有效期选择、生成并复制链接、分享列表、撤销）、只读页面 `AiSharePage.tsx`（`/ai/share/:token` 路由，410 过期页 / 404 不存在页），助手导出改为下拉（Markdown / PDF：新窗口写入全量 `escapeHtml` 的 HTML 并调用打印，带 `referrer: no-referrer`），Markdown 导出新增「数据来源」列表。
- **团队级 AI 使用审计视图**：新增 `GET /ai/audit?days=`（`ai:config:manage`，天数限制 1–90、默认 7），返回 `totals`（请求数、失败数、失败率、平均耗时、工具调用数、工具失败数/失败率、确认请求数、tokens、costMicros）、`byTool`（按工具聚合来源/调用/失败/失败率/确认数/平均耗时）、`byUser`（按用户聚合请求/失败/失败率/耗时/工具调用/工具失败/tokens/使用请求数并补登录名与显示名）、`recentFailures`（最近 20 条 error/denied 工具调用，args 与 result 经 `scrub` 截断）；前端设置 → AI 新增「审计」标签页 `AiAuditPanel.tsx`（天数切换、8 项统计卡、按工具表、按用户表与最近失败表）。
- **工具结果来源高亮**：新增 `ToolSourceRef { id: 'T1'…, tool, title, endpoint, args, recordCount, excerpt }`；`runToolLoop` 每次工具成功后记录来源，SSE `tool_result` 附带 `toolSource`，回传模型的 `ToolMessage` 增加 `[来源 T1：标题 · 接口]` 前缀供模型标注 `[T1]`，来源随轮次持久化到 `ai_query_log.tool_sources`（HITL 恢复检查点同步保留）；`exportMarkdown` 输出「数据来源」；前端 `AnswerMarkdown.tsx` 仅在来源实际存在时把 `[T1]` 渲染为可点击高亮按钮，`AiCenter.tsx` 展示来源 chips 与 `ToolSourceDrawer.tsx` 详情（参数、记录数、摘要），分享页与历史同步展示。
- **前端与契约汇总**：`services/api.ts` 新增全部类型与方法（反馈、提示词库、分享、对比、自动标题、审计、用量 byModel/cost/quota、工具来源、模型价格）；`AiTab.tsx` 新增「反馈」「提示词库」「审计」三个标签页；`AiCenter.tsx` 集成对比/提示词库/分享/自动标题/PDF 导出/配额预警/工具来源/步数不限；`styles.css` 追加浅色样式与 900px 以下对比单列；Web i18n 中英各 4263 键、无重复且键集一致（新增约 220 个键）；`openapi-contracts.ts` 登记全部新路由与响应 schema（含 toolSources、usage byModel/quota、模型价格、反馈/提示词库/分享/审计/对比/自动标题），`openapi.json` 与生成物待允许构建时重新生成。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；所有新增端点均处于登录会话 + `@RequirePermissions`（`ai:assistant:use` / `ai:config:manage` / `ai:model:use`）+ 服务端归属校验（`tenantId + userId`）与租户 RLS 之中；反馈仅本人可对本人轮次提交，列表与处理需 `ai:config:manage`；提示词库读取/使用需 `ai:assistant:use`、维护需 `ai:config:manage`，普通用户看不到也调不到停用项；分享 token 采用 24 字节密码学随机且可撤销/过期，读取仍需登录并限同租户（跨租户 404、撤销/过期 410），快照剥离存储键与附件 URL 并脱敏；密钥字段不落日志不回显；成本按整数微美元计算避免浮点误差；请求参数均经 strict zod 校验；PDF 导出对新窗口全部文本 `escapeHtml` 并禁 referrer；写操作、分享查看与工具调用均写审计；未新增或放宽任何权限与暴露面。
- **验证**：`apps/api` 与 `apps/web` `tsc --noEmit` 通过；新增 `apps/api/test/ai-insights.test.ts`（9 项，覆盖反馈闭环/归属与审计、提示词库权限与使用计数、分享 token/快照脱敏/计数/撤销/过期 410/跨租户 404、按模型成本与配额等级、团队审计聚合与时间窗口、自动标题生成与回退、多模型对比与用量成本且不落会话、工具来源 SSE/持久化/导出/反馈回读、`maxSteps=0` 不限制与有限步数末轮剥离工具）；全量 API 测试 `81 文件 435 项全部通过`（`--maxWorkers=1`，基线 80 文件 426 项）；Web i18n 中英各 4263 键无重复且键集一致、前端源码所有 `t('...')` 字面键均可解析；`tenantWhitelisted / NEXUS_AI_TENANTS / ai.config.tenantOff` 仅保留 `ai-config.test.ts` 中的兼容断言。
- **未验证**：按当前阶段约定未执行构建与发布——未重新编译 `apps/api/node_modules/.nexus-dev-build`、未重新生成 `openapi.json` 与 `apps/web/src/services/generated/*`、未对 `.data/pglite` 应用迁移 0069、未重启 3001（以上需获授权后执行：在 `apps/api` 目录 `npx tsc -p tsconfig.build.json --outDir node_modules/.nexus-dev-build`，运行 `node node_modules/.nexus-dev-build/openapi.js` 后在仓库根 `node scripts/sync-openapi.mjs`，停止旧 3001 进程后在 `apps/api` 目录后台启动 `node node_modules/.nexus-dev-build/main.js >> .data/api.out.log 2>> .data/api.err.log`，重启后需重新登录）；浏览器端交互（点赞点踩、反馈/提示词库/审计标签页、对比弹窗、分享页与 PDF 打印、配额 banner、工具来源抽屉、0 步数设置）未实测；真实上游模型的自动标题/对比/思考流未联调（测试使用本机 mock 服务）；未做 Playwright 端到端验证；未验证生产部署。

### 免审批模式改为用户级偏好、智能助手界面自行开关（迁移 0070，已完成）

- **背景**：免审批（无审核）模式原先由管理员在系统设置 → AI 设置的 Agent 卡片统一开关，存放在租户级 `ai_agent_config.auto_approve_danger`，普通用户无法自行控制。本轮将该开关彻底迁移到每位用户的个人偏好中，所有用户可在智能助手界面（偏好设置）自行开启或关闭，仅对本人会话生效，系统设置不再提供该开关。
- **数据结构与迁移 0070**：`0070_ai_user_auto_approve.sql` 为 `ai_user_preference` 增加 `auto_approve_danger boolean NOT NULL DEFAULT false`，并从 `ai_agent_config` 删除 `auto_approve_danger` 列（迁移 journal 追加 idx 70）；Drizzle `aiUserPreference` 增加字段、`aiAgentConfig` 移除字段。
- **共享契约与后端**：`@nexus/shared` 的 `aiAgentConfigSchema` 移除 `autoApproveDanger`（strict 模式将拒绝旧字段）、`aiUserPreferenceSchema` 增加 `autoApproveDanger`；`AiConfigService.effective()` / `runtimeSettings()` 改为读取用户偏好（默认 false），`preferences()` / `updatePreferences()`（`GET/PATCH /ai/preferences`）读写该字段，`view()` 的 `agent` 不再返回该字段，`updateAgent()` 不再处理；`RagChatService.chatPreferenceSchema`、`preferences()`、`updatePreferences()`（`GET/PATCH /ai/chat/preferences`）增加并持久化 `autoApproveDanger`，`tenantAgentConfig(tx, tenantId, userId)` 改为查询当前用户偏好；聊天 `ask`、挂起恢复 `resumeRun`、统一助手 `react-runner` 均按当前用户的 `autoApproveDanger` 决定是否跳过人工确认。`openapi-contracts.ts` 同步更新 `get ai/config`、`get/patch ai/preferences`、`get/patch ai/chat/preferences` 的响应/请求结构。
- **安全边界不变**：免审批只跳过 `needsConfirmation` 的人工确认弹窗；`ToolRegistry.call` 仍强制校验 `toolAccessible`（`requiredPermissions` / `requiredAnyPermissions`）、租户工具策略 `enabled`、模型权限 `ai:model:use`、租户 RLS 与 `ai.tool.call` 审计；同租户其他用户不会跟随他人的偏好。
- **前端**：系统设置 `AiTab.tsx` 的 Agent 卡片移除免审批开关与警告，改为提示「免审批模式已改为每位用户在智能助手偏好设置中自行开关」；`AiCenter.tsx` 偏好设置弹窗新增「免审批模式」开关与开启时的 warning 提示，保存通过 `PATCH /ai/chat/preferences` 提交 `autoApproveDanger`；状态栏显示「免审批已开启 / 敏感操作需确认」（可点击打开偏好设置）；确认卡片与确认弹窗展示工具中文名、风险标签（只读查询 / 写操作 / 高危操作）以及免审批入口提示；偏好设置权限卡片新增「今日请求 N 次」与「今日成本 $x.xxxx」标签。`services/api.ts` 的 `ChatPreference`、`aiApi.preferences/updatePreferences` 增加 `autoApproveDanger`，`AiConfigView.agent` 移除该字段。
- **Web i18n**：中英同步删除 `ai.config.autoApprove / autoApproveHint / autoApproveWarning`，新增 `ai.config.autoApproveMoved`、`ai.chat.autoApprove*`（6 键）、`ai.agent.confirmRisk.*` 与 `confirmAutoApproveTip`、`ai.chat.permRequests / permCost`；中英各 4273 键一致、无重复、无缺失。
- **测试**：`apps/api/test/ai-config.test.ts` 移除 `updateAgent` 的 `autoApproveDanger` 参数，并新增断言：`view()` 不含该字段、`preferences/updatePreferences` 返回并持久化、`effective()` 取用户偏好、其他用户默认 false、`aiAgentConfigSchema` 拒绝该字段而 `aiUserPreferenceSchema` 接受；`apps/api/test/ai-unified-assistant.test.ts` 的无审核模式用例改为 `chat.updatePreferences(admin, { autoApproveDanger: true })`，并验证仅开启者自动执行、同租户未开启的 operator 仍挂起等待确认。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；免审批为用户本人偏好（`ai_user_preference` 以 tenantId+userId 唯一键隔离），不存在租户级统一开关；偏好接口仍要求登录会话与 `@RequirePermissions`（`ai:assistant:use`）；免审批仅跳过人工确认，工具权限、租户策略、租户 RLS 与审计日志在免审批时仍全量执行；未新增或放宽任何权限与暴露面。
- **验证**：`apps/api` 与 `apps/web` `tsc --noEmit` 通过；定向测试 `ai-config.test.ts`、`ai-unified-assistant.test.ts`、`ai-insights.test.ts`、`ai-rag-chat.test.ts` 共 4 文件 34 项通过（`--maxWorkers=1`）；全量 API 测试 `81 文件 435 项全部通过`（`--maxWorkers=1`，基线 81 文件 435 项）；i18n 中英各 4273 键无重复且键集一致，旧免审批键无残留。
- **未验证**：按当前阶段约定未执行构建与发布——未重新编译 `apps/api/node_modules/.nexus-dev-build`（含 `@nexus/shared` 已更新类型产物）、未重新生成 `openapi.json` 与 `apps/web/src/services/generated/*`、未对 `.data/pglite` 应用迁移 0070、未重启 3001（以上需获授权后执行：在 `apps/api` 目录 `npx tsc -p tsconfig.build.json --outDir node_modules/.nexus-dev-build`，运行 `node node_modules/.nexus-dev-build/openapi.js` 后在仓库根 `node scripts/sync-openapi.mjs`，停止旧 3001 进程后在 `apps/api` 目录后台启动 `node node_modules/.nexus-dev-build/main.js >> .data/api.out.log 2>> .data/api.err.log`，重启后需重新登录）；浏览器端交互（智能助手偏好设置开关免审批、状态栏状态切换、确认卡片风险标签与免审批提示、今日请求/成本标签、系统设置提示文案）未实测；真实上游模型未联调。

### AI Token 无效消耗优化与手动压缩入口（已完成）

- **背景**：智能助手/统一助手在长对话中会重复总结已压缩轮次、按模型最大上限生成输出、把完整工具结果反复送入上下文、失败后无条件重发已产生输出的请求，标题生成与工具描述也偏长。本轮针对这些无效消耗做后端与前端优化，并补齐手动压缩入口。
- **增量上下文压缩与用量记账**：`chat-memory.ts` 的 `compactTurns` 新增 `keepRecent` 参数（自动增量压缩传 0）、返回 `usage` 并收紧摘要输入（每条问题 400 / 回答 600 字符、总计 8000 字符），本地摘要保留已有摘要并限制 1200 字符；`chat.service.ts` 的 `ask` 仅对 `compactedCount` 之后的未压缩轮次构建上下文与触发压缩，压缩后 `compactedCount = 已压缩数 + 本轮新增`，不再重复累加或重复总结；自动压缩早期轮次少于 4 轮时改用本地摘要，避免为少量内容额外调用模型；压缩调用消耗通过 `recordTokenUsage` 记入对应模型/渠道维度；手动 `compactConversation` 同样增量压缩并记账；`truncateFrom` 在编辑/重发删除轮次后若剩余轮次少于摘要覆盖数则清空 `contextSummary` 与 `compactedCount`，避免摘要残留已删除对话。
- **输出与工具上下文收紧**：`outputLimits` 按回答风格设置上限（concise 1200 / standard 3000 / detailed 8000，且不超过渠道 `maxTokens`）；`generateTitleFor` 标题生成 `maxTokens` 64→48、问题 300 / 回答 400 字符；`asLangChainTools` 工具描述 1000→400 字符；`context-window.ts` 的 `compactMessages` 始终把单条 ToolMessage 截断至 2400 字符（保留 `tool_call_id` 与 `…[已截断]`），超预算时先把较早工具结果压到 900 字符、仍超则全部压到 300 字符，减少多轮工具调用上下文膨胀。
- **查询向量缓存与空响应重试记账**：`rag/service.ts` 为查询向量增加进程内短时缓存（key 含租户、指纹与问题，TTL 5 分钟、上限 200 条，仅缓存成功向量），相同问题重复检索不再重复调用远端 embedding；`react-runner.ts` 空响应重试时把第一次与重试的 token 用量累加，避免用量漏记。
- **前端避免重复消耗与手动压缩**：`AiCenter.tsx` 的 `runLifecycle` 在无法重连服务端 run 且模型已产生输出（回答/思考/工具调用/用量等）时不再自动重发 `streamAsk`，仅保留同一 run 的断线重连；ErrorCard 在已有部分输出时展示提示，设置项文案同步说明；工具栏新增「压缩上下文」按钮（`POST /ai/chat/conversations/:id/compact`），保留斜杠命令 `/compact` 并复用同一逻辑。
- **Web i18n**：中英同步新增 `ai.chat.errorPartialHint`、`ai.chat.compactButton`、`ai.chat.compactButtonTip`，更新 `ai.chat.retryCountHint`；中英各 4276 键一致、无重复、无缺失。
- **测试**：`apps/api/test/ai-rag-chat.test.ts` 新增 3 项：工具结果截断与超预算压缩、`compactTurns` 增量与 `usage` 返回（本机 mock 模型）、增量上下文压缩与编辑截断清空摘要，并验证输出风格 `max_tokens`（concise 1200 / detailed 8000）。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；压缩摘要与查询向量缓存均在服务端内存中按租户隔离（缓存 key 含 tenantId），不改变任何权限、RLS 与模型端点校验；压缩/标题/模型调用用量均按租户+用户记录用于配额与审计，未新增外部暴露面；缓存仅保存向量不保存密钥或原文，TTL 到期自动淘汰。
- **验证**：`apps/api`、`apps/web` `tsc --noEmit` 通过；定向测试 `ai-rag-chat.test.ts`（16 项）与 `ai-insights.test.ts`（9 项）通过；全量 API 测试 `81 文件 438 项全部通过`（`--maxWorkers=1`，基线 81 文件 435 项）；i18n 中英各 4276 键无重复且键集一致。
- **未验证**：按当前阶段约定未执行构建与发布——未重新编译 `apps/api/node_modules/.nexus-dev-build`、未重新生成 `openapi.json` 与 `apps/web/src/services/generated/*`（本轮未改接口契约）、未对 `.data/pglite` 应用迁移 0070、未重启 3001；浏览器端交互（压缩上下文按钮、部分输出错误提示、重试不自动重发）未实测；真实上游模型的压缩摘要与标题生成未联调（测试使用本机 mock 服务）；未做 Playwright 端到端验证；未验证生产部署。

### AI 助手设置界面全面完善（迁移 0071，已完成）

- **背景**：系统设置 → AI 助手界面中，工具策略、护栏与配额、用量统计、反馈管理、提示词库、使用审计与模型渠道列表存在筛选、批量、导出、默认偏好与行内操作等缺口。本轮按「后端接口 → 前端交互 → 契约/测试/文案」补齐。
- **数据结构与迁移 0071**：`ai_agent_config` 新增 `default_rag_mode varchar(16) default 'auto'`、`default_output_style varchar(24) default 'concise'`、`default_streaming boolean default true`、`default_max_retries integer default 2`，对应 `0071_ai_agent_defaults.sql` 与 `_journal.json` idx 71；Drizzle `aiAgentConfig` 同步。新增 `@nexus/shared` schema：`aiToolPolicyBatchSchema`、`aiToolPolicyResetSchema`、`aiPromptLibraryImportSchema`（strict 校验，批量 1–200 工具、导入 1–100 条）。
- **后端接口与业务行为**：
  - 租户默认对话偏好：`AiConfigService.view().agent` 返回四项默认值，`updateAgent()` 支持持久化；`RagChatService` 新增 `userChatDefaults()`，合并租户默认与个人 `ai_user_preference`；`preferences()`、`updatePreferences()`（部分更新保留未提供的默认值）、`createConversation()`、`compare()`、`ensureConversation()` 均按「个人偏好 > 租户默认 > 内置默认」生效。
  - 工具策略批量与重置：`PATCH /ai/config/policies/batch`（去重后逐条 upsert，沿用现有值/默认 true/false）与 `POST /ai/config/policies/reset`（按 toolNames 或全部删除策略行回退默认），均写审计 `section: policy-batch / policy-reset`。
  - 用量按用户筛选：`GET /ai/usage?days=&userId=` 仅 `ai:config:manage` 且合法 UUID 时按用户过滤 `ai_usage_daily` 与 `ai_model_usage_daily`，返回 `filterUserId` 与周期内有用量用户 `users` 列表；普通用户忽略筛选参数且始终仅看本人。
  - 反馈检索与处理人：`GET /ai/feedback` 支持 `keyword`（转义 `%_` 后 ilike 匹配 question/answer/comment，count 查询同步 join `ai_query_log`）并返回 `handledByName`。
  - 提示词库批量导入：`POST /ai/prompts/library/import` 按标题去重跳过重复项，返回 `imported/skipped/items` 并写 `ai.promptLibrary.import` 审计。
- **前端设置页**：`AiTab.tsx` 工具策略新增关键字/来源/风险/状态筛选、统计标签、行选择批量启停/需确认/重置、全部重置与行级重置；Agent 卡片新增默认对话偏好表单与「恢复默认配置」；提示词模板新增「恢复全部默认」。新建 `exportUtils.ts`（BOM + CSV 引号转义、JSON 导出、日期戳）；`AiUsagePanel.tsx` 新增用户筛选、关键字搜索、CSV 导出与「调整配额」跳转；`AiFeedbackPanel.tsx` 新增关键词搜索、详情弹窗（完整问答/评价/原因/处理人/时间/备注）、CSV 导出与处理人显示；`AiLibraryPanel.tsx` 新增行内启用 Switch、复制、JSON 导入/导出（1 MB/100 条上限、按标题去重提示）与汇总统计；`AiAuditPanel.tsx` 新增关键词搜索、失败状态筛选与三张表各自 CSV 导出；`AiModelsPanel.tsx` 新增渠道搜索/状态筛选与行内启用 Switch。
- **Web i18n 与契约**：`apps/web/src/i18n/messages.ts` 中英同步新增全部新键并修正过期 `ai.config.tabAgentHint`；`openapi-contracts.ts` 登记批量/重置策略、提示词库导入路由及 `usage.filterUserId / users`、`feedback.handledByName`、query 参数 `userId / keyword`。
- **安全决策**：本系统为后台/内部系统，不做 SEO，整站 noindex；新增/变更端点均要求登录会话 + `@RequirePermissions`（`ai:config:manage` / `ai:assistant:use`）+ 租户 RLS 与 strict zod 校验；用量按用户筛选仅管理员可用且校验 UUID，普通用户传入他人 `userId` 被忽略；批量策略与导入均受权限、租户隔离与审计约束；CSV 导出使用 BOM 与单元格转义防公式/分隔符破坏，JSON 导入限制文件大小与条数；密钥始终加密落库、不回显。
- **验证**：`packages/shared`、`apps/api`、`apps/web` 类型检查通过；定向测试 `ai-config.test.ts`、`ai-rag-chat.test.ts`、`ai-insights.test.ts` 共 3 文件 36 项通过（新增默认偏好、批量/重置策略、按用户筛选用量、反馈关键词/处理人、提示词库导入去重用例）；Web i18n 中英各 4357 键无重复、键集一致、设置页 `t('...')` 字面键全部可解析；全量 API 测试 `81 文件 442 项全部通过`（`--maxWorkers=1`，基线 81 文件 438 项）。
- **重启与迁移修复**：用户反馈用量统计 `Cannot read properties of undefined (reading 'level')`、反馈管理与使用审计 `Cannot GET`；核查确认 3001 端口仍运行 12/27 23:54 的旧编译产物（缺 `ai-insights.controller.js` 与新版 `config.service.js`），且本地 PGlite 数据库仅应用至 idx 69（编译产物 `db/migrate.js` 的 `../../migrations` 解析到 `apps/api/node_modules/migrations`，未应用 0070/0071）。已重新编译 `apps/api/node_modules/.nexus-dev-build`、重新生成 `openapi.json` 与 `apps/web/src/services/generated/*`（394 paths）、用正确目录 `apps/api/migrations` 对 `.data/pglite` 应用全部迁移（72 条记录）、重启 3001 并清理临时探针数据；`AiUsagePanel.tsx` 增加 `quota` 空值兜底。管理员登录态实测 `/ai/usage`（含 `quota.level: ok`）、`/ai/feedback`、`/ai/audit`、`/ai/config`、`/ai/prompts/library`、`PATCH /ai/config/policies/batch`、`POST /ai/config/policies/reset`、`POST /ai/prompts/library/import` 均返回 2xx。
- **未验证**：未验证生产部署；浏览器端交互（筛选/批量/导出/导入/行内开关/详情弹窗）需用户在 5173 刷新并重新登录后确认（API 内存会话随 3001 重启失效）；真实上游模型未联调；未做 Playwright 端到端验证。

### 智能助手入口精简与按用户侧边栏配置（迁移 0072，已完成）

- **智能助手界面**：删除顶部工具栏与空态引导中的「知识库工作台」按钮及过期文案；免审批开关移至聊天输入框上方工具栏，仅在此处切换并同步个人偏好 `ai_user_preference.auto_approve_danger`，移除偏好弹窗与状态栏的重复入口，避免重复设置。
- **数据结构与迁移 0072**：新增 `user_nav_config(tenant_id, user_id, entries jsonb, updated_by, created_at, updated_at)`，主键 `(tenant_id, user_id)`，启用 RLS（`tenant_id = current_setting('app.tenant_id', true)`），对应 `0072_user_nav_config.sql` 与 `_journal.json` idx 72；`entries = null` 表示按权限默认显示，`entries = string[]` 表示管理员定制的允许入口集合。
- **共享入口目录**：`@nexus/shared` 新增 `nav.ts`，集中定义 `NAV_GROUPS / NAV_SUBMENUS / NAV_ENTRIES`、每个入口的权限需求、`SETTINGS_PERMISSIONS`，以及 `effectiveNavEntries(permissions, navEntries)`（用户定制与权限取交集，不可越权授权）；`sessionUserSchema` 增加 `navEntries`，新增 strict `userNavUpdateSchema`。
- **后端接口**：`GET /identity/nav/options` 返回可配置入口目录与权限需求；`GET/PATCH /identity/users/:id/nav` 读写指定用户导航配置，`PATCH { entries: null | string[] }` 支持恢复默认，拒绝未知入口键（400）并写审计 `identity.user.nav.update`；均要求 `identity:user:manage` 与租户隔离。`resolvePermissions()` 与 `SessionGuard`/`AuthService.login()` 实时读取该表并将权限交集后的 `navEntries` 注入会话，`/auth/me` 与 `/auth/switch-legal-entity` 同步返回。
- **前端与知识库管理员化**：`AppShell.buildMenuItems()` 改由共享目录生成侧边栏，先按用户权限过滤、再与 `navEntries` 取交集；子菜单与命令面板随可见叶子自动收敛，顶栏 AI 快捷入口同步遵循 `/ai` 可见性。`/knowledge` 在目录、页面 `KnowledgeWorkspace` 与 `App.tsx` 路由守卫中统一收紧为 `ai:config:manage`（管理员显示）。新增设置页「侧边栏入口」：选择用户、按权限默认/自定义切换、分组勾选、全选/清空/恢复默认，禁用无权限入口并提示原因，保存后刷新会话缓存。
- **契约与 i18n**：`openapi-contracts.ts` 登记三条新路由与 `userNavOut`；重新生成 `openapi.json`（396 paths）与 `apps/web/src/services/generated/api-paths.ts`；中英同步新增 `settings.tab.nav / settings.desc.nav / nav.config.*`，修正 `ai.chat.welcomeKbEmpty` 与免审批提示文案，删除失效键。
- **安全决策**：后台/内部系统，不做 SEO，整站 noindex；侧边栏配置端点要求 `identity:user:manage`，strict zod 校验、RLS 租户隔离、目标用户租户成员校验与审计留痕；导航入口仅控制显示，不替代服务端权限，`effectiveNavEntries` 与后端 `@RequirePermissions` 双重保证无法借配置越权；知识库工作台仅管理员可见且后端写操作仍要求 `ai:config:manage`。
- **验证**：`packages/shared`、`apps/api`、`apps/web` 类型检查通过；`settings.test.ts` 新增按用户配置侧边栏入口用例（权限交集、会话实时生效、租户隔离、未知入口 400、恢复默认、审计），7 项通过；全量 API 测试 `81 文件 443 项全部通过`（`--maxWorkers=1`，基线 81 文件 442 项）；Web i18n 中英各 4370 键无重复、键集一致；`openapi.json` 396 paths 与 `apps/web/src/services/generated/api-paths.ts` 同步；本地 PGlite `.data/pglite` 已应用 0072（73 条迁移记录），已重编译 `.nexus-dev-build` 并重启 3001，管理员登录态实测 `/auth/me`、`/identity/nav/options`、`/identity/users/:id/nav`（写入/非法入口 400/恢复默认）、`/ai/usage`、`/ai/feedback`、`/ai/audit`、`/ai/config` 均正常。
- **未验证**：浏览器端实际交互（入口开关、设置页配置、知识库管理员门槛）需刷新 5173 并重新登录后确认（API 内存会话随 3001 重启失效）；真实上游模型未联调；未做 Playwright 端到端验证；未验证生产部署。

### 角色优先侧边栏与角色权限显示强化（迁移 0073，已完成）

- **角色优先导航优先级**：`resolvePermissions()` 现按「用户单独覆盖 `user_nav_config` > 角色定制 `role_nav_config`（多角色取并集）> 权限默认 `defaultAllowedNavEntries`」解析 `navEntries`，最终一律与实时权限取交集 `effectiveNavEntries()`，任何定制都无法授予未授权入口。新增 `0073_role_nav_config.sql` 与 `_journal.json` idx 73，表启用 RLS（`tenant_id = current_setting('app.tenant_id', true)`），`role_id` 外键级联删除。
- **角色侧边栏接口**：`GET/PATCH /identity/roles/:id/nav` 与 `POST /identity/roles/:id/nav/reset` 要求 `identity:role:manage`；`GET` 返回 `roleCode / entries / allowedByPermissions / effective`，`PATCH` 接受 strict `roleNavUpdateSchema`，拒绝 ADMIN 角色裁剪（400 `err.nav.adminRoleLocked`）与未知入口键（400），写审计 `identity.role.nav.update` / `identity.role.nav.reset`。用户侧新增 `POST /identity/users/:id/nav/reset` 回到角色配置；`PATCH /identity/users/:id/nav` 不再接受 `null`，恢复默认统一走 reset 端点。
- **设置页双模式**：`NavEntriesPanel.tsx` 改为「角色 / 用户」作用域切换，默认角色优先；角色模式配置角色入口，用户模式对个别用户单独覆盖，均显示「权限允许 / 生效入口 / 默认」标签，禁用越权入口并提示无权限，保存/重置后刷新 `['me']` 会话缓存。
- **角色权限显示与防越权**：`App.tsx` 的 `ROUTE_PERMISSIONS` 与 `RequireNavEntry` 覆盖 46 条主要与扩展路由，同时校验权限与 `effectiveNavEntries`；`AppShell` 将 `visiblePaths` 同步给顶栏 AI 快捷入口与 `MobileTabBar`，`canKnowledge` 改为 `ai:config:manage`；删除 `AiCenter.tsx` 403 页可能引导普通用户进入管理员知识库的按钮；`SettingsPage.tsx` 全部设置子页按权限动态构造；`SubscriptionCard.tsx` 的新建/启停/立即推送/删除仅在 `system:job:manage` 下显示，后端 `SubscriptionController` 写操作同步要求 `report:dashboard:view` + `system:job:manage`，避免普通报表查看用户操作管理员级调度。
- **契约与 i18n**：`openapi-contracts.ts` 登记角色导航 3 条路由与用户 nav reset，重新生成 `openapi.json`（399 paths）与 `apps/web/src/services/generated/api-paths.ts`；中英同步新增 `nav.config.target / role / user / selectRole / roleHint / userHint` 与 `err.nav.adminRoleLocked`，中英各 4375 键无重复、键集一致。
- **安全决策**：后台/内部系统，不做 SEO，整站 noindex；导航配置端点要求 `identity:user:manage` 或 `identity:role:manage`，strict zod 校验、RLS 租户隔离、目标租户成员/角色校验与审计留痕；ADMIN 角色不可裁剪；前端隐藏仅作体验，服务端 `@RequirePermissions`、内联权限检查与权限交集共同兜底。
- **验证**：`apps/api`、`apps/web` 类型检查通过；`settings.test.ts` 新增「角色侧边栏优先、用户覆盖、管理员角色不可裁剪、租户隔离、审计」用例（8 项通过）；全量 API 测试 `81 文件 444 项全部通过`（`--maxWorkers=1`，基线 81 文件 443 项）；本地 PGlite `.data/pglite` 已应用 0073（74 条迁移记录）；重编译 `.nexus-dev-build` 并重启 3001（PID 36448），health 200、未登录 `/auth/me` 401；`openapi.json` 含角色导航路由与 `inheritedFromRoles`，无旧白名单残留。
- **未验证**：浏览器端实际交互（角色/用户侧边栏配置、普通用户隐藏管理员功能）需刷新 5173 并重新登录后确认（API 内存会话随 3001 重启失效）；真实上游模型未联调；未做 Playwright 端到端验证；未验证生产部署。

### 智能助手界面舒展、消息定位与自动压缩/快捷命令（已完成）

- **布局舒展**：`nx-ai-shell` 侧栏加宽至 296px、取消 1460px 内容宽度限制、高度改为 `calc(100vh - 152px)` 使聊天区与输入栏更贴合视口；会话列表新增模型/检索模式摘要、自动压缩标记与时间分行，去掉悬停才显的操作栏挤压，单条会话展示信息明显增多；消息区最大宽度放宽至 980px 并增加右侧定位轨留白。
- **消息定位（参考本地 agent 框架 `MessageNav`）**：聊天区右侧新增竖向刻度导航，按轮次展示当前位置高亮、悬停预览问题文本、点击平滑跳转并短暂高亮目标轮次；长会话自动压缩刻度间距；配套「回到底部 / 回到顶部」悬浮按钮。定位轨在移动端隐藏。
- **上下文自动压缩**：删除顶栏「压缩上下文」按钮与手动提示；后端 `ChatService.ask()` 本已按 `COMPACT_THRESHOLD=0.75` 或 40 条消息自动触发压缩并保留最近 8 轮，`history()` 现返回每轮 `compacted` 标记，前端以分割线与会话「已自动压缩」标签明确展示；`/compact` 保留为手动立即压缩一次的命令，文案标注「通常自动执行」。
- **Agent 常用斜杠命令**：15 个命令（`/compact /clear /export /new /context /help /top /bottom /find /retry /model /mode /tools /usage /title`），输入 `/` 弹出过滤列表，`/help` 展示全量说明弹窗，`/find` 可带关键词在当前会话提问与回答中检索并定位首个匹配，`/mode` 轮换检索模式，`/retry` 重试最后一轮；所有命令均受现有权限与服务端会话隔离约束。
- **契约与 i18n**：`openapi-contracts.ts` 的 `chatTurn` 增加 `compacted` 可选字段，重新生成 `openapi.json`（399 paths）与 `apps/web/src/services/generated/api-paths.ts`；中英同步新增命令、消息定位与压缩标记词条，各 4395 键无重复、键集一致。
- **安全决策**：后台/内部系统，不做 SEO，整站 noindex；`history()` 仍按 `(tenantId, userId)` 严格隔离，`compacted` 仅作展示标记；斜杠命令仅在前端触发既有受权接口（自动标题、重试、检索模式切换等），未新增绕过 `@RequirePermissions` 的路径；查找与定位仅操作当前会话已加载数据，不向服务端暴露额外查询。
- **验证**：`apps/api`、`apps/web` 类型检查通过；`ai-rag-chat.test.ts` 新增 `compacted` 标记断言，17 项通过；重新编译 `.nexus-dev-build` 并重启 3001（PID 41204，health 200、未登录 `/auth/me` 401），5173 正常；Playwright 实测登录、进入 `/ai`、打开历史会话、`/` 命令浮层、`/help` 弹窗、消息定位刻度悬停预览与点击跳转（scrollTop 1258 → 0，出现「回到底部」按钮），无控制台错误。
- **未验证**：真实上游模型长会话自动压缩触发（依赖实际 token 阈值与模型返回）；移动端浏览器实机布局；生产部署；未做全量 Playwright 端到端。

### 智能助手紧凑布局二次收紧（已完成）

- **贴边全高布局**：`.nx-content:has(.nx-ai-shell)` 取消上下左右内边距与 1460px 宽度限制，`.nx-ai-shell` 高度改为 `100%`（扣除顶栏 56px 后占满视口），侧栏与主区改为无外边距的紧凑分栏（258px + 主区），不再出现上下留白与双层圆角边框。
- **非消息区域压高**：顶栏由 89px 降至 49px（副标题隐藏、按钮高 26px/字号 12px）；输入区由 167px 降至 121px（工具栏按钮 24px、输入框 42px、状态栏单行 25px/10.5px）；侧栏头部压缩新建/搜索/归档控件并缩短会话时间格式，消息可视区由 310px 提升到 494px（+59%）。
- **文字与组件缩小**：会话标题 12.5px、摘要/时间 11/10.5px 单行显示；消息气泡 12.5px/行高 1.55、头像 26px、元信息与操作按钮 22px；工具/导出/分享等顶栏按钮统一 26px/12px。消息定位与回到底部/顶部按钮位置随输入区高度同步上移。
- **验证**：`apps/web` 类型检查通过；Playwright 在 1280×720 下实测 `/ai` 历史会话，测得 `.nx-ai-messages` 510 → 599（494px 高），顶栏 49px、输入区 121px，消息定位轨/命令/会话操作均正常，无控制台错误。
- **未验证**：移动端实机布局与生产部署未额外验证。
