ALTER TABLE "ai_query_log" ADD COLUMN "attachments" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE TABLE "ai_chat_attachment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"file_name" varchar(260) NOT NULL,
	"mime_type" varchar(120) NOT NULL,
	"kind" varchar(16) NOT NULL,
	"size" integer NOT NULL,
	"storage_key" varchar(260) NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"extracted_text" text,
	"page_count" integer,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_chat_attachment" ADD CONSTRAINT "ai_chat_attachment_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_chat_attachment" ADD CONSTRAINT "ai_chat_attachment_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_chat_attachment_storage" ON "ai_chat_attachment" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "idx_ai_chat_attachment_owner" ON "ai_chat_attachment" USING btree ("tenant_id","user_id","created_at");--> statement-breakpoint
ALTER TABLE "ai_chat_attachment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_chat_attachment_owner" ON "ai_chat_attachment" USING (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true));--> statement-breakpoint
