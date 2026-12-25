CREATE TABLE "ai_run_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"event" varchar(40) NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_run_event" ADD CONSTRAINT "ai_run_event_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_run_event" ADD CONSTRAINT "ai_run_event_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_run_event_seq" ON "ai_run_event" USING btree ("tenant_id","run_id","seq");--> statement-breakpoint
CREATE INDEX "idx_ai_run_event_owner" ON "ai_run_event" USING btree ("tenant_id","user_id","run_id","seq");--> statement-breakpoint
ALTER TABLE "ai_run_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_run_event_owner" ON "ai_run_event" USING (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true));--> statement-breakpoint
