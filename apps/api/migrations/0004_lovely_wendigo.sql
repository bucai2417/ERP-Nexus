CREATE TABLE "customer" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"customer_code" varchar(50) NOT NULL,
	"customer_name" varchar(200) NOT NULL,
	"customer_type" varchar(30) DEFAULT 'ENTERPRISE' NOT NULL,
	"contact_name" varchar(100),
	"contact_phone" varchar(50),
	"email" varchar(200),
	"address" varchar(500),
	"tax_no" varchar(50),
	"credit_limit" numeric(20, 6) DEFAULT '0' NOT NULL,
	"currency" varchar(3) DEFAULT 'CNY' NOT NULL,
	"status" varchar(30) DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "material" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"material_code" varchar(50) NOT NULL,
	"material_name" varchar(200) NOT NULL,
	"material_type" varchar(30) DEFAULT 'RAW' NOT NULL,
	"category" varchar(100),
	"spec" varchar(200),
	"uom_code" varchar(20) DEFAULT 'PCS' NOT NULL,
	"tracking_type" varchar(30) DEFAULT 'NONE' NOT NULL,
	"shelf_life_days" integer,
	"standard_price" numeric(20, 6) DEFAULT '0' NOT NULL,
	"tax_rate" numeric(9, 6) DEFAULT '0' NOT NULL,
	"status" varchar(30) DEFAULT 'ACTIVE' NOT NULL,
	"remark" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"supplier_code" varchar(50) NOT NULL,
	"supplier_name" varchar(200) NOT NULL,
	"supplier_type" varchar(30) DEFAULT 'ENTERPRISE' NOT NULL,
	"contact_name" varchar(100),
	"contact_phone" varchar(50),
	"email" varchar(200),
	"address" varchar(500),
	"tax_no" varchar(50),
	"bank_name" varchar(200),
	"bank_account" varchar(100),
	"risk_level" varchar(30) DEFAULT 'LOW' NOT NULL,
	"status" varchar(30) DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material" ADD CONSTRAINT "material_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_customer_code" ON "customer" USING btree ("tenant_id","customer_code");--> statement-breakpoint
CREATE INDEX "idx_customer_name" ON "customer" USING btree ("tenant_id","customer_name");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_material_code" ON "material" USING btree ("tenant_id","material_code");--> statement-breakpoint
CREATE INDEX "idx_material_name" ON "material" USING btree ("tenant_id","material_name");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_supplier_code" ON "supplier" USING btree ("tenant_id","supplier_code");--> statement-breakpoint
CREATE INDEX "idx_supplier_name" ON "supplier" USING btree ("tenant_id","supplier_name");