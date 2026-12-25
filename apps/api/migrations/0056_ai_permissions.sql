INSERT INTO "permission" ("id", "permission_code", "permission_name", "module_code")
SELECT gen_random_uuid(), 'ai:assistant:use', '使用智能助手', 'ai'
WHERE NOT EXISTS (SELECT 1 FROM "permission" WHERE "permission_code" = 'ai:assistant:use');--> statement-breakpoint
INSERT INTO "permission" ("id", "permission_code", "permission_name", "module_code")
SELECT gen_random_uuid(), 'ai:config:manage', 'AI 助手配置管理', 'ai'
WHERE NOT EXISTS (SELECT 1 FROM "permission" WHERE "permission_code" = 'ai:config:manage');--> statement-breakpoint
INSERT INTO "permission" ("id", "permission_code", "permission_name", "module_code")
SELECT gen_random_uuid(), 'ai:model:use', '使用外部 AI 模型', 'ai'
WHERE NOT EXISTS (SELECT 1 FROM "permission" WHERE "permission_code" = 'ai:model:use');--> statement-breakpoint
INSERT INTO "role_permission" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "role" r
CROSS JOIN "permission" p
WHERE r."role_code" = 'ADMIN'
  AND p."permission_code" IN ('ai:assistant:use', 'ai:config:manage', 'ai:model:use')
ON CONFLICT DO NOTHING;
