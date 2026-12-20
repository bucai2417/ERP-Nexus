CREATE TABLE "ai_conversation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" varchar(100) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_proposal" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"query_id" uuid NOT NULL,
	"draft" jsonb NOT NULL,
	"status" varchar(24) DEFAULT 'PENDING' NOT NULL,
	"document_no" varchar(50),
	"decided_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_query_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"mode" varchar(32) NOT NULL,
	"metrics" jsonb NOT NULL,
	"permissions" jsonb NOT NULL,
	"duration_ms" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_conversation" ADD CONSTRAINT "ai_conversation_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_conversation" ADD CONSTRAINT "ai_conversation_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_proposal" ADD CONSTRAINT "ai_proposal_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_proposal" ADD CONSTRAINT "ai_proposal_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_proposal" ADD CONSTRAINT "ai_proposal_query_id_ai_query_log_id_fk" FOREIGN KEY ("query_id") REFERENCES "public"."ai_query_log"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_query_log" ADD CONSTRAINT "ai_query_log_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_query_log" ADD CONSTRAINT "ai_query_log_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_query_log" ADD CONSTRAINT "ai_query_log_conversation_id_ai_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."ai_conversation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_ai_recent" ON "ai_conversation" USING btree ("tenant_id","user_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_proposal_turn" ON "ai_proposal" USING btree ("tenant_id","query_id");--> statement-breakpoint
CREATE INDEX "idx_ai_turn" ON "ai_query_log" USING btree ("tenant_id","user_id","conversation_id","created_at");--> statement-breakpoint
ALTER TABLE "ai_conversation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_query_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_proposal" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_conversation_owner" ON "ai_conversation" USING (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true));--> statement-breakpoint
CREATE POLICY "ai_query_owner" ON "ai_query_log" USING (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true));--> statement-breakpoint
CREATE POLICY "ai_proposal_owner" ON "ai_proposal" USING (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true));--> statement-breakpoint
ALTER TABLE "idempotency_key" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "idempotency_tenant" ON "idempotency_key" USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));