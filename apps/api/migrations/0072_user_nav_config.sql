CREATE TABLE "user_nav_config" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"entries" jsonb,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "user_nav_config" ADD CONSTRAINT "user_nav_config_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_nav_config" ADD CONSTRAINT "user_nav_config_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_nav_config" ADD CONSTRAINT "user_nav_config_updated_by_user_account_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_nav_config" ADD CONSTRAINT "pk_user_nav_config" PRIMARY KEY ("tenant_id","user_id");--> statement-breakpoint
ALTER TABLE "user_nav_config" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "user_nav_config_tenant" ON "user_nav_config" USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
