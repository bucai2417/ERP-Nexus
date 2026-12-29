ALTER TABLE "ai_scheduled_task" ADD COLUMN IF NOT EXISTS "schedule_config" jsonb;
--> statement-breakpoint
UPDATE "ai_scheduled_task"
SET "schedule_config" = CASE
  WHEN "schedule_type" = 'INTERVAL' AND "interval_seconds" IS NOT NULL
    THEN jsonb_build_object('kind', 'INTERVAL', 'intervalSeconds', "interval_seconds")
  WHEN "schedule_type" = 'ONE_TIME' AND "run_at" IS NOT NULL
    THEN jsonb_build_object('kind', 'ONE_TIME', 'runAt', to_char("run_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"+00:00"'))
  ELSE jsonb_build_object('kind', 'DAILY', 'timeOfDay', '09:00', 'timeZoneOffsetMinutes', 480)
END
WHERE "schedule_config" IS NULL;
--> statement-breakpoint
ALTER TABLE "ai_scheduled_task" ALTER COLUMN "schedule_config" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_scheduled_task" DROP COLUMN IF EXISTS "cron_expr";
--> statement-breakpoint
ALTER TABLE "ai_scheduled_task" DROP COLUMN IF EXISTS "interval_seconds";
--> statement-breakpoint
ALTER TABLE "ai_scheduled_task" DROP COLUMN IF EXISTS "run_at";
