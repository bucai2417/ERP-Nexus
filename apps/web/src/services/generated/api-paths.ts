// 自动生成：scripts/sync-openapi.mjs ← openapi.json（请勿手改）
export const API_PATHS = {
  "/api/v1/audit/events": [
    "GET"
  ],
  "/api/v1/audit/changes": [
    "GET"
  ],
  "/api/v1/notifications": [
    "GET"
  ],
  "/api/v1/notifications/unread-count": [
    "GET"
  ],
  "/api/v1/notifications/read-all": [
    "POST"
  ],
  "/api/v1/notifications/{id}/read": [
    "POST"
  ],
  "/api/v1/notifications/channel": [
    "GET",
    "PUT"
  ],
  "/api/v1/notifications/channel/test": [
    "POST"
  ],
  "/api/v1/platform/outbox/subscriptions": [
    "GET",
    "POST"
  ],
  "/api/v1/platform/outbox/subscriptions/{id}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/platform/outbox/deliveries": [
    "GET"
  ],
  "/api/v1/platform/outbox/deliveries/{id}/replay": [
    "POST"
  ],
  "/api/v1/system/ops/overview": [
    "GET"
  ],
  "/api/v1/system/ops/logs": [
    "GET"
  ],
  "/api/v1/system/ops/calls": [
    "GET"
  ],
  "/api/v1/system/ops/anomalies": [
    "GET"
  ],
  "/api/v1/system/ops/traces/{requestId}": [
    "GET"
  ],
  "/api/v1/system/ops/scan": [
    "POST"
  ],
  "/api/v1/system/ops/anomalies/{id}/ack": [
    "POST"
  ],
  "/api/v1/system/admin-tokens/list": [
    "GET"
  ],
  "/api/v1/system/admin-tokens/{id}/usage": [
    "GET"
  ],
  "/api/v1/system/admin-tokens/revoke-stale": [
    "POST"
  ],
  "/api/v1/system/admin-tokens/{id}/revoke": [
    "POST"
  ],
  "/api/v1/system/database/status": [
    "GET"
  ],
  "/api/v1/system/database/diagnostics": [
    "GET"
  ],
  "/api/v1/system/database/sizes": [
    "GET"
  ],
  "/api/v1/system/database/capacity-policy": [
    "GET",
    "PUT"
  ],
  "/api/v1/system/database/test": [
    "POST"
  ],
  "/api/v1/system/database/apply": [
    "POST"
  ],
  "/api/v1/system/database/backup": [
    "POST"
  ],
  "/api/v1/backup/list": [
    "GET"
  ],
  "/api/v1/backup/policy": [
    "GET",
    "POST"
  ],
  "/api/v1/backup/import": [
    "POST"
  ],
  "/api/v1/backup/create": [
    "POST"
  ],
  "/api/v1/backup/{id}/download": [
    "GET"
  ],
  "/api/v1/backup/{id}/restore": [
    "POST"
  ],
  "/api/v1/backup/{id}": [
    "DELETE"
  ],
  "/api/v1/health": [
    "GET"
  ],
  "/api/v1/system/metrics": [
    "GET"
  ],
  "/api/v1/auth/demo-hint": [
    "GET"
  ],
  "/api/v1/auth/login": [
    "POST"
  ],
  "/api/v1/auth/logout": [
    "POST"
  ],
  "/api/v1/auth/me": [
    "GET"
  ],
  "/api/v1/auth/me/notify-email": [
    "GET",
    "PUT"
  ],
  "/api/v1/auth/switch-legal-entity": [
    "POST"
  ],
  "/api/v1/auth/change-password": [
    "POST"
  ],
  "/api/v1/auth/mfa/status": [
    "GET"
  ],
  "/api/v1/auth/mfa/setup": [
    "POST"
  ],
  "/api/v1/auth/mfa/enable": [
    "POST"
  ],
  "/api/v1/auth/mfa/disable": [
    "POST"
  ],
  "/api/v1/identity/users": [
    "GET",
    "POST"
  ],
  "/api/v1/identity/users/{id}": [
    "PATCH"
  ],
  "/api/v1/identity/users/{id}/reset-password": [
    "POST"
  ],
  "/api/v1/identity/nav/options": [
    "GET"
  ],
  "/api/v1/identity/users/{id}/nav": [
    "GET",
    "PATCH"
  ],
  "/api/v1/identity/users/{id}/nav/reset": [
    "POST"
  ],
  "/api/v1/identity/roles/{id}/nav": [
    "GET",
    "PATCH"
  ],
  "/api/v1/identity/roles/{id}/nav/reset": [
    "POST"
  ],
  "/api/v1/identity/roles": [
    "GET",
    "POST"
  ],
  "/api/v1/identity/permissions": [
    "GET"
  ],
  "/api/v1/identity/roles/{id}/permissions": [
    "GET",
    "PATCH"
  ],
  "/api/v1/identity/roles/{id}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/auth/sso/providers": [
    "GET"
  ],
  "/api/v1/auth/sso/configs": [
    "GET"
  ],
  "/api/v1/auth/sso/configs/{id}/secret": [
    "POST"
  ],
  "/api/v1/auth/sso/start": [
    "GET"
  ],
  "/api/v1/auth/sso/callback": [
    "GET"
  ],
  "/api/v1/auth/sso/saml/acs": [
    "POST"
  ],
  "/api/v1/org/legal-entities": [
    "GET",
    "POST"
  ],
  "/api/v1/org/accessible-legal-entities": [
    "GET"
  ],
  "/api/v1/org/legal-entities/{id}": [
    "PATCH"
  ],
  "/api/v1/org/units": [
    "GET",
    "POST"
  ],
  "/api/v1/org/units/{id}": [
    "PATCH"
  ],
  "/api/v1/workflow/summary": [
    "GET"
  ],
  "/api/v1/workflow/definitions": [
    "GET",
    "POST"
  ],
  "/api/v1/workflow/definitions/{id}": [
    "GET",
    "PATCH"
  ],
  "/api/v1/workflow/definitions/{id}/publish": [
    "POST"
  ],
  "/api/v1/workflow/instances/my": [
    "GET"
  ],
  "/api/v1/workflow/instances": [
    "GET",
    "POST"
  ],
  "/api/v1/workflow/instances/{id}": [
    "GET"
  ],
  "/api/v1/workflow/instances/{id}/withdraw": [
    "POST"
  ],
  "/api/v1/workflow/tasks/my": [
    "GET"
  ],
  "/api/v1/workflow/tasks/batch-approve": [
    "POST"
  ],
  "/api/v1/workflow/tasks/{id}/approve": [
    "POST"
  ],
  "/api/v1/workflow/tasks/{id}/reject": [
    "POST"
  ],
  "/api/v1/workflow/delegations": [
    "GET",
    "POST"
  ],
  "/api/v1/workflow/delegations/{id}/revoke": [
    "POST"
  ],
  "/api/v1/workflow/escalations/run": [
    "POST"
  ],
  "/api/v1/masterdata/customers": [
    "GET",
    "POST"
  ],
  "/api/v1/masterdata/customers/{id}": [
    "PATCH"
  ],
  "/api/v1/masterdata/suppliers": [
    "GET",
    "POST"
  ],
  "/api/v1/masterdata/suppliers/{id}": [
    "PATCH"
  ],
  "/api/v1/masterdata/materials": [
    "GET",
    "POST"
  ],
  "/api/v1/masterdata/materials/{id}": [
    "PATCH"
  ],
  "/api/v1/masterdata/import/{kind}": [
    "POST"
  ],
  "/api/v1/sales/orders": [
    "GET",
    "POST"
  ],
  "/api/v1/sales/orders/{id}": [
    "GET",
    "PATCH"
  ],
  "/api/v1/sales/orders/batch-action": [
    "POST"
  ],
  "/api/v1/sales/orders/{id}/submit": [
    "POST"
  ],
  "/api/v1/sales/orders/{id}/cancel": [
    "POST"
  ],
  "/api/v1/sales/orders/{id}/complete": [
    "POST"
  ],
  "/api/v1/sales/quotations": [
    "GET",
    "POST"
  ],
  "/api/v1/sales/quotations/{id}": [
    "GET",
    "PATCH"
  ],
  "/api/v1/sales/quotations/{id}/send": [
    "POST"
  ],
  "/api/v1/sales/quotations/{id}/accept": [
    "POST"
  ],
  "/api/v1/sales/quotations/{id}/cancel": [
    "POST"
  ],
  "/api/v1/purchase/orders": [
    "GET",
    "POST"
  ],
  "/api/v1/purchase/orders/{id}": [
    "GET",
    "PATCH"
  ],
  "/api/v1/purchase/orders/batch-action": [
    "POST"
  ],
  "/api/v1/purchase/orders/{id}/submit": [
    "POST"
  ],
  "/api/v1/purchase/orders/{id}/cancel": [
    "POST"
  ],
  "/api/v1/purchase/requisitions": [
    "GET",
    "POST"
  ],
  "/api/v1/purchase/requisitions/{id}": [
    "GET",
    "PATCH"
  ],
  "/api/v1/purchase/requisitions/{id}/submit": [
    "POST"
  ],
  "/api/v1/purchase/requisitions/{id}/approve": [
    "POST"
  ],
  "/api/v1/purchase/requisitions/{id}/reject": [
    "POST"
  ],
  "/api/v1/purchase/requisitions/{id}/cancel": [
    "POST"
  ],
  "/api/v1/purchase/requisitions/{id}/convert": [
    "POST"
  ],
  "/api/v1/inventory/summary": [
    "GET"
  ],
  "/api/v1/inventory/warehouses": [
    "GET",
    "POST"
  ],
  "/api/v1/inventory/balances": [
    "GET"
  ],
  "/api/v1/inventory/transactions": [
    "GET"
  ],
  "/api/v1/inventory/batches": [
    "GET"
  ],
  "/api/v1/inventory/valuation": [
    "GET"
  ],
  "/api/v1/inventory/trace": [
    "GET"
  ],
  "/api/v1/inventory/opening": [
    "POST"
  ],
  "/api/v1/inventory/movements": [
    "POST"
  ],
  "/api/v1/inventory/transfers": [
    "POST"
  ],
  "/api/v1/inventory/counts": [
    "GET",
    "POST"
  ],
  "/api/v1/inventory/counts/{id}": [
    "GET"
  ],
  "/api/v1/inventory/counts/{id}/approve": [
    "POST"
  ],
  "/api/v1/inventory/counts/{id}/reject": [
    "POST"
  ],
  "/api/v1/ai/capabilities": [
    "GET"
  ],
  "/api/v1/ai/conversations": [
    "GET"
  ],
  "/api/v1/ai/conversations/{id}": [
    "GET",
    "PATCH"
  ],
  "/api/v1/ai/conversations/{id}/delete": [
    "POST"
  ],
  "/api/v1/ai/runs/{runId}/events": [
    "GET"
  ],
  "/api/v1/ai/tools": [
    "GET"
  ],
  "/api/v1/ai/questions": [
    "POST"
  ],
  "/api/v1/ai/stream": [
    "POST"
  ],
  "/api/v1/ai/runs/{runId}/resume": [
    "POST"
  ],
  "/api/v1/ai/proposals/{id}/confirm": [
    "POST"
  ],
  "/api/v1/ai/proposals/{id}/cancel": [
    "POST"
  ],
  "/api/v1/ai/config": [
    "GET"
  ],
  "/api/v1/ai/config/provider": [
    "PATCH"
  ],
  "/api/v1/ai/config/agent": [
    "PATCH"
  ],
  "/api/v1/ai/config/policies": [
    "PATCH"
  ],
  "/api/v1/ai/config/policies/batch": [
    "PATCH"
  ],
  "/api/v1/ai/config/policies/reset": [
    "POST"
  ],
  "/api/v1/ai/config/prompts": [
    "PATCH"
  ],
  "/api/v1/ai/config/test": [
    "POST"
  ],
  "/api/v1/ai/preferences": [
    "GET",
    "PATCH"
  ],
  "/api/v1/ai/usage": [
    "GET"
  ],
  "/api/v1/ai/knowledge": [
    "GET",
    "POST"
  ],
  "/api/v1/ai/knowledge/{id}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/ai/knowledge/search": [
    "GET"
  ],
  "/api/v1/reports/orders": [
    "GET"
  ],
  "/api/v1/reports/three-way-match": [
    "GET"
  ],
  "/api/v1/reports/tax": [
    "GET"
  ],
  "/api/v1/ai/rag/spaces": [
    "GET",
    "POST"
  ],
  "/api/v1/ai/rag/spaces/{id}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/ai/rag/spaces/{id}/reindex": [
    "POST"
  ],
  "/api/v1/ai/rag/documents": [
    "GET",
    "POST"
  ],
  "/api/v1/ai/rag/documents/{id}": [
    "GET",
    "PATCH",
    "DELETE"
  ],
  "/api/v1/ai/rag/documents/upload": [
    "POST"
  ],
  "/api/v1/ai/rag/documents/url": [
    "POST"
  ],
  "/api/v1/ai/rag/documents/import": [
    "POST"
  ],
  "/api/v1/ai/rag/documents/batch": [
    "POST"
  ],
  "/api/v1/ai/rag/documents/{id}/reindex": [
    "POST"
  ],
  "/api/v1/ai/rag/documents/{id}/sync": [
    "POST"
  ],
  "/api/v1/ai/rag/documents/{id}/file": [
    "GET",
    "POST"
  ],
  "/api/v1/ai/rag/documents/{id}/versions": [
    "GET"
  ],
  "/api/v1/ai/rag/documents/{id}/versions/{version}": [
    "GET"
  ],
  "/api/v1/ai/rag/documents/{id}/versions/{version}/restore": [
    "POST"
  ],
  "/api/v1/ai/rag/search": [
    "POST"
  ],
  "/api/v1/ai/rag/evaluate": [
    "POST"
  ],
  "/api/v1/ai/rag/sync-log": [
    "GET"
  ],
  "/api/v1/ai/embeddings": [
    "GET",
    "POST"
  ],
  "/api/v1/ai/embeddings/{id}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/ai/embeddings/{id}/test": [
    "POST"
  ],
  "/api/v1/ai/embeddings/local/models": [
    "GET"
  ],
  "/api/v1/ai/embeddings/local/models/download": [
    "POST"
  ],
  "/api/v1/ai/chat/preferences": [
    "GET",
    "PATCH"
  ],
  "/api/v1/ai/chat/conversations": [
    "GET",
    "POST"
  ],
  "/api/v1/ai/chat/conversations/{id}": [
    "GET",
    "PATCH"
  ],
  "/api/v1/ai/chat/conversations/{id}/delete": [
    "POST"
  ],
  "/api/v1/ai/chat/conversations/{id}/clear": [
    "POST"
  ],
  "/api/v1/ai/chat/conversations/{id}/compact": [
    "POST"
  ],
  "/api/v1/ai/chat/conversations/{id}/export": [
    "GET"
  ],
  "/api/v1/ai/chat/conversations/{id}/auto-title": [
    "POST"
  ],
  "/api/v1/ai/chat/compare": [
    "POST"
  ],
  "/api/v1/ai/chat/ask": [
    "POST"
  ],
  "/api/v1/ai/chat/stream": [
    "POST"
  ],
  "/api/v1/ai/chat/runs/active": [
    "GET"
  ],
  "/api/v1/ai/chat/runs/{runId}/stream": [
    "GET"
  ],
  "/api/v1/ai/chat/runs/{runId}/stop": [
    "POST"
  ],
  "/api/v1/ai/chat/runs/{runId}/events": [
    "GET"
  ],
  "/api/v1/ai/chat/runs/{runId}/resume": [
    "POST"
  ],
  "/api/v1/ai/chat/attachments": [
    "POST"
  ],
  "/api/v1/ai/chat/attachments/{id}/content": [
    "GET"
  ],
  "/api/v1/ai/chat/attachments/{id}": [
    "DELETE"
  ],
  "/api/v1/ai/models": [
    "GET",
    "POST"
  ],
  "/api/v1/ai/models/manage": [
    "GET"
  ],
  "/api/v1/ai/models/{id}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/ai/models/{id}/test": [
    "POST"
  ],
  "/api/v1/ai/models/{id}/discover": [
    "POST"
  ],
  "/api/v1/ai/models/{id}/models": [
    "POST"
  ],
  "/api/v1/ai/models/{id}/models/{modelRowId}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/ai/rag/connectors": [
    "GET",
    "POST"
  ],
  "/api/v1/ai/rag/connectors/{id}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/ai/rag/connectors/{id}/test": [
    "POST"
  ],
  "/api/v1/ai/rag/connectors/{id}/sync": [
    "POST"
  ],
  "/api/v1/ai/rag/connectors/{id}/discover": [
    "POST"
  ],
  "/api/v1/ai/chat/turns/{id}/feedback": [
    "POST"
  ],
  "/api/v1/ai/feedback": [
    "GET"
  ],
  "/api/v1/ai/feedback/{id}": [
    "PATCH"
  ],
  "/api/v1/ai/prompts/library": [
    "GET",
    "POST"
  ],
  "/api/v1/ai/prompts/library/import": [
    "POST"
  ],
  "/api/v1/ai/prompts/library/{id}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/ai/prompts/library/{id}/use": [
    "POST"
  ],
  "/api/v1/ai/chat/conversations/{id}/share": [
    "POST"
  ],
  "/api/v1/ai/chat/conversations/{id}/shares": [
    "GET"
  ],
  "/api/v1/ai/chat/shares/{id}": [
    "DELETE"
  ],
  "/api/v1/ai/chat/shares/{token}": [
    "GET"
  ],
  "/api/v1/ai/audit": [
    "GET"
  ],
  "/api/v1/ai/scheduled-tasks/templates": [
    "GET"
  ],
  "/api/v1/ai/scheduled-tasks/templates/apply": [
    "POST"
  ],
  "/api/v1/ai/scheduled-tasks/batch": [
    "POST"
  ],
  "/api/v1/ai/scheduled-tasks/command": [
    "POST"
  ],
  "/api/v1/ai/scheduled-tasks/todos": [
    "POST"
  ],
  "/api/v1/ai/scheduled-tasks/schedule/preview": [
    "GET"
  ],
  "/api/v1/ai/scheduled-tasks": [
    "GET",
    "POST"
  ],
  "/api/v1/ai/scheduled-tasks/from-chat": [
    "POST"
  ],
  "/api/v1/ai/scheduled-tasks/{id}": [
    "GET",
    "PATCH",
    "DELETE"
  ],
  "/api/v1/ai/scheduled-tasks/{id}/run": [
    "POST"
  ],
  "/api/v1/ai/scheduled-tasks/{id}/clone": [
    "POST"
  ],
  "/api/v1/ai/scheduled-tasks/{id}/runs": [
    "GET"
  ],
  "/api/v1/ai/external-access": [
    "GET",
    "PATCH"
  ],
  "/api/v1/ai/external-access/tokens": [
    "GET",
    "POST"
  ],
  "/api/v1/ai/external-access/tokens/{id}/revoke": [
    "POST"
  ],
  "/api/v1/ai/mcp": [
    "POST",
    "GET"
  ],
  "/api/v1/finance/summary": [
    "GET"
  ],
  "/api/v1/finance/receivables": [
    "GET"
  ],
  "/api/v1/finance/payables": [
    "GET"
  ],
  "/api/v1/finance/payments": [
    "GET",
    "POST"
  ],
  "/api/v1/finance/invoices": [
    "GET",
    "POST"
  ],
  "/api/v1/finance/invoices/{id}/void": [
    "POST"
  ],
  "/api/v1/finance/payments/{id}/approve": [
    "POST"
  ],
  "/api/v1/finance/payments/{id}/reject": [
    "POST"
  ],
  "/api/v1/finance/accounts": [
    "GET",
    "POST"
  ],
  "/api/v1/finance/journal-entries": [
    "GET",
    "POST"
  ],
  "/api/v1/finance/journal-entries/{id}": [
    "GET",
    "DELETE"
  ],
  "/api/v1/finance/journal-entries/{id}/reverse": [
    "POST"
  ],
  "/api/v1/finance/journal-entries/{id}/post": [
    "POST"
  ],
  "/api/v1/finance/trial-balance": [
    "GET"
  ],
  "/api/v1/finance/reports/balance-sheet": [
    "GET"
  ],
  "/api/v1/finance/reports/income-statement": [
    "GET"
  ],
  "/api/v1/finance/reports/cash-flow": [
    "GET"
  ],
  "/api/v1/finance/periods": [
    "GET"
  ],
  "/api/v1/finance/periods/{period}/close": [
    "POST"
  ],
  "/api/v1/finance/periods/{period}/reopen": [
    "POST"
  ],
  "/api/v1/finance/periods/{period}/carry-forward": [
    "POST"
  ],
  "/api/v1/finance/periods/{period}/carry-forward/reverse": [
    "POST"
  ],
  "/api/v1/finance/years/{year}": [
    "GET"
  ],
  "/api/v1/finance/years/{year}/close": [
    "POST"
  ],
  "/api/v1/finance/years/{year}/close/reverse": [
    "POST"
  ],
  "/api/v1/finance/consolidation/report": [
    "GET"
  ],
  "/api/v1/finance/consolidation/intercompany": [
    "GET"
  ],
  "/api/v1/finance/consolidation/cash-flow": [
    "GET"
  ],
  "/api/v1/finance/consolidation/eliminations": [
    "GET",
    "POST"
  ],
  "/api/v1/finance/consolidation/eliminations/{id}": [
    "DELETE"
  ],
  "/api/v1/purchase/orders/{id}/receipts": [
    "GET",
    "POST"
  ],
  "/api/v1/sales/orders/{id}/deliveries": [
    "GET",
    "POST"
  ],
  "/api/v1/expense/claims": [
    "GET",
    "POST"
  ],
  "/api/v1/expense/claims/{id}": [
    "GET"
  ],
  "/api/v1/expense/claims/{id}/submit": [
    "POST"
  ],
  "/api/v1/expense/claims/{id}/cancel": [
    "POST"
  ],
  "/api/v1/extended/assets/depreciation": [
    "GET"
  ],
  "/api/v1/extended/assets/depreciation/post": [
    "POST"
  ],
  "/api/v1/extended/assets/{id}/dispose": [
    "POST"
  ],
  "/api/v1/extended/boms/{id}/lines": [
    "GET",
    "PUT"
  ],
  "/api/v1/extended/production-orders/{id}/issue-preview": [
    "GET"
  ],
  "/api/v1/extended/production-orders/{id}/issue": [
    "POST"
  ],
  "/api/v1/extended/production-orders/{id}/complete": [
    "POST"
  ],
  "/api/v1/extended/production-orders/{id}/cost": [
    "POST"
  ],
  "/api/v1/extended/inspections/{id}/dispose": [
    "POST"
  ],
  "/api/v1/extended/assets/{id}/impair": [
    "POST"
  ],
  "/api/v1/extended/production-orders/{id}/outputs": [
    "GET",
    "PUT"
  ],
  "/api/v1/extended/production-orders/{id}/rework": [
    "POST"
  ],
  "/api/v1/extended/production-orders/{id}/variance": [
    "GET"
  ],
  "/api/v1/extended/manufacturing-overheads": [
    "GET",
    "POST"
  ],
  "/api/v1/extended/manufacturing-overheads/{id}/allocate": [
    "POST"
  ],
  "/api/v1/extended/manufacturing-overheads/{id}/allocate-by-hours": [
    "POST"
  ],
  "/api/v1/extended/contracts/{id}/changes": [
    "GET",
    "POST"
  ],
  "/api/v1/extended/budgets/{id}/occupations": [
    "GET"
  ],
  "/api/v1/extended/budgets/{id}/occupy": [
    "POST"
  ],
  "/api/v1/extended/budgets/occupations/{id}/release": [
    "POST"
  ],
  "/api/v1/extended/projects/{id}/settlement": [
    "GET"
  ],
  "/api/v1/extended/payroll-records/summary": [
    "GET"
  ],
  "/api/v1/extended/payroll-records/{id}/accrue": [
    "POST"
  ],
  "/api/v1/extended/payroll-records/{id}/pay": [
    "POST"
  ],
  "/api/v1/extended/{entity}": [
    "GET",
    "POST"
  ],
  "/api/v1/extended/{entity}/{id}": [
    "PATCH"
  ],
  "/api/v1/crm/leads/{id}/convert": [
    "POST"
  ],
  "/api/v1/alerts": [
    "GET"
  ],
  "/api/v1/sales/orders/{id}/returns": [
    "GET",
    "POST"
  ],
  "/api/v1/purchase/orders/{id}/returns": [
    "GET",
    "POST"
  ],
  "/api/v1/funds/accounts": [
    "GET",
    "POST"
  ],
  "/api/v1/funds/accounts/{id}": [
    "PATCH"
  ],
  "/api/v1/funds/transfers": [
    "GET",
    "POST"
  ],
  "/api/v1/funds/statement": [
    "GET"
  ],
  "/api/v1/funds/statement/import": [
    "POST"
  ],
  "/api/v1/funds/statement/{id}/match": [
    "POST"
  ],
  "/api/v1/funds/summary": [
    "GET"
  ],
  "/api/v1/funds/exchange-rates": [
    "GET",
    "POST"
  ],
  "/api/v1/manufacturing/mrp": [
    "GET"
  ],
  "/api/v1/manufacturing/mrp/generate-purchase": [
    "POST"
  ],
  "/api/v1/portal/tokens": [
    "GET",
    "POST"
  ],
  "/api/v1/portal/tokens/{id}/revoke": [
    "POST"
  ],
  "/api/v1/portal/{token}": [
    "GET"
  ],
  "/api/v1/portal/{token}/purchase-orders/{orderId}/confirm": [
    "POST"
  ],
  "/api/v1/portal/{token}/statement/confirm": [
    "POST"
  ],
  "/api/v1/portal/{token}/feedback": [
    "POST"
  ],
  "/api/v1/data/overview": [
    "GET"
  ],
  "/api/v1/data/export/{entity}": [
    "GET"
  ],
  "/api/v1/data/sources": [
    "GET",
    "POST"
  ],
  "/api/v1/data/sources/{id}": [
    "PATCH"
  ],
  "/api/v1/data/sources/{id}/test": [
    "POST"
  ],
  "/api/v1/data/sources/{id}/sync": [
    "POST"
  ],
  "/api/v1/data/sources/{id}/runs": [
    "GET"
  ],
  "/api/v1/print/templates": [
    "GET",
    "POST"
  ],
  "/api/v1/print/templates/{id}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/print/render/{entity}/{id}": [
    "GET"
  ],
  "/api/v1/print/records": [
    "POST"
  ],
  "/api/v1/attachments/overview": [
    "GET"
  ],
  "/api/v1/attachments/all": [
    "GET"
  ],
  "/api/v1/attachments": [
    "GET",
    "POST"
  ],
  "/api/v1/attachments/multipart": [
    "POST"
  ],
  "/api/v1/attachments/{id}/download": [
    "GET"
  ],
  "/api/v1/attachments/{id}": [
    "DELETE"
  ],
  "/api/v1/scheduler/jobs": [
    "GET"
  ],
  "/api/v1/scheduler/jobs/{id}/runs": [
    "GET"
  ],
  "/api/v1/scheduler/jobs/{id}": [
    "PATCH"
  ],
  "/api/v1/scheduler/jobs/{id}/run": [
    "POST"
  ],
  "/api/v1/reports/subscriptions": [
    "GET",
    "POST"
  ],
  "/api/v1/reports/subscriptions/{id}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/reports/subscriptions/{id}/run": [
    "POST"
  ],
  "/api/v1/automation/rules": [
    "GET",
    "POST"
  ],
  "/api/v1/automation/rules/{id}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/automation/rules/dry-run": [
    "POST"
  ],
  "/api/v1/automation/runs": [
    "GET"
  ],
  "/api/v1/automation/runs/retry": [
    "POST"
  ],
  "/api/v1/automation/dead-letters": [
    "GET"
  ],
  "/api/v1/automation/replenish/policies": [
    "GET",
    "POST"
  ],
  "/api/v1/automation/replenish/policies/{id}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/automation/replenish/run": [
    "POST"
  ],
  "/api/v1/search": [
    "GET"
  ],
  "/api/v1/briefing": [
    "GET"
  ],
  "/api/v1/bi/overview": [
    "GET"
  ],
  "/api/v1/custom-fields/definitions": [
    "GET",
    "POST"
  ],
  "/api/v1/custom-fields/definitions/{id}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/custom-fields/values": [
    "GET",
    "POST"
  ],
  "/api/v1/integrations": [
    "GET"
  ],
  "/api/v1/integrations/{provider}": [
    "PATCH",
    "DELETE"
  ],
  "/api/v1/integrations/{provider}/test": [
    "POST"
  ],
  "/api/v1/finance/currency-summary": [
    "GET"
  ],
  "/api/v1/finance/auxiliary-balance": [
    "GET"
  ],
  "/api/v1/finance/settings": [
    "GET",
    "PATCH"
  ],
  "/api/v1/finance/settlements": [
    "GET",
    "POST"
  ],
  "/api/v1/finance/settlements/{id}/reverse": [
    "POST"
  ],
  "/api/v1/finance/advances": [
    "GET",
    "POST"
  ],
  "/api/v1/finance/advances/{id}/apply": [
    "POST"
  ],
  "/api/v1/tax/codes": [
    "GET",
    "POST"
  ],
  "/api/v1/tax/codes/{id}": [
    "PATCH"
  ],
  "/api/v1/tax/calc": [
    "GET"
  ],
  "/api/v1/tax/filings": [
    "GET"
  ],
  "/api/v1/tax/filings/generate": [
    "POST"
  ],
  "/api/v1/tax/filings/{id}/file": [
    "POST"
  ],
  "/api/v1/funds/fund-plans": [
    "GET",
    "POST"
  ],
  "/api/v1/funds/fund-plans/{id}": [
    "PATCH"
  ],
  "/api/v1/funds/cash-forecast": [
    "GET"
  ],
  "/api/v1/funds/payment-batches": [
    "GET",
    "POST"
  ],
  "/api/v1/funds/payment-batches/{id}/submit": [
    "POST"
  ],
  "/api/v1/funds/payment-batches/{id}/confirm": [
    "POST"
  ],
  "/api/v1/purchase/inquiries": [
    "GET",
    "POST"
  ],
  "/api/v1/purchase/inquiries/{id}": [
    "GET"
  ],
  "/api/v1/purchase/inquiries/{id}/quotes": [
    "POST"
  ],
  "/api/v1/purchase/quotes/{id}/select": [
    "POST"
  ],
  "/api/v1/purchase/supplier-evaluations": [
    "GET",
    "POST"
  ],
  "/api/v1/purchase/orders/{id}/revisions": [
    "GET"
  ],
  "/api/v1/manufacturing/work-centers": [
    "GET",
    "POST"
  ],
  "/api/v1/manufacturing/work-centers/{id}/calendar": [
    "GET",
    "POST"
  ],
  "/api/v1/manufacturing/routings": [
    "GET",
    "POST"
  ],
  "/api/v1/manufacturing/routings/{id}": [
    "GET"
  ],
  "/api/v1/manufacturing/routings/{id}/operations": [
    "POST"
  ],
  "/api/v1/manufacturing/production-reports": [
    "GET",
    "POST"
  ],
  "/api/v1/inventory/locations": [
    "GET",
    "POST"
  ],
  "/api/v1/inventory/serials": [
    "GET",
    "POST"
  ],
  "/api/v1/inventory/serials/{id}": [
    "PATCH"
  ],
  "/api/v1/sales/price-lists": [
    "GET",
    "POST"
  ],
  "/api/v1/sales/price-lists/{id}/items": [
    "POST"
  ],
  "/api/v1/sales/price-lookup": [
    "GET"
  ],
  "/api/v1/sales/discount-policies": [
    "GET",
    "POST"
  ],
  "/api/v1/sales/orders/{id}/margin-evaluate": [
    "POST"
  ],
  "/api/v1/sales/orders/{id}/margin-approve": [
    "POST"
  ],
  "/api/v1/extended/asset-transfers": [
    "GET",
    "POST"
  ],
  "/api/v1/extended/asset-counts": [
    "GET",
    "POST"
  ],
  "/api/v1/extended/asset-repairs": [
    "GET",
    "POST"
  ],
  "/api/v1/extended/shift-schedules": [
    "GET",
    "POST"
  ],
  "/api/v1/extended/leave-requests": [
    "GET",
    "POST"
  ],
  "/api/v1/extended/project-milestones": [
    "GET",
    "POST"
  ],
  "/api/v1/extended/project-timesheets": [
    "GET",
    "POST"
  ],
  "/api/v1/extended/retail-promotions": [
    "GET",
    "POST"
  ],
  "/api/v1/extended/ecommerce-reconciliations": [
    "GET",
    "POST"
  ],
  "/api/v1/extended/portal-asns": [
    "GET",
    "POST"
  ],
  "/api/v1/platform/api-tokens": [
    "GET",
    "POST"
  ],
  "/api/v1/platform/api-tokens/{id}/revoke": [
    "POST"
  ],
  "/api/v1/platform/sso-configs": [
    "GET",
    "POST"
  ],
  "/api/v1/platform/sso-configs/{id}": [
    "PATCH"
  ],
  "/api/v1/platform/roles/{id}/scope": [
    "GET",
    "PATCH"
  ],
  "/api/v1/finance-depth/fx-revaluation/preview": [
    "GET"
  ],
  "/api/v1/finance-depth/fx-revaluation": [
    "GET",
    "POST"
  ],
  "/api/v1/finance-depth/translated-trial-balance": [
    "GET"
  ],
  "/api/v1/finance-depth/budgets/{id}/lines": [
    "GET",
    "PUT"
  ],
  "/api/v1/finance-depth/budgets/{id}/adjustments": [
    "GET"
  ],
  "/api/v1/finance-depth/budgets/{id}/adjust": [
    "POST"
  ],
  "/api/v1/finance-depth/budgets/execution": [
    "GET"
  ],
  "/api/v1/finance-depth/receivables/aging": [
    "GET"
  ],
  "/api/v1/finance-depth/bad-debt-provisions": [
    "GET",
    "POST"
  ],
  "/api/v1/finance-depth/collection-tasks": [
    "GET",
    "POST"
  ],
  "/api/v1/finance-depth/collection-tasks/{id}/records": [
    "POST"
  ],
  "/api/v1/finance-depth/standard-costs": [
    "GET",
    "POST"
  ],
  "/api/v1/finance-depth/cost-variance": [
    "GET"
  ],
  "/api/v1/finance-depth/cost-centers": [
    "GET",
    "POST"
  ],
  "/api/v1/finance-depth/profit-centers": [
    "GET",
    "POST"
  ],
  "/api/v1/finance-depth/accounts/{id}/centers": [
    "POST"
  ],
  "/api/v1/finance-depth/responsibility-report": [
    "GET"
  ],
  "/api/v1/finance-depth/income-tax-suggestions": [
    "GET"
  ],
  "/api/v1/finance-depth/income-tax-settlements": [
    "GET",
    "POST"
  ],
  "/api/v1/finance-depth/input-tax-transfers": [
    "GET",
    "POST"
  ],
  "/api/v1/finance-depth/tax-surcharges": [
    "GET",
    "POST"
  ],
  "/api/v1/finance-depth/reports/equity-changes": [
    "GET"
  ],
  "/api/v1/finance-depth/reports/indirect-cash-flow": [
    "GET"
  ]
} as const;
export type ApiPath = keyof typeof API_PATHS;
export const OPENAPI_INFO = {"title":"NEXUS ERP API","version":"1.0"} as const;
