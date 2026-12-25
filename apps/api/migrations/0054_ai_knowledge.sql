CREATE TABLE "ai_knowledge_doc" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"title" varchar(200) NOT NULL,
	"category" varchar(60) DEFAULT 'general' NOT NULL,
	"content" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_knowledge_doc" ADD CONSTRAINT "ai_knowledge_doc_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_knowledge_doc" ADD CONSTRAINT "ai_knowledge_doc_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_knowledge_doc" ADD CONSTRAINT "ai_knowledge_doc_created_by_user_account_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_ai_knowledge_doc_tenant" ON "ai_knowledge_doc" USING btree ("tenant_id","enabled","updated_at");--> statement-breakpoint
ALTER TABLE "ai_knowledge_doc" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_knowledge_doc_tenant" ON "ai_knowledge_doc" USING (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE TABLE "ai_knowledge_chunk" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"doc_id" uuid NOT NULL,
	"chunk_index" integer NOT NULL,
	"content" text NOT NULL,
	"tokens" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_knowledge_chunk" ADD CONSTRAINT "ai_knowledge_chunk_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_knowledge_chunk" ADD CONSTRAINT "ai_knowledge_chunk_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_knowledge_chunk" ADD CONSTRAINT "ai_knowledge_chunk_doc_id_ai_knowledge_doc_id_fk" FOREIGN KEY ("doc_id") REFERENCES "public"."ai_knowledge_doc"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_knowledge_chunk" ON "ai_knowledge_chunk" USING btree ("tenant_id","doc_id","chunk_index");--> statement-breakpoint
CREATE INDEX "idx_ai_knowledge_chunk_doc" ON "ai_knowledge_chunk" USING btree ("tenant_id","doc_id");--> statement-breakpoint
ALTER TABLE "ai_knowledge_chunk" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_knowledge_chunk_tenant" ON "ai_knowledge_chunk" USING (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
