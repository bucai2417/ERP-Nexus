ALTER TABLE "outbox_event" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "outbox_event" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "outbox_event" ADD COLUMN "next_attempt_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outbox_event" ADD COLUMN "dead_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "idx_outbox_retry" ON "outbox_event" USING btree ("status","next_attempt_at","created_at");--> statement-breakpoint
CREATE TABLE "outbox_subscription" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"event_pattern" varchar(120) NOT NULL,
	"target_url" varchar(500) NOT NULL,
	"secret_encrypted" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "outbox_subscription" ADD CONSTRAINT "outbox_subscription_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbox_subscription" ADD CONSTRAINT "outbox_subscription_created_by_user_account_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_outbox_subscription_tenant" ON "outbox_subscription" USING btree ("tenant_id","enabled");--> statement-breakpoint
ALTER TABLE "outbox_subscription" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "outbox_subscription_tenant" ON "outbox_subscription" USING (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE TABLE "outbox_delivery" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"subscription_id" uuid NOT NULL,
	"status" varchar(24) DEFAULT 'PENDING' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"last_error" text,
	"last_status" integer,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "outbox_delivery" ADD CONSTRAINT "outbox_delivery_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbox_delivery" ADD CONSTRAINT "outbox_delivery_event_id_outbox_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."outbox_event"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbox_delivery" ADD CONSTRAINT "outbox_delivery_subscription_id_outbox_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."outbox_subscription"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_outbox_delivery" ON "outbox_delivery" USING btree ("tenant_id","event_id","subscription_id");--> statement-breakpoint
CREATE INDEX "idx_outbox_delivery_retry" ON "outbox_delivery" USING btree ("tenant_id","status","next_attempt_at");--> statement-breakpoint
ALTER TABLE "outbox_delivery" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "outbox_delivery_tenant" ON "outbox_delivery" USING (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
