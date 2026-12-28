INSERT INTO "permission" ("id", "permission_code", "permission_name", "module_code")
SELECT gen_random_uuid(), 'ai:knowledge:use', '使用知识库', 'ai'
WHERE NOT EXISTS (SELECT 1 FROM "permission" WHERE "permission_code" = 'ai:knowledge:use');--> statement-breakpoint
INSERT INTO "role_permission" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "role" r
CROSS JOIN "permission" p
WHERE p."permission_code" = 'ai:knowledge:use'
  AND (
    r."role_code" = 'ADMIN'
    OR EXISTS (
      SELECT 1 FROM "role_permission" rp
      JOIN "permission" ap ON ap."id" = rp."permission_id"
      WHERE rp."role_id" = r."id"
        AND rp."tenant_id" = r."tenant_id"
        AND ap."permission_code" = 'ai:assistant:use'
    )
  )
ON CONFLICT DO NOTHING;
