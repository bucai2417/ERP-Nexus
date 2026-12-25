// 由 pnpm openapi:sync 生成
export interface paths {
    "/api/v1/audit/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AuditController_listEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/audit/changes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AuditController_changes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["NotificationController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications/unread-count": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["NotificationController_unreadCount"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications/read-all": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["NotificationController_markAllRead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications/{id}/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["NotificationController_markRead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications/channel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["NotificationChannelController_get"];
        put: operations["NotificationChannelController_upsert"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications/channel/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["NotificationChannelController_test"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/outbox/subscriptions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["OutboxController_subscriptions"];
        put?: never;
        post: operations["OutboxController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/outbox/subscriptions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["OutboxController_remove"];
        options?: never;
        head?: never;
        patch: operations["OutboxController_update"];
        trace?: never;
    };
    "/api/v1/platform/outbox/deliveries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["OutboxController_deliveries"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["HealthController_check"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system/metrics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["MetricsController_metrics"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AuthController_login"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AuthController_logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AuthController_me"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/switch-legal-entity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AuthController_switchLegalEntity"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/change-password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AuthController_changePassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/mfa/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AuthController_mfaStatus"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/mfa/setup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AuthController_mfaSetup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/mfa/enable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AuthController_mfaEnable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/mfa/disable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AuthController_mfaDisable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/identity/users": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["IdentityAdminController_listUsers"];
        put?: never;
        post: operations["IdentityAdminController_createUser"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/identity/users/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["IdentityAdminController_updateUser"];
        trace?: never;
    };
    "/api/v1/identity/users/{id}/reset-password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["IdentityAdminController_resetUserPassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/identity/roles": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["IdentityAdminController_listRoles"];
        put?: never;
        post: operations["IdentityAdminController_createRole"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/identity/permissions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["IdentityAdminController_listPermissions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/identity/roles/{id}/permissions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["IdentityAdminController_getRolePermissions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["IdentityAdminController_setRolePermissions"];
        trace?: never;
    };
    "/api/v1/identity/roles/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["IdentityAdminController_deleteRole"];
        options?: never;
        head?: never;
        patch: operations["IdentityAdminController_updateRole"];
        trace?: never;
    };
    "/api/v1/auth/sso/providers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SsoController_providers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/sso/configs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SsoController_configs"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/sso/configs/{id}/secret": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SsoController_saveSecret"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/sso/start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SsoController_start"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/sso/callback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SsoController_callback"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/sso/saml/acs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SsoController_samlAcs"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/org/legal-entities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["OrganizationController_listLegalEntities"];
        put?: never;
        post: operations["OrganizationController_createLegalEntity"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/org/accessible-legal-entities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["OrganizationController_listAccessibleLegalEntities"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/org/legal-entities/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["OrganizationController_updateLegalEntity"];
        trace?: never;
    };
    "/api/v1/org/units": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["OrganizationController_listUnits"];
        put?: never;
        post: operations["OrganizationController_createUnit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/org/units/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["OrganizationController_updateUnit"];
        trace?: never;
    };
    "/api/v1/workflow/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WorkflowController_getMySummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflow/definitions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WorkflowController_listDefinitions"];
        put?: never;
        post: operations["WorkflowController_createDefinition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflow/definitions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WorkflowController_getDefinition"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["WorkflowController_updateDefinition"];
        trace?: never;
    };
    "/api/v1/workflow/definitions/{id}/publish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["WorkflowController_publishDefinition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflow/instances/my": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WorkflowController_listMyInstances"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflow/instances": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WorkflowController_listInstances"];
        put?: never;
        post: operations["WorkflowController_submitInstance"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflow/instances/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WorkflowController_getInstanceDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflow/instances/{id}/withdraw": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["WorkflowController_withdrawInstance"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflow/tasks/my": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WorkflowController_listMyTasks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflow/tasks/batch-approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["WorkflowController_batchApprove"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflow/tasks/{id}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["WorkflowController_approveTask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflow/tasks/{id}/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["WorkflowController_rejectTask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflow/delegations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WorkflowController_listDelegations"];
        put?: never;
        post: operations["WorkflowController_createDelegation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflow/delegations/{id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["WorkflowController_revokeDelegation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflow/escalations/run": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["WorkflowController_runEscalations"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/masterdata/customers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["MasterDataController_listCustomers"];
        put?: never;
        post: operations["MasterDataController_createCustomer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/masterdata/customers/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["MasterDataController_updateCustomer"];
        trace?: never;
    };
    "/api/v1/masterdata/suppliers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["MasterDataController_listSuppliers"];
        put?: never;
        post: operations["MasterDataController_createSupplier"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/masterdata/suppliers/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["MasterDataController_updateSupplier"];
        trace?: never;
    };
    "/api/v1/masterdata/materials": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["MasterDataController_listMaterials"];
        put?: never;
        post: operations["MasterDataController_createMaterial"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/masterdata/materials/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["MasterDataController_updateMaterial"];
        trace?: never;
    };
    "/api/v1/masterdata/import/{kind}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["MasterDataController_importMasterData"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SalesOrderController_listOrders"];
        put?: never;
        post: operations["SalesOrderController_createOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/orders/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SalesOrderController_getOrder"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["SalesOrderController_updateOrder"];
        trace?: never;
    };
    "/api/v1/sales/orders/batch-action": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SalesOrderController_batchAction"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/orders/{id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SalesOrderController_submitOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/orders/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SalesOrderController_cancelOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/orders/{id}/complete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SalesOrderController_completeOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/quotations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["QuotationController_listQuotations"];
        put?: never;
        post: operations["QuotationController_createQuotation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/quotations/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["QuotationController_getQuotation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["QuotationController_updateQuotation"];
        trace?: never;
    };
    "/api/v1/sales/quotations/{id}/send": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["QuotationController_sendQuotation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/quotations/{id}/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["QuotationController_acceptQuotation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/quotations/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["QuotationController_cancelQuotation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PurchaseOrderController_listOrders"];
        put?: never;
        post: operations["PurchaseOrderController_createOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/orders/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PurchaseOrderController_getOrder"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["PurchaseOrderController_updateOrder"];
        trace?: never;
    };
    "/api/v1/purchase/orders/batch-action": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PurchaseOrderController_batchAction"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/orders/{id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PurchaseOrderController_submitOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/orders/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PurchaseOrderController_cancelOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/requisitions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PurchaseRequisitionController_listRequisitions"];
        put?: never;
        post: operations["PurchaseRequisitionController_createRequisition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/requisitions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PurchaseRequisitionController_getRequisition"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["PurchaseRequisitionController_updateRequisition"];
        trace?: never;
    };
    "/api/v1/purchase/requisitions/{id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PurchaseRequisitionController_submitRequisition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/requisitions/{id}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PurchaseRequisitionController_approveRequisition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/requisitions/{id}/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PurchaseRequisitionController_rejectRequisition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/requisitions/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PurchaseRequisitionController_cancelRequisition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/requisitions/{id}/convert": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PurchaseRequisitionController_convertRequisition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["InventoryController_getSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/warehouses": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["InventoryController_listWarehouses"];
        put?: never;
        post: operations["InventoryController_createWarehouse"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/balances": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["InventoryController_listBalances"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/transactions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["InventoryController_listTransactions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/batches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["InventoryController_listBatches"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/valuation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["InventoryController_getValuation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/trace": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["InventoryController_traceBatch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/opening": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["InventoryController_createOpeningStock"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/movements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["InventoryController_createMovement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/transfers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["InventoryController_createTransfer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/counts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["InventoryController_listStockCounts"];
        put?: never;
        post: operations["InventoryController_createStockCount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/counts/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["InventoryController_getStockCount"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/counts/{id}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["InventoryController_approveStockCount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/counts/{id}/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["InventoryController_rejectStockCount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/capabilities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AgentController_capabilities"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/conversations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AgentController_conversations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/conversations/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AgentController_history"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["AgentController_rename"];
        trace?: never;
    };
    "/api/v1/ai/conversations/{id}/delete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AgentController_remove"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/runs/{runId}/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AgentController_runEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/tools": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AgentController_tools"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/questions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AgentController_ask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AgentController_stream"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/runs/{runId}/resume": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AgentController_resume"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/proposals/{id}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AgentController_confirm"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/proposals/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AgentController_cancel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/config": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiConfigController_view"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/config/provider": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["AiConfigController_updateProvider"];
        trace?: never;
    };
    "/api/v1/ai/config/agent": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["AiConfigController_updateAgent"];
        trace?: never;
    };
    "/api/v1/ai/config/policies": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["AiConfigController_updatePolicy"];
        trace?: never;
    };
    "/api/v1/ai/config/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiConfigController_testProvider"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiConfigController_preferences"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["AiConfigController_updatePreferences"];
        trace?: never;
    };
    "/api/v1/ai/knowledge": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiKnowledgeController_list"];
        put?: never;
        post: operations["AiKnowledgeController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/knowledge/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["AiKnowledgeController_remove"];
        options?: never;
        head?: never;
        patch: operations["AiKnowledgeController_update"];
        trace?: never;
    };
    "/api/v1/ai/knowledge/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiKnowledgeController_search"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ReportsController_summary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/three-way-match": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ReportsController_threeWayMatch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/tax": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ReportsController_tax"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceController_summary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/receivables": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceController_receivables"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/payables": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceController_payables"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/payments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceController_payments"];
        put?: never;
        post: operations["FinanceController_createPayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/invoices": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceController_invoices"];
        put?: never;
        post: operations["FinanceController_createInvoice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/invoices/{id}/void": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["FinanceController_voidInvoice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/payments/{id}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["FinanceController_approvePayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/payments/{id}/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["FinanceController_rejectPayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/accounts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LedgerController_accounts"];
        put?: never;
        post: operations["LedgerController_createAccount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/journal-entries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LedgerController_listEntries"];
        put?: never;
        post: operations["LedgerController_createEntry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/journal-entries/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LedgerController_getEntry"];
        put?: never;
        post?: never;
        delete: operations["LedgerController_deleteDraft"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/journal-entries/{id}/reverse": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LedgerController_reverse"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/journal-entries/{id}/post": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LedgerController_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/trial-balance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LedgerController_trialBalance"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/reports/balance-sheet": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LedgerController_balanceSheet"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/reports/income-statement": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LedgerController_incomeStatement"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/reports/cash-flow": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LedgerController_cashFlow"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/periods": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AccountingPeriodController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/periods/{period}/close": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingPeriodController_close"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/periods/{period}/reopen": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingPeriodController_reopen"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/periods/{period}/carry-forward": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingPeriodController_carryForward"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/periods/{period}/carry-forward/reverse": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingPeriodController_reverseCarryForward"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/years/{year}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FiscalYearController_getYearClosing"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/years/{year}/close": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["FiscalYearController_closeYear"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/years/{year}/close/reverse": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["FiscalYearController_reverseYearClose"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/consolidation/report": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ConsolidationController_report"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/consolidation/intercompany": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ConsolidationController_intercompany"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/consolidation/cash-flow": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ConsolidationController_cashFlow"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/consolidation/eliminations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ConsolidationController_eliminations"];
        put?: never;
        post: operations["ConsolidationController_createElimination"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/consolidation/eliminations/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["ConsolidationController_deleteElimination"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/orders/{id}/receipts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PurchaseReceiptController_list"];
        put?: never;
        post: operations["PurchaseReceiptController_receive"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/orders/{id}/deliveries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SalesDeliveryController_list"];
        put?: never;
        post: operations["SalesDeliveryController_deliver"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/expense/claims": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ExpenseController_list"];
        put?: never;
        post: operations["ExpenseController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/expense/claims/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ExpenseController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/expense/claims/{id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ExpenseController_submit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/expense/claims/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ExpenseController_cancel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/assets/depreciation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ExtendedController_assetDepreciation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/assets/depreciation/post": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ExtendedController_postAssetDepreciation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/assets/{id}/dispose": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ExtendedController_disposeAsset"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/boms/{id}/lines": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ExtendedController_bomLines"];
        put: operations["ExtendedController_replaceBomLines"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/production-orders/{id}/issue-preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ExtendedController_productionIssuePreview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/production-orders/{id}/issue": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ExtendedController_issueProductionOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/production-orders/{id}/complete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ExtendedController_completeProductionOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/production-orders/{id}/cost": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ExtendedController_recordProductionCost"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/inspections/{id}/dispose": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ExtendedController_disposeInspection"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/assets/{id}/impair": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ExtendedController_impairAsset"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/production-orders/{id}/outputs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ExtendedController_productionOutputs"];
        put: operations["ExtendedController_replaceProductionOutputs"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/production-orders/{id}/rework": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ExtendedController_recordProductionRework"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/production-orders/{id}/variance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ExtendedController_productionCostVariance"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/manufacturing-overheads": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ExtendedController_listManufacturingOverheads"];
        put?: never;
        post: operations["ExtendedController_createManufacturingOverhead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/manufacturing-overheads/{id}/allocate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ExtendedController_allocateManufacturingOverhead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/contracts/{id}/changes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ExtendedController_listContractChanges"];
        put?: never;
        post: operations["ExtendedController_addContractChange"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/budgets/{id}/occupations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ExtendedController_listBudgetOccupations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/budgets/{id}/occupy": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ExtendedController_occupyBudget"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/budgets/occupations/{id}/release": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ExtendedController_releaseBudgetOccupation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/projects/{id}/settlement": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ExtendedController_projectSettlement"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/{entity}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ExtendedController_list"];
        put?: never;
        post: operations["ExtendedController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/{entity}/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["ExtendedController_update"];
        trace?: never;
    };
    "/api/v1/crm/leads/{id}/convert": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CrmController_convertLead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/alerts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AlertsController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/orders/{id}/returns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SalesReturnController_list"];
        put?: never;
        post: operations["SalesReturnController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/orders/{id}/returns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PurchaseReturnController_list"];
        put?: never;
        post: operations["PurchaseReturnController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/funds/accounts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FundsController_listAccounts"];
        put?: never;
        post: operations["FundsController_createAccount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/funds/accounts/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["FundsController_updateAccount"];
        trace?: never;
    };
    "/api/v1/funds/transfers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FundsController_listTransfers"];
        put?: never;
        post: operations["FundsController_createTransfer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/funds/statement": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FundsController_listStatement"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/funds/statement/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["FundsController_importStatement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/funds/statement/{id}/match": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["FundsController_matchStatement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/funds/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FundsController_getSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/funds/exchange-rates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FundsController_listRates"];
        put?: never;
        post: operations["FundsController_upsertRate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/manufacturing/mrp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PlanningController_mrp"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/portal/tokens": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalTokensController_list"];
        put?: never;
        post: operations["PortalTokensController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/portal/tokens/{id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PortalTokensController_revoke"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/portal/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalPublicController_overview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/portal/{token}/purchase-orders/{orderId}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PortalPublicController_confirmOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/portal/{token}/statement/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PortalPublicController_confirmStatement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/portal/{token}/feedback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PortalPublicController_feedback"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/data/overview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DataController_overview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/data/export/{entity}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DataController_exportEntity"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/data/sources": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DataController_listSources"];
        put?: never;
        post: operations["DataController_createSource"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/data/sources/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["DataController_updateSource"];
        trace?: never;
    };
    "/api/v1/data/sources/{id}/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DataController_testSource"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/data/sources/{id}/sync": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DataController_syncSource"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/data/sources/{id}/runs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DataController_listRuns"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/print/templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PrintController_listTemplates"];
        put?: never;
        post: operations["PrintController_createTemplate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/print/templates/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["PrintController_deleteTemplate"];
        options?: never;
        head?: never;
        patch: operations["PrintController_updateTemplate"];
        trace?: never;
    };
    "/api/v1/print/render/{entity}/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PrintController_render"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/print/records": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PrintController_recordPrint"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attachments/overview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AttachmentController_overview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attachments/all": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AttachmentController_listAll"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attachments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AttachmentController_list"];
        put?: never;
        post: operations["AttachmentController_upload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attachments/{id}/download": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AttachmentController_download"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attachments/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["AttachmentController_remove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scheduler/jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SchedulerController_listJobs"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scheduler/jobs/{id}/runs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SchedulerController_listRuns"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scheduler/jobs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["SchedulerController_updateJob"];
        trace?: never;
    };
    "/api/v1/scheduler/jobs/{id}/run": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SchedulerController_run"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/subscriptions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SubscriptionController_list"];
        put?: never;
        post: operations["SubscriptionController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/subscriptions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["SubscriptionController_remove"];
        options?: never;
        head?: never;
        patch: operations["SubscriptionController_update"];
        trace?: never;
    };
    "/api/v1/reports/subscriptions/{id}/run": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SubscriptionController_run"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/automation/rules": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AutomationController_listRules"];
        put?: never;
        post: operations["AutomationController_createRule"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/automation/rules/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["AutomationController_deleteRule"];
        options?: never;
        head?: never;
        patch: operations["AutomationController_updateRule"];
        trace?: never;
    };
    "/api/v1/automation/runs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AutomationController_listRuns"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/automation/replenish/policies": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AutomationController_listPolicies"];
        put?: never;
        post: operations["AutomationController_createPolicy"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/automation/replenish/policies/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["AutomationController_deletePolicy"];
        options?: never;
        head?: never;
        patch: operations["AutomationController_updatePolicy"];
        trace?: never;
    };
    "/api/v1/automation/replenish/run": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AutomationController_runReplenish"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["InsightsController_search"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/briefing": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["InsightsController_briefing"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/bi/overview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["BiController_overview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/custom-fields/definitions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CustomFieldController_listDefinitions"];
        put?: never;
        post: operations["CustomFieldController_createDefinition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/custom-fields/definitions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["CustomFieldController_deleteDefinition"];
        options?: never;
        head?: never;
        patch: operations["CustomFieldController_updateDefinition"];
        trace?: never;
    };
    "/api/v1/custom-fields/values": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CustomFieldController_getValues"];
        put?: never;
        post: operations["CustomFieldController_setValues"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/backup/list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["BackupController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/backup/create": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["BackupController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/backup/{id}/download": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["BackupController_download"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/backup/{id}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["BackupController_restore"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/backup/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["BackupController_remove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/integrations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["IntegrationController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/integrations/{provider}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["IntegrationController_reset"];
        options?: never;
        head?: never;
        patch: operations["IntegrationController_update"];
        trace?: never;
    };
    "/api/v1/integrations/{provider}/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["IntegrationController_test"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/currency-summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapFinanceController_currencySummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/auxiliary-balance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapFinanceController_auxiliaryBalance"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapFinanceController_settings"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["GapFinanceController_updateSettings"];
        trace?: never;
    };
    "/api/v1/finance/settlements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapFinanceController_settlements"];
        put?: never;
        post: operations["GapFinanceController_createSettlement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/settlements/{id}/reverse": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GapFinanceController_reverseSettlement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/advances": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapFinanceController_advances"];
        put?: never;
        post: operations["GapFinanceController_createAdvance"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance/advances/{id}/apply": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GapFinanceController_applyAdvance"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tax/codes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapTaxController_codes"];
        put?: never;
        post: operations["GapTaxController_createCode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tax/codes/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["GapTaxController_updateCode"];
        trace?: never;
    };
    "/api/v1/tax/calc": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapTaxController_calc"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tax/filings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapTaxController_filings"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tax/filings/generate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GapTaxController_generate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tax/filings/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GapTaxController_file"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/funds/fund-plans": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapFundsController_plans"];
        put?: never;
        post: operations["GapFundsController_createPlan"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/funds/fund-plans/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["GapFundsController_updatePlan"];
        trace?: never;
    };
    "/api/v1/funds/cash-forecast": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapFundsController_cashForecast"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/funds/payment-batches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapFundsController_batches"];
        put?: never;
        post: operations["GapFundsController_createBatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/funds/payment-batches/{id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GapFundsController_submitBatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/funds/payment-batches/{id}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GapFundsController_confirmBatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/inquiries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapPurchaseController_inquiries"];
        put?: never;
        post: operations["GapPurchaseController_createInquiry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/inquiries/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapPurchaseController_inquiry"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/inquiries/{id}/quotes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GapPurchaseController_addQuote"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/quotes/{id}/select": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GapPurchaseController_selectQuote"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/supplier-evaluations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapPurchaseController_evaluations"];
        put?: never;
        post: operations["GapPurchaseController_createEvaluation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchase/orders/{id}/revisions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapPurchaseController_revisions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/manufacturing/work-centers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapManufacturingController_workCenters"];
        put?: never;
        post: operations["GapManufacturingController_createWorkCenter"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/manufacturing/work-centers/{id}/calendar": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapManufacturingController_calendar"];
        put?: never;
        post: operations["GapManufacturingController_setCalendar"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/manufacturing/routings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapManufacturingController_routings"];
        put?: never;
        post: operations["GapManufacturingController_createRouting"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/manufacturing/routings/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapManufacturingController_routing"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/manufacturing/routings/{id}/operations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GapManufacturingController_addOperation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/manufacturing/production-reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapManufacturingController_productionReports"];
        put?: never;
        post: operations["GapManufacturingController_createProductionReport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/locations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapInventoryController_locations"];
        put?: never;
        post: operations["GapInventoryController_createLocation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/serials": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapInventoryController_serials"];
        put?: never;
        post: operations["GapInventoryController_createSerial"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/inventory/serials/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["GapInventoryController_updateSerial"];
        trace?: never;
    };
    "/api/v1/sales/price-lists": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapSalesController_priceLists"];
        put?: never;
        post: operations["GapSalesController_createPriceList"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/price-lists/{id}/items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GapSalesController_addPriceItem"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/price-lookup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapSalesController_priceLookup"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/discount-policies": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapSalesController_discountPolicies"];
        put?: never;
        post: operations["GapSalesController_createDiscountPolicy"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/orders/{id}/margin-evaluate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GapSalesController_marginEvaluate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/orders/{id}/margin-approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GapSalesController_marginApprove"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/asset-transfers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapExtendedController_assetTransfers"];
        put?: never;
        post: operations["GapExtendedController_createAssetTransfer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/asset-counts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapExtendedController_assetCounts"];
        put?: never;
        post: operations["GapExtendedController_createAssetCount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/asset-repairs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapExtendedController_assetRepairs"];
        put?: never;
        post: operations["GapExtendedController_createAssetRepair"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/shift-schedules": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapExtendedController_shiftSchedules"];
        put?: never;
        post: operations["GapExtendedController_createShiftSchedule"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/leave-requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapExtendedController_leaveRequests"];
        put?: never;
        post: operations["GapExtendedController_createLeaveRequest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/project-milestones": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapExtendedController_milestones"];
        put?: never;
        post: operations["GapExtendedController_createMilestone"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/project-timesheets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapExtendedController_timesheets"];
        put?: never;
        post: operations["GapExtendedController_createTimesheet"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/retail-promotions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapExtendedController_promotions"];
        put?: never;
        post: operations["GapExtendedController_createPromotion"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/ecommerce-reconciliations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapExtendedController_reconciliations"];
        put?: never;
        post: operations["GapExtendedController_createReconciliation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extended/portal-asns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapExtendedController_portalAsns"];
        put?: never;
        post: operations["GapExtendedController_createPortalAsn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/api-tokens": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapPlatformController_apiTokens"];
        put?: never;
        post: operations["GapPlatformController_createApiToken"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/api-tokens/{id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GapPlatformController_revokeApiToken"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/sso-configs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapPlatformController_ssoConfigs"];
        put?: never;
        post: operations["GapPlatformController_createSsoConfig"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/platform/sso-configs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["GapPlatformController_updateSsoConfig"];
        trace?: never;
    };
    "/api/v1/platform/roles/{id}/scope": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GapPlatformController_roleScope"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["GapPlatformController_updateRoleScope"];
        trace?: never;
    };
    "/api/v1/finance-depth/fx-revaluation/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_previewFx"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/fx-revaluation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_listFx"];
        put?: never;
        post: operations["FinanceDepthController_createFx"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/translated-trial-balance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_translatedTrialBalance"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/budgets/{id}/lines": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_budgetLines"];
        put: operations["FinanceDepthController_saveBudgetLines"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/budgets/{id}/adjustments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_budgetAdjustments"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/budgets/{id}/adjust": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["FinanceDepthController_adjustBudget"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/budgets/execution": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_budgetExecution"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/receivables/aging": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_aging"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/bad-debt-provisions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_listProvisions"];
        put?: never;
        post: operations["FinanceDepthController_createProvision"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/collection-tasks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_listCollectionTasks"];
        put?: never;
        post: operations["FinanceDepthController_createCollectionTask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/collection-tasks/{id}/records": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["FinanceDepthController_addCollectionRecord"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/standard-costs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_listStandardCosts"];
        put?: never;
        post: operations["FinanceDepthController_upsertStandardCost"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/cost-variance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_costVariance"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/cost-centers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_costCenters"];
        put?: never;
        post: operations["FinanceDepthController_createCostCenter"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/profit-centers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_profitCenters"];
        put?: never;
        post: operations["FinanceDepthController_createProfitCenter"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/accounts/{id}/centers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["FinanceDepthController_assignAccountCenters"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/responsibility-report": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_responsibilityReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/income-tax-suggestions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_taxSuggestions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/income-tax-settlements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_listIncomeTax"];
        put?: never;
        post: operations["FinanceDepthController_createIncomeTax"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/input-tax-transfers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_listInputTaxTransfers"];
        put?: never;
        post: operations["FinanceDepthController_createInputTaxTransfer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/tax-surcharges": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_listTaxSurcharges"];
        put?: never;
        post: operations["FinanceDepthController_calculateTaxSurcharge"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/reports/equity-changes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_equityChanges"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/finance-depth/reports/indirect-cash-flow": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FinanceDepthController_indirectCashFlow"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: never;
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    AuditController_listEvents: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            userId: string | null;
                            userName: string | null;
                            action: string;
                            resourceType: string;
                            resourceId: string | null;
                            payload: {
                                [key: string]: unknown;
                            } | null;
                            requestId: string | null;
                            /** Format: date-time */
                            occurredAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AuditController_changes: {
        parameters: {
            query?: {
                entityType?: string;
                entityId?: string;
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            entityType: string;
                            /** Format: uuid */
                            entityId: string;
                            entityNo: string | null;
                            field: string;
                            fieldLabel: string | null;
                            oldValue: string | null;
                            newValue: string | null;
                            changedBy: string | null;
                            changedByName: string | null;
                            /** Format: date-time */
                            changedAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    NotificationController_list: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            /** Format: uuid */
                            userId: string;
                            type: string;
                            title: string;
                            content: string | null;
                            link: string | null;
                            readAt: string | null;
                            /** Format: date-time */
                            createdAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    NotificationController_unreadCount: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        count: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    NotificationController_markAllRead: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    NotificationController_markRead: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    NotificationChannelController_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        channelType: string;
                        webhookUrl: string;
                        enabled: boolean;
                        hasSecret: boolean;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    } | null;
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    NotificationChannelController_upsert: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    channelType: "WECOM" | "DINGTALK" | "GENERIC";
                    /** Format: uri */
                    webhookUrl: string;
                    secret?: string;
                    /** @default true */
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        channelType: string;
                        webhookUrl: string;
                        enabled: boolean;
                        hasSecret: boolean;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    NotificationChannelController_test: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        ok: boolean;
                        error?: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    OutboxController_subscriptions: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            name: string;
                            eventPattern: string;
                            targetUrl: string;
                            enabled: boolean;
                            hasSecret: boolean;
                            /** Format: date-time */
                            createdAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    OutboxController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                    /** @default * */
                    eventPattern?: string;
                    /** Format: uri */
                    targetUrl: string;
                    secret?: string;
                    /** @default true */
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        eventPattern: string;
                        targetUrl: string;
                        enabled: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    OutboxController_remove: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    OutboxController_update: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string;
                    eventPattern?: string;
                    /** Format: uri */
                    targetUrl?: string;
                    secret?: string;
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    OutboxController_deliveries: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            /** Format: uuid */
                            eventId: string;
                            /** Format: uuid */
                            subscriptionId: string;
                            status: string;
                            attempts: number;
                            nextAttemptAt: string | null;
                            lastError: string | null;
                            lastStatus: number | null;
                            deliveredAt: string | null;
                            /** Format: date-time */
                            createdAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    HealthController_check: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        status: string;
                        driver: string;
                        /** Format: date-time */
                        time: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    MetricsController_metrics: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        uptimeSeconds: number;
                        /** Format: date-time */
                        startedAt: string;
                        node: string;
                        memory: {
                            rss: number;
                            heapUsed: number;
                            heapTotal: number;
                            external: number;
                        };
                        requests: {
                            total: number;
                            errors: number;
                            byRoute: {
                                method: string;
                                route: string;
                                statusClass: string;
                                count: number;
                                errorCount: number;
                                totalDurationMs: number;
                                maxDurationMs: number;
                            }[];
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AuthController_login: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    loginName: string;
                    password: string;
                    totp?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AuthController_logout: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AuthController_me: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        user: {
                            /** Format: uuid */
                            userId: string;
                            loginName: string;
                            displayName: string;
                            /** Format: uuid */
                            tenantId: string;
                            tenantName: string;
                            /** Format: uuid */
                            legalEntityId: string | null;
                            legalEntityName: string | null;
                            legalEntityIds?: string[];
                            roles: string[];
                            permissions: string[];
                            /** Format: uuid */
                            orgUnitId?: string | null;
                            mustChangePassword?: boolean;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AuthController_switchLegalEntity: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    legalEntityId: string | null;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        user: {
                            /** Format: uuid */
                            userId: string;
                            loginName: string;
                            displayName: string;
                            /** Format: uuid */
                            tenantId: string;
                            tenantName: string;
                            /** Format: uuid */
                            legalEntityId: string | null;
                            legalEntityName: string | null;
                            legalEntityIds?: string[];
                            roles: string[];
                            permissions: string[];
                            /** Format: uuid */
                            orgUnitId?: string | null;
                            mustChangePassword?: boolean;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AuthController_changePassword: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    currentPassword: string;
                    newPassword: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AuthController_mfaStatus: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        enabled: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AuthController_mfaSetup: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        secret: string;
                        otpauthUrl: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AuthController_mfaEnable: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    code: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        enabled: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AuthController_mfaDisable: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    code: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        enabled: false;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IdentityAdminController_listUsers: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            loginName: string;
                            displayName: string;
                            accountStatus: string;
                            email: string | null;
                            lastLoginAt: string | null;
                            orgUnitId: string | null;
                            orgUnitName: string | null;
                            defaultLegalEntityId: string | null;
                            defaultLegalEntityName: string | null;
                            legalEntityIds: string[];
                            roles: {
                                /** Format: uuid */
                                id: string;
                                code: string;
                                name: string;
                            }[];
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IdentityAdminController_createUser: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    loginName: string;
                    displayName: string;
                    email?: (unknown | string) | "";
                    password: string;
                    /** @default [] */
                    roleIds?: string[];
                    /** Format: uuid */
                    orgUnitId?: string | null;
                    /** Format: uuid */
                    defaultLegalEntityId?: string | null;
                    legalEntityIds?: string[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        loginName: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IdentityAdminController_updateUser: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    displayName?: string;
                    /** @enum {string} */
                    accountStatus?: "ACTIVE" | "DISABLED";
                    roleIds?: string[];
                    /** Format: uuid */
                    orgUnitId?: string | null;
                    /** Format: uuid */
                    defaultLegalEntityId?: string | null;
                    legalEntityIds?: string[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IdentityAdminController_resetUserPassword: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    newPassword: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IdentityAdminController_listRoles: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        roleName: string;
                        roleCode: string;
                        scopeType: string;
                        permissionCount: number;
                        userCount: number;
                        isSystem: boolean;
                    }[];
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IdentityAdminController_createRole: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    roleCode: string;
                    roleName: string;
                    /** @enum {string} */
                    scopeType?: "ALL" | "DEPT_AND_SUB" | "DEPT" | "SELF";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        roleCode: string;
                        roleName: string;
                        scopeType: string;
                        isSystem: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IdentityAdminController_listPermissions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        permissionCode: string;
                        permissionName: string;
                        moduleCode: string;
                    }[];
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IdentityAdminController_getRolePermissions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        role: {
                            /** Format: uuid */
                            id: string;
                            roleCode: string;
                            roleName: string;
                            isSystem: boolean;
                        };
                        permissionIds: string[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IdentityAdminController_setRolePermissions: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    permissionIds: string[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                        permissionCount: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IdentityAdminController_deleteRole: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IdentityAdminController_updateRole: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    roleName?: string;
                    /** @enum {string} */
                    scopeType?: "ALL" | "DEPT_AND_SUB" | "DEPT" | "SELF";
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        roleCode: string;
                        roleName: string;
                        scopeType: string;
                        isSystem: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SsoController_providers: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SsoController_configs: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SsoController_saveSecret: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    clientSecret: string | null;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SsoController_start: {
        parameters: {
            query?: {
                providerId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SsoController_callback: {
        parameters: {
            query?: {
                code?: string;
                state?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SsoController_samlAcs: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    SAMLResponse: string;
                    RelayState: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    OrganizationController_listLegalEntities: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        /** Format: uuid */
                        tenantId: string;
                        entityCode: string;
                        entityName: string;
                        baseCurrency: string;
                        countryCode: string;
                    }[];
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    OrganizationController_createLegalEntity: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    entityCode: string;
                    entityName: string;
                    /** @default CNY */
                    baseCurrency?: string;
                    /** @default CN */
                    countryCode?: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        /** Format: uuid */
                        tenantId: string;
                        entityCode: string;
                        entityName: string;
                        baseCurrency: string;
                        countryCode: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    OrganizationController_listAccessibleLegalEntities: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        currentLegalEntityId: string | null;
                        defaultLegalEntityId: string | null;
                        items: {
                            id: string | null;
                            entityCode: string;
                            entityName: string;
                            baseCurrency: string | null;
                            shared: boolean;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    OrganizationController_updateLegalEntity: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    entityName?: string;
                    baseCurrency?: string;
                    countryCode?: string;
                    /** @enum {string} */
                    status?: "ACTIVE" | "DISABLED";
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        /** Format: uuid */
                        tenantId: string;
                        entityCode: string;
                        entityName: string;
                        baseCurrency: string;
                        countryCode: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    OrganizationController_listUnits: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            orgCode: string;
                            orgName: string;
                            /** @enum {string} */
                            orgType: "HQ" | "DEPARTMENT" | "BRANCH" | "FACTORY" | "STORE";
                            parentId: string | null;
                            legalEntityId: string | null;
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            /** Format: uuid */
                            tenantId: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    OrganizationController_createUnit: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    orgCode: string;
                    orgName: string;
                    /** @enum {string} */
                    orgType: "HQ" | "DEPARTMENT" | "BRANCH" | "FACTORY" | "STORE";
                    /** Format: uuid */
                    parentId?: string | null;
                    /** Format: uuid */
                    legalEntityId?: string | null;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        orgCode: string;
                        orgName: string;
                        /** @enum {string} */
                        orgType: "HQ" | "DEPARTMENT" | "BRANCH" | "FACTORY" | "STORE";
                        parentId: string | null;
                        legalEntityId: string | null;
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        /** Format: uuid */
                        tenantId: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    OrganizationController_updateUnit: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    orgCode?: string;
                    orgName?: string;
                    /** @enum {string} */
                    orgType?: "HQ" | "DEPARTMENT" | "BRANCH" | "FACTORY" | "STORE";
                    /** Format: uuid */
                    parentId?: string | null;
                    /** Format: uuid */
                    legalEntityId?: string | null;
                    /** @enum {string} */
                    status?: "ACTIVE" | "DISABLED";
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        orgCode: string;
                        orgName: string;
                        /** @enum {string} */
                        orgType: "HQ" | "DEPARTMENT" | "BRANCH" | "FACTORY" | "STORE";
                        parentId: string | null;
                        legalEntityId: string | null;
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        /** Format: uuid */
                        tenantId: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_getMySummary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        pendingTaskCount: number;
                        delegatedTaskCount: number;
                        myInstanceTotal: number;
                        myInstanceRunning: number;
                        myInstanceApproved: number;
                        myInstanceRejected: number;
                        myInstanceWithdrawn: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_listDefinitions: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            /** Format: uuid */
                            tenantId: string;
                            definitionCode: string;
                            definitionName: string;
                            businessType: string;
                            description: string | null;
                            createdBy: string | null;
                            latestVersionNo: number | null;
                            latestVersionStatus: string | null;
                            publishedVersionNo: number | null;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_createDefinition: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    definitionCode: string;
                    definitionName: string;
                    businessType: string;
                    description?: string;
                    nodes: {
                        key: string;
                        name: string;
                        /** @enum {string} */
                        type: "APPROVAL" | "CC";
                        /** @enum {string} */
                        mode?: "ANY" | "ALL";
                        assigneeIds: string[];
                        condition?: {
                            field: string;
                            /** @enum {string} */
                            op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "contains";
                            value: string | number | boolean | (string | number)[];
                        };
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        /** Format: uuid */
                        tenantId: string;
                        definitionCode: string;
                        definitionName: string;
                        businessType: string;
                        description: string | null;
                        createdBy: string | null;
                        versions: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: uuid */
                            definitionId: string;
                            versionNo: number;
                            status: string;
                            nodes: {
                                key: string;
                                name: string;
                                /** @enum {string} */
                                type: "APPROVAL" | "CC";
                                /** @enum {string} */
                                mode?: "ANY" | "ALL";
                                assigneeIds: string[];
                                condition?: {
                                    field: string;
                                    /** @enum {string} */
                                    op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "contains";
                                    value: string | number | boolean | (string | number)[];
                                };
                            }[];
                            publishedAt: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_getDefinition: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        /** Format: uuid */
                        tenantId: string;
                        definitionCode: string;
                        definitionName: string;
                        businessType: string;
                        description: string | null;
                        createdBy: string | null;
                        versions: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: uuid */
                            definitionId: string;
                            versionNo: number;
                            status: string;
                            nodes: {
                                key: string;
                                name: string;
                                /** @enum {string} */
                                type: "APPROVAL" | "CC";
                                /** @enum {string} */
                                mode?: "ANY" | "ALL";
                                assigneeIds: string[];
                                condition?: {
                                    field: string;
                                    /** @enum {string} */
                                    op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "contains";
                                    value: string | number | boolean | (string | number)[];
                                };
                            }[];
                            publishedAt: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_updateDefinition: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    definitionName?: string;
                    description?: string;
                    nodes?: {
                        key: string;
                        name: string;
                        /** @enum {string} */
                        type: "APPROVAL" | "CC";
                        /** @enum {string} */
                        mode?: "ANY" | "ALL";
                        assigneeIds: string[];
                        condition?: {
                            field: string;
                            /** @enum {string} */
                            op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "contains";
                            value: string | number | boolean | (string | number)[];
                        };
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        /** Format: uuid */
                        tenantId: string;
                        definitionCode: string;
                        definitionName: string;
                        businessType: string;
                        description: string | null;
                        createdBy: string | null;
                        versions: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: uuid */
                            definitionId: string;
                            versionNo: number;
                            status: string;
                            nodes: {
                                key: string;
                                name: string;
                                /** @enum {string} */
                                type: "APPROVAL" | "CC";
                                /** @enum {string} */
                                mode?: "ANY" | "ALL";
                                assigneeIds: string[];
                                condition?: {
                                    field: string;
                                    /** @enum {string} */
                                    op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "contains";
                                    value: string | number | boolean | (string | number)[];
                                };
                            }[];
                            publishedAt: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_publishDefinition: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        /** Format: uuid */
                        tenantId: string;
                        definitionCode: string;
                        definitionName: string;
                        businessType: string;
                        description: string | null;
                        createdBy: string | null;
                        version: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: uuid */
                            definitionId: string;
                            versionNo: number;
                            status: string;
                            nodes: {
                                key: string;
                                name: string;
                                /** @enum {string} */
                                type: "APPROVAL" | "CC";
                                /** @enum {string} */
                                mode?: "ANY" | "ALL";
                                assigneeIds: string[];
                                condition?: {
                                    field: string;
                                    /** @enum {string} */
                                    op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "contains";
                                    value: string | number | boolean | (string | number)[];
                                };
                            }[];
                            publishedAt: string | null;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_listMyInstances: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                status?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            /** Format: uuid */
                            definitionId: string;
                            /** Format: uuid */
                            definitionVersionId: string;
                            title: string;
                            businessType: string;
                            businessId: string | null;
                            businessNo: string | null;
                            /** Format: uuid */
                            initiatorId: string;
                            initiatorName: string | null;
                            /** Format: date-time */
                            startedAt: string;
                            completedAt: string | null;
                            currentNodeKey: string | null;
                            currentNodeName: string | null;
                            currentStepNo: number;
                            variables: {
                                [key: string]: unknown;
                            };
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_listInstances: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                status?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            /** Format: uuid */
                            definitionId: string;
                            /** Format: uuid */
                            definitionVersionId: string;
                            title: string;
                            businessType: string;
                            businessId: string | null;
                            businessNo: string | null;
                            /** Format: uuid */
                            initiatorId: string;
                            initiatorName: string | null;
                            /** Format: date-time */
                            startedAt: string;
                            completedAt: string | null;
                            currentNodeKey: string | null;
                            currentNodeName: string | null;
                            currentStepNo: number;
                            variables: {
                                [key: string]: unknown;
                            };
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_submitInstance: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    definitionId: string;
                    title: string;
                    businessId?: string;
                    businessNo?: string;
                    variables?: {
                        [key: string]: unknown;
                    };
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        instance: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            /** Format: uuid */
                            definitionId: string;
                            /** Format: uuid */
                            definitionVersionId: string;
                            title: string;
                            businessType: string;
                            businessId: string | null;
                            businessNo: string | null;
                            /** Format: uuid */
                            initiatorId: string;
                            initiatorName: string | null;
                            /** Format: date-time */
                            startedAt: string;
                            completedAt: string | null;
                            currentNodeKey: string | null;
                            currentNodeName: string | null;
                            currentStepNo: number;
                            variables: {
                                [key: string]: unknown;
                            };
                        };
                        nodes: {
                            key: string;
                            name: string;
                            /** @enum {string} */
                            type: "APPROVAL" | "CC";
                            /** @enum {string} */
                            mode?: "ANY" | "ALL";
                            assigneeIds: string[];
                            condition?: {
                                field: string;
                                /** @enum {string} */
                                op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "contains";
                                value: string | number | boolean | (string | number)[];
                            };
                        }[];
                        versionNo: number | null;
                        tasks: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: uuid */
                            instanceId: string;
                            nodeKey: string;
                            nodeName: string;
                            stepNo: number;
                            status: string;
                            /** Format: uuid */
                            assigneeId: string;
                            assigneeName: string | null;
                            comment: string | null;
                            actedAt: string | null;
                        }[];
                        actions: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            taskId: string | null;
                            /** Format: uuid */
                            actorId: string;
                            actorName: string | null;
                            action: string;
                            comment: string | null;
                        }[];
                        ccRecords: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            nodeKey: string | null;
                            /** Format: uuid */
                            userId: string;
                            userName: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_getInstanceDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        instance: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            /** Format: uuid */
                            definitionId: string;
                            /** Format: uuid */
                            definitionVersionId: string;
                            title: string;
                            businessType: string;
                            businessId: string | null;
                            businessNo: string | null;
                            /** Format: uuid */
                            initiatorId: string;
                            initiatorName: string | null;
                            /** Format: date-time */
                            startedAt: string;
                            completedAt: string | null;
                            currentNodeKey: string | null;
                            currentNodeName: string | null;
                            currentStepNo: number;
                            variables: {
                                [key: string]: unknown;
                            };
                        };
                        nodes: {
                            key: string;
                            name: string;
                            /** @enum {string} */
                            type: "APPROVAL" | "CC";
                            /** @enum {string} */
                            mode?: "ANY" | "ALL";
                            assigneeIds: string[];
                            condition?: {
                                field: string;
                                /** @enum {string} */
                                op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "contains";
                                value: string | number | boolean | (string | number)[];
                            };
                        }[];
                        versionNo: number | null;
                        tasks: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: uuid */
                            instanceId: string;
                            nodeKey: string;
                            nodeName: string;
                            stepNo: number;
                            status: string;
                            /** Format: uuid */
                            assigneeId: string;
                            assigneeName: string | null;
                            comment: string | null;
                            actedAt: string | null;
                        }[];
                        actions: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            taskId: string | null;
                            /** Format: uuid */
                            actorId: string;
                            actorName: string | null;
                            action: string;
                            comment: string | null;
                        }[];
                        ccRecords: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            nodeKey: string | null;
                            /** Format: uuid */
                            userId: string;
                            userName: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_withdrawInstance: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    comment?: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        instance: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            /** Format: uuid */
                            definitionId: string;
                            /** Format: uuid */
                            definitionVersionId: string;
                            title: string;
                            businessType: string;
                            businessId: string | null;
                            businessNo: string | null;
                            /** Format: uuid */
                            initiatorId: string;
                            initiatorName: string | null;
                            /** Format: date-time */
                            startedAt: string;
                            completedAt: string | null;
                            currentNodeKey: string | null;
                            currentNodeName: string | null;
                            currentStepNo: number;
                            variables: {
                                [key: string]: unknown;
                            };
                        };
                        nodes: {
                            key: string;
                            name: string;
                            /** @enum {string} */
                            type: "APPROVAL" | "CC";
                            /** @enum {string} */
                            mode?: "ANY" | "ALL";
                            assigneeIds: string[];
                            condition?: {
                                field: string;
                                /** @enum {string} */
                                op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "contains";
                                value: string | number | boolean | (string | number)[];
                            };
                        }[];
                        versionNo: number | null;
                        tasks: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: uuid */
                            instanceId: string;
                            nodeKey: string;
                            nodeName: string;
                            stepNo: number;
                            status: string;
                            /** Format: uuid */
                            assigneeId: string;
                            assigneeName: string | null;
                            comment: string | null;
                            actedAt: string | null;
                        }[];
                        actions: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            taskId: string | null;
                            /** Format: uuid */
                            actorId: string;
                            actorName: string | null;
                            action: string;
                            comment: string | null;
                        }[];
                        ccRecords: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            nodeKey: string | null;
                            /** Format: uuid */
                            userId: string;
                            userName: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_listMyTasks: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                status?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: uuid */
                            instanceId: string;
                            nodeKey: string;
                            nodeName: string;
                            stepNo: number;
                            status: string;
                            /** Format: uuid */
                            assigneeId: string;
                            assigneeName: string | null;
                            delegatedFrom: string | null;
                            delegatedFromName: string | null;
                            instance: {
                                /** Format: uuid */
                                id: string;
                                title: string;
                                businessType: string;
                                businessNo: string | null;
                                status: string;
                                /** Format: uuid */
                                initiatorId: string;
                                initiatorName: string | null;
                                /** Format: date-time */
                                createdAt: string;
                            };
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_batchApprove: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    taskIds: string[];
                    comment?: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        succeeded: number;
                        failed: number;
                        items: {
                            /** Format: uuid */
                            taskId: string;
                            ok: boolean;
                            businessNo: string | null;
                            message: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_approveTask: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    comment?: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        instance: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            /** Format: uuid */
                            definitionId: string;
                            /** Format: uuid */
                            definitionVersionId: string;
                            title: string;
                            businessType: string;
                            businessId: string | null;
                            businessNo: string | null;
                            /** Format: uuid */
                            initiatorId: string;
                            initiatorName: string | null;
                            /** Format: date-time */
                            startedAt: string;
                            completedAt: string | null;
                            currentNodeKey: string | null;
                            currentNodeName: string | null;
                            currentStepNo: number;
                            variables: {
                                [key: string]: unknown;
                            };
                        };
                        nodes: {
                            key: string;
                            name: string;
                            /** @enum {string} */
                            type: "APPROVAL" | "CC";
                            /** @enum {string} */
                            mode?: "ANY" | "ALL";
                            assigneeIds: string[];
                            condition?: {
                                field: string;
                                /** @enum {string} */
                                op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "contains";
                                value: string | number | boolean | (string | number)[];
                            };
                        }[];
                        versionNo: number | null;
                        tasks: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: uuid */
                            instanceId: string;
                            nodeKey: string;
                            nodeName: string;
                            stepNo: number;
                            status: string;
                            /** Format: uuid */
                            assigneeId: string;
                            assigneeName: string | null;
                            comment: string | null;
                            actedAt: string | null;
                        }[];
                        actions: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            taskId: string | null;
                            /** Format: uuid */
                            actorId: string;
                            actorName: string | null;
                            action: string;
                            comment: string | null;
                        }[];
                        ccRecords: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            nodeKey: string | null;
                            /** Format: uuid */
                            userId: string;
                            userName: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_rejectTask: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    comment?: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        instance: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            /** Format: uuid */
                            definitionId: string;
                            /** Format: uuid */
                            definitionVersionId: string;
                            title: string;
                            businessType: string;
                            businessId: string | null;
                            businessNo: string | null;
                            /** Format: uuid */
                            initiatorId: string;
                            initiatorName: string | null;
                            /** Format: date-time */
                            startedAt: string;
                            completedAt: string | null;
                            currentNodeKey: string | null;
                            currentNodeName: string | null;
                            currentStepNo: number;
                            variables: {
                                [key: string]: unknown;
                            };
                        };
                        nodes: {
                            key: string;
                            name: string;
                            /** @enum {string} */
                            type: "APPROVAL" | "CC";
                            /** @enum {string} */
                            mode?: "ANY" | "ALL";
                            assigneeIds: string[];
                            condition?: {
                                field: string;
                                /** @enum {string} */
                                op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "contains";
                                value: string | number | boolean | (string | number)[];
                            };
                        }[];
                        versionNo: number | null;
                        tasks: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: uuid */
                            instanceId: string;
                            nodeKey: string;
                            nodeName: string;
                            stepNo: number;
                            status: string;
                            /** Format: uuid */
                            assigneeId: string;
                            assigneeName: string | null;
                            comment: string | null;
                            actedAt: string | null;
                        }[];
                        actions: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            taskId: string | null;
                            /** Format: uuid */
                            actorId: string;
                            actorName: string | null;
                            action: string;
                            comment: string | null;
                        }[];
                        ccRecords: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            nodeKey: string | null;
                            /** Format: uuid */
                            userId: string;
                            userName: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_listDelegations: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            /** Format: uuid */
                            delegatorId: string;
                            delegatorName: string | null;
                            /** Format: uuid */
                            delegateId: string;
                            delegateName: string | null;
                            /** Format: date-time */
                            startAt: string;
                            /** Format: date-time */
                            endAt: string;
                            status: string;
                            effective: boolean;
                            /** Format: date-time */
                            createdAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_createDelegation: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    delegateId: string;
                    /** Format: date-time */
                    startAt: string;
                    /** Format: date-time */
                    endAt: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        /** Format: uuid */
                        delegatorId: string;
                        delegatorName: string | null;
                        /** Format: uuid */
                        delegateId: string;
                        delegateName: string | null;
                        /** Format: date-time */
                        startAt: string;
                        /** Format: date-time */
                        endAt: string;
                        status: string;
                        effective: boolean;
                        /** Format: date-time */
                        createdAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_revokeDelegation: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        /** Format: uuid */
                        delegatorId: string;
                        delegatorName: string | null;
                        /** Format: uuid */
                        delegateId: string;
                        delegateName: string | null;
                        /** Format: date-time */
                        startAt: string;
                        /** Format: date-time */
                        endAt: string;
                        status: string;
                        effective: boolean;
                        /** Format: date-time */
                        createdAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    WorkflowController_runEscalations: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    timeoutHours?: number;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        escalated: number;
                        reminded: number;
                        skipped: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    MasterDataController_listCustomers: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            contactName: string | null;
                            contactPhone: string | null;
                            email: string | null;
                            address: string | null;
                            taxNo: string | null;
                            /** Format: uuid */
                            tenantId: string;
                            customerCode: string;
                            customerName: string;
                            customerType: string;
                            creditLimit: string;
                            currency: string;
                            customValues?: {
                                [key: string]: unknown;
                            };
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    MasterDataController_createCustomer: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    customerCode: string;
                    customerName: string;
                    /**
                     * @default ENTERPRISE
                     * @enum {string}
                     */
                    customerType?: "ENTERPRISE" | "INDIVIDUAL";
                    contactName?: (unknown | string) | "";
                    contactPhone?: (unknown | string) | "";
                    email?: (unknown | string) | "";
                    address?: (unknown | string) | "";
                    taxNo?: (unknown | string) | "";
                    creditLimit?: string;
                    currency?: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        contactName: string | null;
                        contactPhone: string | null;
                        email: string | null;
                        address: string | null;
                        taxNo: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        customerCode: string;
                        customerName: string;
                        customerType: string;
                        creditLimit: string;
                        currency: string;
                        customValues?: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    MasterDataController_updateCustomer: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    customerCode?: string;
                    customerName?: string;
                    /**
                     * @default ENTERPRISE
                     * @enum {string}
                     */
                    customerType?: "ENTERPRISE" | "INDIVIDUAL";
                    contactName?: (unknown | string) | "";
                    contactPhone?: (unknown | string) | "";
                    email?: (unknown | string) | "";
                    address?: (unknown | string) | "";
                    taxNo?: (unknown | string) | "";
                    creditLimit?: string;
                    currency?: string;
                    /** @enum {string} */
                    status?: "ACTIVE" | "DISABLED";
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        contactName: string | null;
                        contactPhone: string | null;
                        email: string | null;
                        address: string | null;
                        taxNo: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        customerCode: string;
                        customerName: string;
                        customerType: string;
                        creditLimit: string;
                        currency: string;
                        customValues?: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    MasterDataController_listSuppliers: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            contactName: string | null;
                            contactPhone: string | null;
                            email: string | null;
                            address: string | null;
                            taxNo: string | null;
                            /** Format: uuid */
                            tenantId: string;
                            supplierCode: string;
                            supplierName: string;
                            supplierType: string;
                            riskLevel: string;
                            bankName: string | null;
                            bankAccount: string | null;
                            customValues?: {
                                [key: string]: unknown;
                            };
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    MasterDataController_createSupplier: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    supplierCode: string;
                    supplierName: string;
                    /**
                     * @default ENTERPRISE
                     * @enum {string}
                     */
                    supplierType?: "ENTERPRISE" | "INDIVIDUAL";
                    contactName?: (unknown | string) | "";
                    contactPhone?: (unknown | string) | "";
                    email?: (unknown | string) | "";
                    address?: (unknown | string) | "";
                    taxNo?: (unknown | string) | "";
                    bankName?: (unknown | string) | "";
                    bankAccount?: (unknown | string) | "";
                    /** @enum {string} */
                    riskLevel?: "LOW" | "MEDIUM" | "HIGH";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        contactName: string | null;
                        contactPhone: string | null;
                        email: string | null;
                        address: string | null;
                        taxNo: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        supplierCode: string;
                        supplierName: string;
                        supplierType: string;
                        riskLevel: string;
                        bankName: string | null;
                        bankAccount: string | null;
                        customValues?: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    MasterDataController_updateSupplier: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    supplierCode?: string;
                    supplierName?: string;
                    /**
                     * @default ENTERPRISE
                     * @enum {string}
                     */
                    supplierType?: "ENTERPRISE" | "INDIVIDUAL";
                    contactName?: (unknown | string) | "";
                    contactPhone?: (unknown | string) | "";
                    email?: (unknown | string) | "";
                    address?: (unknown | string) | "";
                    taxNo?: (unknown | string) | "";
                    bankName?: (unknown | string) | "";
                    bankAccount?: (unknown | string) | "";
                    /** @enum {string} */
                    riskLevel?: "LOW" | "MEDIUM" | "HIGH";
                    /** @enum {string} */
                    status?: "ACTIVE" | "DISABLED";
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        contactName: string | null;
                        contactPhone: string | null;
                        email: string | null;
                        address: string | null;
                        taxNo: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        supplierCode: string;
                        supplierName: string;
                        supplierType: string;
                        riskLevel: string;
                        bankName: string | null;
                        bankAccount: string | null;
                        customValues?: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    MasterDataController_listMaterials: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            /** Format: uuid */
                            tenantId: string;
                            materialCode: string;
                            materialName: string;
                            materialType: string;
                            standardPrice: string;
                            category: string | null;
                            spec: string | null;
                            uomCode: string;
                            trackingType: string;
                            shelfLifeDays: number | null;
                            taxRate: string;
                            remark: string | null;
                            customValues?: {
                                [key: string]: unknown;
                            };
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    MasterDataController_createMaterial: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    materialCode: string;
                    materialName: string;
                    /**
                     * @default RAW
                     * @enum {string}
                     */
                    materialType?: "RAW" | "SEMI_FINISHED" | "FINISHED" | "SERVICE";
                    category?: (unknown | string) | "";
                    spec?: (unknown | string) | "";
                    uomCode?: string;
                    /** @enum {string} */
                    trackingType?: "NONE" | "BATCH" | "SERIAL";
                    shelfLifeDays?: number;
                    standardPrice?: string;
                    taxRate?: string;
                    leadTimeDays?: number;
                    safetyStock?: string;
                    minOrderQty?: string;
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        /** Format: uuid */
                        tenantId: string;
                        materialCode: string;
                        materialName: string;
                        materialType: string;
                        standardPrice: string;
                        category: string | null;
                        spec: string | null;
                        uomCode: string;
                        trackingType: string;
                        shelfLifeDays: number | null;
                        taxRate: string;
                        remark: string | null;
                        customValues?: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    MasterDataController_updateMaterial: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    materialCode?: string;
                    materialName?: string;
                    /**
                     * @default RAW
                     * @enum {string}
                     */
                    materialType?: "RAW" | "SEMI_FINISHED" | "FINISHED" | "SERVICE";
                    category?: (unknown | string) | "";
                    spec?: (unknown | string) | "";
                    uomCode?: string;
                    /** @enum {string} */
                    trackingType?: "NONE" | "BATCH" | "SERIAL";
                    shelfLifeDays?: number | null;
                    standardPrice?: string;
                    taxRate?: string;
                    leadTimeDays?: number;
                    safetyStock?: string;
                    minOrderQty?: string;
                    remark?: (unknown | string) | "";
                    /** @enum {string} */
                    status?: "ACTIVE" | "DISABLED";
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        /** Format: uuid */
                        tenantId: string;
                        materialCode: string;
                        materialName: string;
                        materialType: string;
                        standardPrice: string;
                        category: string | null;
                        spec: string | null;
                        uomCode: string;
                        trackingType: string;
                        shelfLifeDays: number | null;
                        taxRate: string;
                        remark: string | null;
                        customValues?: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    MasterDataController_importMasterData: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                kind: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    items: {
                        [key: string]: unknown;
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        total: number;
                        imported: number;
                        failed: number;
                        errors: {
                            index: number;
                            message: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SalesOrderController_listOrders: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                status?: string;
                sort?: string;
                order?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            documentNo: string;
                            businessDate: string;
                            currency: string;
                            totalAmount: string;
                            taxAmount: string;
                            workflowInstanceId: string | null;
                            /** Format: uuid */
                            customerId: string;
                            customerName: string | null;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SalesOrderController_createOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    customerId: string;
                    /** Format: date */
                    businessDate: string;
                    currency?: string;
                    remark?: (unknown | string) | "";
                    lines: {
                        /** Format: uuid */
                        materialId: string;
                        quantity: string;
                        unitPrice: string;
                        taxRate?: string;
                        remark?: (unknown | string) | "";
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        documentNo: string;
                        businessDate: string;
                        currency: string;
                        totalAmount: string;
                        taxAmount: string;
                        workflowInstanceId: string | null;
                        /** Format: uuid */
                        customerId: string;
                        customerName: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        version: number;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            spec: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SalesOrderController_getOrder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        documentNo: string;
                        businessDate: string;
                        currency: string;
                        totalAmount: string;
                        taxAmount: string;
                        workflowInstanceId: string | null;
                        /** Format: uuid */
                        customerId: string;
                        customerName: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        version: number;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            spec: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SalesOrderController_updateOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    customerId: string;
                    /** Format: date */
                    businessDate: string;
                    currency?: string;
                    remark?: (unknown | string) | "";
                    lines: {
                        /** Format: uuid */
                        materialId: string;
                        quantity: string;
                        unitPrice: string;
                        taxRate?: string;
                        remark?: (unknown | string) | "";
                    }[];
                    version: number;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        documentNo: string;
                        businessDate: string;
                        currency: string;
                        totalAmount: string;
                        taxAmount: string;
                        workflowInstanceId: string | null;
                        /** Format: uuid */
                        customerId: string;
                        customerName: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        version: number;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            spec: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SalesOrderController_batchAction: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    ids: string[];
                    /** @enum {string} */
                    action: "submit" | "cancel";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        total: number;
                        succeeded: number;
                        failed: number;
                        items: {
                            /** Format: uuid */
                            id: string;
                            ok: boolean;
                            documentNo?: string;
                            status?: string;
                            message?: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SalesOrderController_submitOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        documentNo: string;
                        businessDate: string;
                        currency: string;
                        totalAmount: string;
                        taxAmount: string;
                        workflowInstanceId: string | null;
                        /** Format: uuid */
                        customerId: string;
                        customerName: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        version: number;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            spec: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SalesOrderController_cancelOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        documentNo: string;
                        businessDate: string;
                        currency: string;
                        totalAmount: string;
                        taxAmount: string;
                        workflowInstanceId: string | null;
                        /** Format: uuid */
                        customerId: string;
                        customerName: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        version: number;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            spec: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SalesOrderController_completeOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        documentNo: string;
                        businessDate: string;
                        currency: string;
                        totalAmount: string;
                        taxAmount: string;
                        workflowInstanceId: string | null;
                        /** Format: uuid */
                        customerId: string;
                        customerName: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        version: number;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            spec: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    QuotationController_listQuotations: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                status?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            quotationNo: string;
                            /** Format: uuid */
                            customerId: string;
                            customerName: string | null;
                            businessDate: string;
                            validUntil: string | null;
                            currency: string;
                            status: string;
                            totalAmount: string;
                            taxAmount: string;
                            convertedOrderId: string | null;
                            version: number;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    QuotationController_createQuotation: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    customerId: string;
                    /** Format: date */
                    businessDate: string;
                    validUntil?: (unknown | string) | "";
                    currency?: string;
                    remark?: (unknown | string) | "";
                    lines: {
                        /** Format: uuid */
                        materialId: string;
                        quantity: string;
                        unitPrice: string;
                        taxRate?: string;
                        remark?: (unknown | string) | "";
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        quotationNo: string;
                        /** Format: uuid */
                        customerId: string;
                        customerName: string | null;
                        businessDate: string;
                        validUntil: string | null;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    QuotationController_getQuotation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        quotationNo: string;
                        /** Format: uuid */
                        customerId: string;
                        customerName: string | null;
                        businessDate: string;
                        validUntil: string | null;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    QuotationController_updateQuotation: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    customerId: string;
                    /** Format: date */
                    businessDate: string;
                    validUntil?: (unknown | string) | "";
                    currency?: string;
                    remark?: (unknown | string) | "";
                    lines: {
                        /** Format: uuid */
                        materialId: string;
                        quantity: string;
                        unitPrice: string;
                        taxRate?: string;
                        remark?: (unknown | string) | "";
                    }[];
                    version: number;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        quotationNo: string;
                        /** Format: uuid */
                        customerId: string;
                        customerName: string | null;
                        businessDate: string;
                        validUntil: string | null;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    QuotationController_sendQuotation: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        quotationNo: string;
                        /** Format: uuid */
                        customerId: string;
                        customerName: string | null;
                        businessDate: string;
                        validUntil: string | null;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    QuotationController_acceptQuotation: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        quotationNo: string;
                        /** Format: uuid */
                        customerId: string;
                        customerName: string | null;
                        businessDate: string;
                        validUntil: string | null;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    QuotationController_cancelQuotation: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        quotationNo: string;
                        /** Format: uuid */
                        customerId: string;
                        customerName: string | null;
                        businessDate: string;
                        validUntil: string | null;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseOrderController_listOrders: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                status?: string;
                sort?: string;
                order?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            documentNo: string;
                            businessDate: string;
                            currency: string;
                            totalAmount: string;
                            taxAmount: string;
                            workflowInstanceId: string | null;
                            /** Format: uuid */
                            supplierId: string;
                            supplierName: string | null;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseOrderController_createOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    supplierId: string;
                    /** Format: date */
                    businessDate: string;
                    currency?: string;
                    remark?: (unknown | string) | "";
                    /** Format: uuid */
                    budgetId?: string | null;
                    lines: {
                        /** Format: uuid */
                        materialId: string;
                        quantity: string;
                        unitPrice: string;
                        taxRate?: string;
                        remark?: (unknown | string) | "";
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        documentNo: string;
                        businessDate: string;
                        currency: string;
                        totalAmount: string;
                        taxAmount: string;
                        workflowInstanceId: string | null;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        version: number;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            spec: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseOrderController_getOrder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        documentNo: string;
                        businessDate: string;
                        currency: string;
                        totalAmount: string;
                        taxAmount: string;
                        workflowInstanceId: string | null;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        version: number;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            spec: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseOrderController_updateOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    supplierId: string;
                    /** Format: date */
                    businessDate: string;
                    currency?: string;
                    remark?: (unknown | string) | "";
                    /** Format: uuid */
                    budgetId?: string | null;
                    lines: {
                        /** Format: uuid */
                        materialId: string;
                        quantity: string;
                        unitPrice: string;
                        taxRate?: string;
                        remark?: (unknown | string) | "";
                    }[];
                    version: number;
                    changeReason?: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        documentNo: string;
                        businessDate: string;
                        currency: string;
                        totalAmount: string;
                        taxAmount: string;
                        workflowInstanceId: string | null;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        version: number;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            spec: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseOrderController_batchAction: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    ids: string[];
                    /** @enum {string} */
                    action: "submit" | "cancel";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        total: number;
                        succeeded: number;
                        failed: number;
                        items: {
                            /** Format: uuid */
                            id: string;
                            ok: boolean;
                            documentNo?: string;
                            status?: string;
                            message?: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseOrderController_submitOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        documentNo: string;
                        businessDate: string;
                        currency: string;
                        totalAmount: string;
                        taxAmount: string;
                        workflowInstanceId: string | null;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        version: number;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            spec: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseOrderController_cancelOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        documentNo: string;
                        businessDate: string;
                        currency: string;
                        totalAmount: string;
                        taxAmount: string;
                        workflowInstanceId: string | null;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName: string | null;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        version: number;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            spec: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseRequisitionController_listRequisitions: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                status?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            requisitionNo: string;
                            /** Format: uuid */
                            supplierId: string;
                            supplierName: string | null;
                            businessDate: string;
                            currency: string;
                            status: string;
                            totalAmount: string;
                            taxAmount: string;
                            reviewedBy: string | null;
                            reviewedAt: string | null;
                            reviewNote: string | null;
                            convertedOrderId: string | null;
                            version: number;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseRequisitionController_createRequisition: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    supplierId: string;
                    /** Format: date */
                    businessDate: string;
                    currency?: string;
                    remark?: (unknown | string) | "";
                    /** Format: uuid */
                    budgetId?: string | null;
                    lines: {
                        /** Format: uuid */
                        materialId: string;
                        quantity: string;
                        unitPrice: string;
                        taxRate?: string;
                        remark?: (unknown | string) | "";
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        requisitionNo: string;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName: string | null;
                        businessDate: string;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseRequisitionController_getRequisition: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        requisitionNo: string;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName: string | null;
                        businessDate: string;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseRequisitionController_updateRequisition: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    supplierId: string;
                    /** Format: date */
                    businessDate: string;
                    currency?: string;
                    remark?: (unknown | string) | "";
                    /** Format: uuid */
                    budgetId?: string | null;
                    lines: {
                        /** Format: uuid */
                        materialId: string;
                        quantity: string;
                        unitPrice: string;
                        taxRate?: string;
                        remark?: (unknown | string) | "";
                    }[];
                    version: number;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        requisitionNo: string;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName: string | null;
                        businessDate: string;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseRequisitionController_submitRequisition: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        requisitionNo: string;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName: string | null;
                        businessDate: string;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseRequisitionController_approveRequisition: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        requisitionNo: string;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName: string | null;
                        businessDate: string;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseRequisitionController_rejectRequisition: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        requisitionNo: string;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName: string | null;
                        businessDate: string;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseRequisitionController_cancelRequisition: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        requisitionNo: string;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName: string | null;
                        businessDate: string;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseRequisitionController_convertRequisition: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        requisitionNo: string;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName: string | null;
                        businessDate: string;
                        currency: string;
                        status: string;
                        totalAmount: string;
                        taxAmount: string;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        convertedOrderId: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        remark: string | null;
                        createdBy: string | null;
                        convertedOrderNo: string | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            quantity: string;
                            unitPrice: string;
                            taxRate: string;
                            amount: string;
                            taxAmount: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_getSummary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        warehouseCount: number;
                        balanceCount: number;
                        transactionCount: number;
                        lowStockCount: number;
                        quantityByUnit: {
                            unit: string;
                            quantity: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_listWarehouses: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            status: string;
                            /** Format: uuid */
                            tenantId: string;
                            warehouseCode: string;
                            warehouseName: string;
                            address: string | null;
                            managerName: string | null;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_createWarehouse: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    warehouseCode: string;
                    warehouseName: string;
                    address?: (unknown | string) | "";
                    managerName?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        status: string;
                        /** Format: uuid */
                        tenantId: string;
                        warehouseCode: string;
                        warehouseName: string;
                        address: string | null;
                        managerName: string | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_listBalances: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                warehouseId?: string;
                materialId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            warehouseId: string;
                            /** Format: uuid */
                            materialId: string;
                            warehouseName: string | null;
                            materialCode: string | null;
                            materialName: string | null;
                            warehouseCode: string | null;
                            uomCode: string | null;
                            qty: string;
                            reservedQty: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_listTransactions: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                warehouseId?: string;
                materialId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            warehouseId: string;
                            /** Format: uuid */
                            materialId: string;
                            /** Format: date-time */
                            createdAt: string;
                            businessType: string;
                            businessDate: string;
                            direction: string;
                            quantity: string;
                            unitCost: string | null;
                            batchNo?: string | null;
                            remark: string | null;
                            warehouseName: string | null;
                            materialCode: string | null;
                            materialName: string | null;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_listBatches: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                warehouseId?: string;
                materialId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            warehouseId: string;
                            warehouseName: string | null;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            batchNo: string;
                            expiryDate: string | null;
                            quantity: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_getValuation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            warehouseId: string;
                            warehouseName: string | null;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            qty: string;
                            avgCost: string;
                            value: string;
                        }[];
                        totalValue: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_traceBatch: {
        parameters: {
            query?: {
                batchNo?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        batchNo: string;
                        inbound: string;
                        outbound: string;
                        stock: {
                            /** Format: uuid */
                            warehouseId: string;
                            warehouseName: string | null;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            quantity: string;
                            expiryDate: string | null;
                        }[];
                        events: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            businessDate: string;
                            businessType: string;
                            direction: string;
                            quantity: string;
                            /** Format: uuid */
                            warehouseId: string;
                            warehouseName: string | null;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            sourceType: string | null;
                            sourceId: string | null;
                            remark: string | null;
                            sourceNo: string | null;
                            orderId: string | null;
                            orderNo: string | null;
                            partyName: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_createOpeningStock: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    warehouseId: string;
                    /** Format: date */
                    openingDate: string;
                    lines: {
                        /** Format: uuid */
                        materialId: string;
                        quantity: string;
                        unitCost?: (unknown | string) | "";
                        batchNo?: (unknown | string) | "";
                        expiryDate?: (unknown | string) | "";
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        count: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_createMovement: {
        parameters: {
            query?: never;
            header: {
                /** @description 24 小时内重复提交返回原记账结果 */
                "Idempotency-Key"?: string;
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    warehouseId: string;
                    /** Format: uuid */
                    materialId: string;
                    /** @enum {string} */
                    direction: "IN" | "OUT";
                    quantity: string;
                    unitCost?: string;
                    /** @enum {string} */
                    businessType?: "PURCHASE_IN" | "SALES_OUT" | "SALES_RETURN" | "PURCHASE_RETURN" | "ADJUSTMENT" | "OPENING" | "OTHER" | "PRODUCTION_ISSUE" | "PRODUCTION_IN" | "QUALITY_IN";
                    /** Format: date */
                    businessDate?: string;
                    batchNo?: (unknown | string) | "";
                    expiryDate?: (unknown | string) | "";
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        transaction: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            warehouseId: string;
                            /** Format: uuid */
                            materialId: string;
                            /** Format: date-time */
                            createdAt: string;
                            businessType: string;
                            businessDate: string;
                            direction: string;
                            quantity: string;
                            unitCost: string | null;
                            batchNo?: string | null;
                            remark: string | null;
                            /** Format: uuid */
                            tenantId: string;
                            operatorId: string | null;
                            sourceId: string | null;
                            sourceType: string | null;
                        };
                        balance: {
                            /** Format: uuid */
                            id: string;
                            qty: string;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_createTransfer: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    fromWarehouseId: string;
                    /** Format: uuid */
                    toWarehouseId: string;
                    /** Format: date */
                    transferDate: string;
                    remark?: (unknown | string) | "";
                    lines: {
                        /** Format: uuid */
                        materialId: string;
                        quantity: string;
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_listStockCounts: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                status?: string;
                warehouseId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            documentNo: string;
                            /** Format: uuid */
                            warehouseId: string;
                            warehouseName: string | null;
                            countDate: string;
                            remark: string | null;
                            status: string;
                            createdBy: string | null;
                            reviewedBy: string | null;
                            reviewedAt: string | null;
                            reviewNote: string | null;
                            version: number;
                            /** Format: date-time */
                            createdAt: string;
                            lineCount: number;
                            lines?: {
                                /** Format: uuid */
                                id: string;
                                lineNo: number;
                                /** Format: uuid */
                                materialId: string;
                                materialCode: string | null;
                                materialName: string | null;
                                uomCode: string | null;
                                systemQty: string;
                                countedQty: string;
                                diffQty: string;
                            }[];
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_createStockCount: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    warehouseId: string;
                    /** Format: date */
                    countDate: string;
                    remark?: (unknown | string) | "";
                    lines: {
                        /** Format: uuid */
                        materialId: string;
                        countedQty: string;
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        warehouseId: string;
                        warehouseName: string | null;
                        countDate: string;
                        remark: string | null;
                        status: string;
                        createdBy: string | null;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        lineCount: number;
                        lines?: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            systemQty: string;
                            countedQty: string;
                            diffQty: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_getStockCount: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        warehouseId: string;
                        warehouseName: string | null;
                        countDate: string;
                        remark: string | null;
                        status: string;
                        createdBy: string | null;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        lineCount: number;
                        lines?: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            systemQty: string;
                            countedQty: string;
                            diffQty: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_approveStockCount: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        warehouseId: string;
                        warehouseName: string | null;
                        countDate: string;
                        remark: string | null;
                        status: string;
                        createdBy: string | null;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        lineCount: number;
                        lines?: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            systemQty: string;
                            countedQty: string;
                            diffQty: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InventoryController_rejectStockCount: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        warehouseId: string;
                        warehouseName: string | null;
                        countDate: string;
                        remark: string | null;
                        status: string;
                        createdBy: string | null;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        version: number;
                        /** Format: date-time */
                        createdAt: string;
                        lineCount: number;
                        lines?: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            systemQty: string;
                            countedQty: string;
                            diffQty: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AgentController_capabilities: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        modelAvailable: boolean;
                        canConfirm: boolean;
                        tools: ("tasks" | "sales" | "purchase" | "stock" | "catalog" | "forecast" | "briefing" | "risks" | "knowledge" | "draft")[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AgentController_conversations: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            title: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AgentController_history: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: uuid */
                            conversationId: string;
                            question: string;
                            answer: string;
                            mode: string;
                            metrics: {
                                /** @enum {string} */
                                tool: "tasks" | "sales" | "purchase" | "stock" | "catalog" | "forecast" | "briefing" | "risks" | "knowledge" | "draft";
                                label: string;
                                source: string;
                                href: string;
                                note: string;
                                rows: {
                                    label: string;
                                    value: string;
                                }[];
                            }[];
                            proposal: {
                                /** Format: uuid */
                                id: string;
                                draft: {
                                    /** @enum {string} */
                                    type: "sales" | "purchase";
                                    /** Format: uuid */
                                    partyId: string;
                                    partyCode: string;
                                    partyName: string;
                                    /** Format: uuid */
                                    materialId: string;
                                    materialName: string;
                                    materialCode: string;
                                    unit: string;
                                    quantity: string;
                                    unitPrice: string;
                                    /** @enum {string} */
                                    priceSource: "manual" | "standard";
                                    taxRate: string;
                                    amount: string;
                                    tax: string;
                                    currency: string;
                                    businessDate: string;
                                    legalEntityId: string | null;
                                };
                                /** @enum {string} */
                                status: "PENDING" | "EXPIRED" | "CANCELLED" | "CONFIRMED";
                                /** Format: date-time */
                                expiresAt: string;
                                documentNo: string | null;
                            } | null;
                            trace: {
                                tool: string;
                                /** @enum {string} */
                                source: "explicit" | "openapi";
                                args?: {
                                    [key: string]: unknown;
                                };
                                /** @enum {string} */
                                status: "ok" | "denied" | "error" | "confirm_required";
                                durationMs: number;
                                permissions?: string[];
                                summary?: string;
                                confirmKey?: string;
                            }[];
                            usage: {
                                inputTokens: number;
                                outputTokens: number;
                            };
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AgentController_rename: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    title: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        title: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AgentController_remove: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        ok: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AgentController_runEvents: {
        parameters: {
            query?: {
                afterSeq?: string;
            };
            header?: never;
            path: {
                runId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        runId: string;
                        items: {
                            seq: number;
                            event: string;
                            data: {
                                [key: string]: unknown;
                            };
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AgentController_tools: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        modelAvailable: boolean;
                        tenantWhitelisted: boolean;
                        tools: {
                            name: string;
                            title: string;
                            description: string;
                            /** @enum {string} */
                            source: "explicit" | "openapi";
                            /** @enum {string} */
                            risk: "safe" | "write" | "danger";
                            tags: string[];
                            requiredPermissions: string[];
                            needsConfirm: boolean;
                            enabled: boolean;
                            requireConfirm: boolean;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AgentController_ask: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    conversationId?: string;
                    /** Format: uuid */
                    runId?: string;
                    question: string;
                    /** @default false */
                    useModel?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: uuid */
                        conversationId: string;
                        question: string;
                        answer: string;
                        mode: string;
                        metrics: {
                            /** @enum {string} */
                            tool: "tasks" | "sales" | "purchase" | "stock" | "catalog" | "forecast" | "briefing" | "risks" | "knowledge" | "draft";
                            label: string;
                            source: string;
                            href: string;
                            note: string;
                            rows: {
                                label: string;
                                value: string;
                            }[];
                        }[];
                        proposal: {
                            /** Format: uuid */
                            id: string;
                            draft: {
                                /** @enum {string} */
                                type: "sales" | "purchase";
                                /** Format: uuid */
                                partyId: string;
                                partyCode: string;
                                partyName: string;
                                /** Format: uuid */
                                materialId: string;
                                materialName: string;
                                materialCode: string;
                                unit: string;
                                quantity: string;
                                unitPrice: string;
                                /** @enum {string} */
                                priceSource: "manual" | "standard";
                                taxRate: string;
                                amount: string;
                                tax: string;
                                currency: string;
                                businessDate: string;
                                legalEntityId: string | null;
                            };
                            /** @enum {string} */
                            status: "PENDING" | "EXPIRED" | "CANCELLED" | "CONFIRMED";
                            /** Format: date-time */
                            expiresAt: string;
                            documentNo: string | null;
                        } | null;
                        trace: {
                            tool: string;
                            /** @enum {string} */
                            source: "explicit" | "openapi";
                            args?: {
                                [key: string]: unknown;
                            };
                            /** @enum {string} */
                            status: "ok" | "denied" | "error" | "confirm_required";
                            durationMs: number;
                            permissions?: string[];
                            summary?: string;
                            confirmKey?: string;
                        }[];
                        usage: {
                            inputTokens: number;
                            outputTokens: number;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AgentController_stream: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    conversationId?: string;
                    /** Format: uuid */
                    runId?: string;
                    question: string;
                    /** @default false */
                    useModel?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        event: string;
                        data: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AgentController_resume: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                runId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    decision: "approve" | "reject";
                    confirmKey: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        status: "COMPLETED" | "SUSPENDED";
                        /** Format: uuid */
                        runId: string;
                        turn?: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: uuid */
                            conversationId: string;
                            question: string;
                            answer: string;
                            mode: string;
                            metrics: {
                                /** @enum {string} */
                                tool: "tasks" | "sales" | "purchase" | "stock" | "catalog" | "forecast" | "briefing" | "risks" | "knowledge" | "draft";
                                label: string;
                                source: string;
                                href: string;
                                note: string;
                                rows: {
                                    label: string;
                                    value: string;
                                }[];
                            }[];
                            proposal: {
                                /** Format: uuid */
                                id: string;
                                draft: {
                                    /** @enum {string} */
                                    type: "sales" | "purchase";
                                    /** Format: uuid */
                                    partyId: string;
                                    partyCode: string;
                                    partyName: string;
                                    /** Format: uuid */
                                    materialId: string;
                                    materialName: string;
                                    materialCode: string;
                                    unit: string;
                                    quantity: string;
                                    unitPrice: string;
                                    /** @enum {string} */
                                    priceSource: "manual" | "standard";
                                    taxRate: string;
                                    amount: string;
                                    tax: string;
                                    currency: string;
                                    businessDate: string;
                                    legalEntityId: string | null;
                                };
                                /** @enum {string} */
                                status: "PENDING" | "EXPIRED" | "CANCELLED" | "CONFIRMED";
                                /** Format: date-time */
                                expiresAt: string;
                                documentNo: string | null;
                            } | null;
                            trace: {
                                tool: string;
                                /** @enum {string} */
                                source: "explicit" | "openapi";
                                args?: {
                                    [key: string]: unknown;
                                };
                                /** @enum {string} */
                                status: "ok" | "denied" | "error" | "confirm_required";
                                durationMs: number;
                                permissions?: string[];
                                summary?: string;
                                confirmKey?: string;
                            }[];
                            usage: {
                                inputTokens: number;
                                outputTokens: number;
                            };
                        };
                        pendingConfirm?: {
                            /** Format: uuid */
                            runId: string;
                            tool: string;
                            confirmKey: string;
                            args: {
                                [key: string]: unknown;
                            };
                            description: string;
                        } | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AgentController_confirm: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        draft: {
                            /** @enum {string} */
                            type: "sales" | "purchase";
                            /** Format: uuid */
                            partyId: string;
                            partyCode: string;
                            partyName: string;
                            /** Format: uuid */
                            materialId: string;
                            materialName: string;
                            materialCode: string;
                            unit: string;
                            quantity: string;
                            unitPrice: string;
                            /** @enum {string} */
                            priceSource: "manual" | "standard";
                            taxRate: string;
                            amount: string;
                            tax: string;
                            currency: string;
                            businessDate: string;
                            legalEntityId: string | null;
                        };
                        /** @enum {string} */
                        status: "PENDING" | "EXPIRED" | "CANCELLED" | "CONFIRMED";
                        /** Format: date-time */
                        expiresAt: string;
                        documentNo: string | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AgentController_cancel: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        draft: {
                            /** @enum {string} */
                            type: "sales" | "purchase";
                            /** Format: uuid */
                            partyId: string;
                            partyCode: string;
                            partyName: string;
                            /** Format: uuid */
                            materialId: string;
                            materialName: string;
                            materialCode: string;
                            unit: string;
                            quantity: string;
                            unitPrice: string;
                            /** @enum {string} */
                            priceSource: "manual" | "standard";
                            taxRate: string;
                            amount: string;
                            tax: string;
                            currency: string;
                            businessDate: string;
                            legalEntityId: string | null;
                        };
                        /** @enum {string} */
                        status: "PENDING" | "EXPIRED" | "CANCELLED" | "CONFIRMED";
                        /** Format: date-time */
                        expiresAt: string;
                        documentNo: string | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AiConfigController_view: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        provider: {
                            baseUrl: string;
                            model: string;
                            temperature: string;
                            maxTokens: number;
                            enabled: boolean;
                            configuredSecrets: string[];
                            hasSecrets: boolean;
                            lastTestAt: string | null;
                            lastTestStatus: string | null;
                            envFallback: boolean;
                        };
                        agent: {
                            systemPrompt: string | null;
                            maxSteps: number;
                            dailyTokenLimit: number;
                            autoApproveDanger: boolean;
                        };
                        policies: {
                            toolName: string;
                            enabled: boolean;
                            requireConfirm: boolean;
                        }[];
                        tenantWhitelisted: boolean;
                        modelReady: boolean;
                        blockers: string[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AiConfigController_updateProvider: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    baseUrl?: string;
                    model?: string;
                    apiKey?: string;
                    temperature?: string;
                    maxTokens?: number;
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        ok: boolean;
                        hasSecrets: boolean;
                        configuredSecrets: string[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AiConfigController_updateAgent: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    systemPrompt?: string | null;
                    maxSteps?: number;
                    dailyTokenLimit?: number;
                    autoApproveDanger?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        ok: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AiConfigController_updatePolicy: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    toolName: string;
                    enabled?: boolean;
                    requireConfirm?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        ok: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AiConfigController_testProvider: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        ok: boolean;
                        status: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AiConfigController_preferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        model: string | null;
                        maxSteps: string | null;
                        streaming: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AiConfigController_updatePreferences: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    model?: string | null;
                    maxSteps?: number | null;
                    streaming?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        model: string | null;
                        maxSteps: string | null;
                        streaming: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AiKnowledgeController_list: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            title: string;
                            category: string;
                            enabled: boolean;
                            /** Format: date-time */
                            updatedAt: string;
                            chunks?: number;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AiKnowledgeController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    title: string;
                    /** @default general */
                    category?: string;
                    content: string;
                    /** @default true */
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        chunks: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AiKnowledgeController_remove: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        ok: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AiKnowledgeController_update: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    title?: string;
                    category?: string;
                    content?: string;
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        chunks: number | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AiKnowledgeController_search: {
        parameters: {
            query?: {
                q?: string;
                limit?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        docId: string;
                        title: string;
                        category: string;
                        chunkIndex: number;
                        content: string;
                        score: number;
                    }[];
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ReportsController_summary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        sales: {
                            count: number;
                            drafts: number;
                            pending: number;
                            approved: number;
                            month: string;
                            amounts: {
                                month: string;
                                currency: string;
                                total: string;
                            }[];
                        } | null;
                        purchase: {
                            count: number;
                            drafts: number;
                            pending: number;
                            approved: number;
                            month: string;
                            amounts: {
                                month: string;
                                currency: string;
                                total: string;
                            }[];
                        } | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ReportsController_threeWayMatch: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: date-time */
                        generatedAt: string;
                        total: number;
                        matched: number;
                        exceptionCount: number;
                        tolerance: string;
                        items: {
                            /** Format: uuid */
                            id: string;
                            documentNo: string;
                            supplierName: string | null;
                            businessDate: string;
                            currency: string;
                            orderStatus: string;
                            orderAmount: string;
                            receivedAmount: string;
                            invoicedAmount: string;
                            invoiceCount: number;
                            receiptVariance: string;
                            invoiceVariance: string;
                            status: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ReportsController_tax: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        outputVat: string;
                        inputVat: string;
                        payable: string;
                        credit: string;
                        monthly: {
                            month: string;
                            outputVat: string;
                            inputVat: string;
                            payable: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceController_summary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        receivableTotal: string;
                        receivedTotal: string;
                        receivableOutstanding: string;
                        payableTotal: string;
                        paidTotal: string;
                        payableOutstanding: string;
                        collectionRate: string;
                        mixedCurrency: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceController_receivables: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            documentNo: string;
                            partyName: string | null;
                            businessDate: string;
                            currency: string;
                            status: string;
                            totalAmount: string;
                            paidAmount: string;
                            outstandingAmount: string;
                            /** @enum {string} */
                            paymentStatus: "UNPAID" | "PARTIAL" | "PAID";
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceController_payables: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            documentNo: string;
                            partyName: string | null;
                            businessDate: string;
                            currency: string;
                            status: string;
                            totalAmount: string;
                            paidAmount: string;
                            outstandingAmount: string;
                            /** @enum {string} */
                            paymentStatus: "UNPAID" | "PARTIAL" | "PAID";
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceController_payments: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                direction?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            legalEntityId: string | null;
                            paymentNo: string;
                            /** @enum {string} */
                            direction: "RECEIPT" | "PAYMENT";
                            /** @enum {string} */
                            sourceType: "SALES_ORDER" | "PURCHASE_ORDER";
                            /** Format: uuid */
                            sourceId: string;
                            sourceNo: string;
                            counterpartyName: string | null;
                            amount: string;
                            paymentDate: string;
                            method: string;
                            remark: string | null;
                            status: string;
                            reviewedBy: string | null;
                            reviewedAt: string | null;
                            reviewNote: string | null;
                            version: number;
                            createdBy: string | null;
                            /** Format: date-time */
                            createdAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceController_createPayment: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    direction: "RECEIPT" | "PAYMENT";
                    /** @enum {string} */
                    sourceType: "SALES_ORDER" | "PURCHASE_ORDER";
                    /** Format: uuid */
                    sourceId: string;
                    amount: string;
                    /** Format: date */
                    paymentDate: string;
                    /** @enum {string} */
                    method?: "TRANSFER" | "CASH" | "CHECK" | "OTHER";
                    /** Format: uuid */
                    accountId?: string;
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        paymentNo: string;
                        /** @enum {string} */
                        direction: "RECEIPT" | "PAYMENT";
                        /** @enum {string} */
                        sourceType: "SALES_ORDER" | "PURCHASE_ORDER";
                        /** Format: uuid */
                        sourceId: string;
                        sourceNo: string;
                        counterpartyName: string | null;
                        amount: string;
                        paymentDate: string;
                        method: string;
                        remark: string | null;
                        status: string;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        version: number;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        outstandingAfter: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceController_invoices: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                invoiceType?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            legalEntityId: string | null;
                            invoiceNo: string;
                            /** @enum {string} */
                            invoiceType: "SALES" | "PURCHASE";
                            /** Format: uuid */
                            sourceOrderId: string;
                            sourceOrderNo: string;
                            partyName: string | null;
                            amount: string;
                            taxAmount: string;
                            totalAmount: string;
                            invoiceDate: string;
                            status: string;
                            remark: string | null;
                            createdBy: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceController_createInvoice: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    invoiceType: "SALES" | "PURCHASE";
                    /** Format: uuid */
                    sourceOrderId: string;
                    /** Format: date */
                    invoiceDate: string;
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        invoiceNo: string;
                        /** @enum {string} */
                        invoiceType: "SALES" | "PURCHASE";
                        /** Format: uuid */
                        sourceOrderId: string;
                        sourceOrderNo: string;
                        partyName: string | null;
                        amount: string;
                        taxAmount: string;
                        totalAmount: string;
                        invoiceDate: string;
                        status: string;
                        remark: string | null;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceController_voidInvoice: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        invoiceNo: string;
                        /** @enum {string} */
                        invoiceType: "SALES" | "PURCHASE";
                        /** Format: uuid */
                        sourceOrderId: string;
                        sourceOrderNo: string;
                        partyName: string | null;
                        amount: string;
                        taxAmount: string;
                        totalAmount: string;
                        invoiceDate: string;
                        status: string;
                        remark: string | null;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceController_approvePayment: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        paymentNo: string;
                        /** @enum {string} */
                        direction: "RECEIPT" | "PAYMENT";
                        /** @enum {string} */
                        sourceType: "SALES_ORDER" | "PURCHASE_ORDER";
                        /** Format: uuid */
                        sourceId: string;
                        sourceNo: string;
                        counterpartyName: string | null;
                        amount: string;
                        paymentDate: string;
                        method: string;
                        remark: string | null;
                        status: string;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        version: number;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        outstandingAfter: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceController_rejectPayment: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        paymentNo: string;
                        /** @enum {string} */
                        direction: "RECEIPT" | "PAYMENT";
                        /** @enum {string} */
                        sourceType: "SALES_ORDER" | "PURCHASE_ORDER";
                        /** Format: uuid */
                        sourceId: string;
                        sourceNo: string;
                        counterpartyName: string | null;
                        amount: string;
                        paymentDate: string;
                        method: string;
                        remark: string | null;
                        status: string;
                        reviewedBy: string | null;
                        reviewedAt: string | null;
                        reviewNote: string | null;
                        version: number;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    LedgerController_accounts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        accountCode: string;
                        accountName: string;
                        accountType: string;
                        status: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    }[];
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    LedgerController_createAccount: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    accountCode: string;
                    accountName: string;
                    /** @enum {string} */
                    accountType: "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        accountCode: string;
                        accountName: string;
                        accountType: string;
                        status: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    LedgerController_listEntries: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                sourceType?: string;
                status?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            legalEntityId: string | null;
                            voucherNo: string;
                            voucherDate: string;
                            description: string;
                            sourceType: string | null;
                            sourceId: string | null;
                            sourceNo: string | null;
                            status: string;
                            totalDebit: string;
                            totalCredit: string;
                            createdBy: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            reversalOfId: string | null;
                            reversalReason: string | null;
                            /** Format: date-time */
                            reversedAt: string | null;
                            reversedBy: string | null;
                            /** Format: date-time */
                            reviewedAt: string | null;
                            reviewedBy: string | null;
                            counterpartyLegalEntityId: string | null;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    LedgerController_createEntry: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: date */
                    voucherDate: string;
                    description: string;
                    lines: {
                        /** Format: uuid */
                        accountId: string;
                        summary?: (unknown | string) | "";
                        debit?: string;
                        credit?: string;
                        /** Format: uuid */
                        departmentId?: string | null;
                        /** Format: uuid */
                        projectId?: string | null;
                        /** Format: uuid */
                        customerId?: string | null;
                        /** Format: uuid */
                        supplierId?: string | null;
                    }[];
                    /** Format: uuid */
                    counterpartyLegalEntityId?: string | null;
                    currency?: string;
                    exchangeRate?: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        voucherNo: string;
                        voucherDate: string;
                        description: string;
                        sourceType: string | null;
                        sourceId: string | null;
                        sourceNo: string | null;
                        status: string;
                        totalDebit: string;
                        totalCredit: string;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        reversalOfId: string | null;
                        reversalReason: string | null;
                        /** Format: date-time */
                        reversedAt: string | null;
                        reversedBy: string | null;
                        /** Format: date-time */
                        reviewedAt: string | null;
                        reviewedBy: string | null;
                        counterpartyLegalEntityId: string | null;
                        original: {
                            /** Format: uuid */
                            id: string;
                            voucherNo: string;
                        } | null;
                        reversal: {
                            /** Format: uuid */
                            id: string;
                            voucherNo: string;
                        } | null;
                        counterparty: {
                            /** Format: uuid */
                            id: string;
                            entityCode: string;
                            entityName: string;
                        } | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            accountId: string;
                            accountCode: string | null;
                            accountName: string | null;
                            summary: string | null;
                            debit: string;
                            credit: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    LedgerController_getEntry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        voucherNo: string;
                        voucherDate: string;
                        description: string;
                        sourceType: string | null;
                        sourceId: string | null;
                        sourceNo: string | null;
                        status: string;
                        totalDebit: string;
                        totalCredit: string;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        reversalOfId: string | null;
                        reversalReason: string | null;
                        /** Format: date-time */
                        reversedAt: string | null;
                        reversedBy: string | null;
                        /** Format: date-time */
                        reviewedAt: string | null;
                        reviewedBy: string | null;
                        counterpartyLegalEntityId: string | null;
                        original: {
                            /** Format: uuid */
                            id: string;
                            voucherNo: string;
                        } | null;
                        reversal: {
                            /** Format: uuid */
                            id: string;
                            voucherNo: string;
                        } | null;
                        counterparty: {
                            /** Format: uuid */
                            id: string;
                            entityCode: string;
                            entityName: string;
                        } | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            accountId: string;
                            accountCode: string | null;
                            accountName: string | null;
                            summary: string | null;
                            debit: string;
                            credit: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    LedgerController_deleteDraft: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    LedgerController_reverse: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: date */
                    voucherDate: string;
                    reason: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        voucherNo: string;
                        voucherDate: string;
                        description: string;
                        sourceType: string | null;
                        sourceId: string | null;
                        sourceNo: string | null;
                        status: string;
                        totalDebit: string;
                        totalCredit: string;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        reversalOfId: string | null;
                        reversalReason: string | null;
                        /** Format: date-time */
                        reversedAt: string | null;
                        reversedBy: string | null;
                        /** Format: date-time */
                        reviewedAt: string | null;
                        reviewedBy: string | null;
                        counterpartyLegalEntityId: string | null;
                        original: {
                            /** Format: uuid */
                            id: string;
                            voucherNo: string;
                        } | null;
                        reversal: {
                            /** Format: uuid */
                            id: string;
                            voucherNo: string;
                        } | null;
                        counterparty: {
                            /** Format: uuid */
                            id: string;
                            entityCode: string;
                            entityName: string;
                        } | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            accountId: string;
                            accountCode: string | null;
                            accountName: string | null;
                            summary: string | null;
                            debit: string;
                            credit: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    LedgerController_post: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        voucherNo: string;
                        voucherDate: string;
                        description: string;
                        sourceType: string | null;
                        sourceId: string | null;
                        sourceNo: string | null;
                        status: string;
                        totalDebit: string;
                        totalCredit: string;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        reversalOfId: string | null;
                        reversalReason: string | null;
                        /** Format: date-time */
                        reversedAt: string | null;
                        reversedBy: string | null;
                        /** Format: date-time */
                        reviewedAt: string | null;
                        reviewedBy: string | null;
                        counterpartyLegalEntityId: string | null;
                        original: {
                            /** Format: uuid */
                            id: string;
                            voucherNo: string;
                        } | null;
                        reversal: {
                            /** Format: uuid */
                            id: string;
                            voucherNo: string;
                        } | null;
                        counterparty: {
                            /** Format: uuid */
                            id: string;
                            entityCode: string;
                            entityName: string;
                        } | null;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            /** Format: uuid */
                            accountId: string;
                            accountCode: string | null;
                            accountName: string | null;
                            summary: string | null;
                            debit: string;
                            credit: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    LedgerController_trialBalance: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            accountId: string;
                            accountCode: string;
                            accountName: string;
                            accountType: string;
                            debit: string;
                            credit: string;
                            openingBalance: string;
                            balance: string;
                        }[];
                        totalDebit: string;
                        totalCredit: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    LedgerController_balanceSheet: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        period: string | null;
                        asOfDate: string | null;
                        assets: {
                            /** Format: uuid */
                            accountId: string;
                            accountCode: string;
                            accountName: string;
                            amount: string;
                        }[];
                        totalAssets: string;
                        liabilities: {
                            /** Format: uuid */
                            accountId: string;
                            accountCode: string;
                            accountName: string;
                            amount: string;
                        }[];
                        totalLiabilities: string;
                        equity: {
                            /** Format: uuid */
                            accountId: string;
                            accountCode: string;
                            accountName: string;
                            amount: string;
                        }[];
                        unclosedProfit: string;
                        totalEquity: string;
                        totalLiabilitiesAndEquity: string;
                        balanced: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    LedgerController_incomeStatement: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        period: string | null;
                        revenue: {
                            /** Format: uuid */
                            accountId: string;
                            accountCode: string;
                            accountName: string;
                            amount: string;
                        }[];
                        totalRevenue: string;
                        expense: {
                            /** Format: uuid */
                            accountId: string;
                            accountCode: string;
                            accountName: string;
                            amount: string;
                        }[];
                        totalExpense: string;
                        netProfit: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    LedgerController_cashFlow: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        period: string | null;
                        asOfDate: string | null;
                        operating: {
                            /** Format: uuid */
                            accountId: string;
                            accountCode: string;
                            accountName: string;
                            amount: string;
                        }[];
                        totalOperating: string;
                        investing: {
                            /** Format: uuid */
                            accountId: string;
                            accountCode: string;
                            accountName: string;
                            amount: string;
                        }[];
                        totalInvesting: string;
                        financing: {
                            /** Format: uuid */
                            accountId: string;
                            accountCode: string;
                            accountName: string;
                            amount: string;
                        }[];
                        totalFinancing: string;
                        netCashFlow: string;
                        openingCash: string;
                        endingCash: string;
                        reconciled: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AccountingPeriodController_list: {
        parameters: {
            query?: {
                year?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        year: number;
                        legalEntityId: string | null;
                        items: {
                            period: string;
                            status: string;
                            reason: string | null;
                            /** Format: date-time */
                            closedAt: string | null;
                            closedBy: string | null;
                            /** Format: date-time */
                            reopenedAt: string | null;
                            reopenedBy: string | null;
                            entryCount: number;
                            totalDebit: string;
                            totalCredit: string;
                            carriedForward: boolean;
                            closingEntryId: string | null;
                            netProfit: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AccountingPeriodController_close: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                period: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        period: string;
                        status: string;
                        reason: string | null;
                        /** Format: date-time */
                        closedAt: string | null;
                        closedBy: string | null;
                        /** Format: date-time */
                        reopenedAt: string | null;
                        reopenedBy: string | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AccountingPeriodController_reopen: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                period: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        period: string;
                        status: string;
                        reason: string | null;
                        /** Format: date-time */
                        closedAt: string | null;
                        closedBy: string | null;
                        /** Format: date-time */
                        reopenedAt: string | null;
                        reopenedBy: string | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AccountingPeriodController_carryForward: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                period: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        period: string;
                        /** Format: uuid */
                        entryId: string;
                        voucherNo: string;
                        totalRevenue: string;
                        totalExpense: string;
                        netProfit: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AccountingPeriodController_reverseCarryForward: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                period: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        period: string;
                        /** Format: uuid */
                        reversalId: string;
                        voucherNo: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FiscalYearController_getYearClosing: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                year: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        year: string;
                        closed: boolean;
                        entryId: string | null;
                        netProfit: string | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FiscalYearController_closeYear: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                year: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        year: string;
                        /** Format: uuid */
                        entryId: string;
                        voucherNo: string;
                        netProfit: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FiscalYearController_reverseYearClose: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                year: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        year: string;
                        /** Format: uuid */
                        reversalId: string;
                        voucherNo: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ConsolidationController_report: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        period: string;
                        asOfDate: string;
                        entities: {
                            /** Format: uuid */
                            legalEntityId: string;
                            entityCode: string;
                            entityName: string;
                            baseCurrency: string;
                            totalAssets: string;
                            totalLiabilities: string;
                            totalEquity: string;
                            totalRevenue: string;
                            totalExpense: string;
                            netProfit: string;
                            balanced: boolean;
                        }[];
                        preElimination: {
                            totalAssets: string;
                            totalLiabilities: string;
                            totalEquity: string;
                            totalRevenue: string;
                            totalExpense: string;
                            netProfit: string;
                            balanced: boolean;
                        };
                        eliminations: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            period: string;
                            description: string;
                            debitAccountCode: string;
                            creditAccountCode: string;
                            amount: string;
                            createdBy: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            debitAccountName: string | null;
                            creditAccountName: string | null;
                        }[];
                        eliminationCount: number;
                        consolidated: {
                            assets: {
                                accountCode: string;
                                accountName: string;
                                amount: string;
                            }[];
                            totalAssets: string;
                            liabilities: {
                                accountCode: string;
                                accountName: string;
                                amount: string;
                            }[];
                            totalLiabilities: string;
                            equity: {
                                accountCode: string;
                                accountName: string;
                                amount: string;
                            }[];
                            unclosedProfit: string;
                            totalEquity: string;
                            totalLiabilitiesAndEquity: string;
                            balanced: boolean;
                            revenue: {
                                accountCode: string;
                                accountName: string;
                                amount: string;
                            }[];
                            totalRevenue: string;
                            expense: {
                                accountCode: string;
                                accountName: string;
                                amount: string;
                            }[];
                            totalExpense: string;
                            netProfit: string;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ConsolidationController_intercompany: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        period: string;
                        pairs: {
                            entityA: {
                                /** Format: uuid */
                                id: string;
                                entityCode: string;
                                entityName: string;
                            };
                            entityB: {
                                /** Format: uuid */
                                id: string;
                                entityCode: string;
                                entityName: string;
                            };
                            aBalance: string;
                            bBalance: string;
                            difference: string;
                            reconciled: boolean;
                            aLines: {
                                accountCode: string;
                                accountName: string;
                                amount: string;
                            }[];
                            bLines: {
                                accountCode: string;
                                accountName: string;
                                amount: string;
                            }[];
                        }[];
                        summary: {
                            pairCount: number;
                            reconciledCount: number;
                            unreconciledCount: number;
                            differenceTotal: string;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ConsolidationController_cashFlow: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        period: string;
                        asOfDate: string;
                        entities: {
                            /** Format: uuid */
                            legalEntityId: string;
                            entityCode: string;
                            entityName: string;
                            netCashFlow: string;
                        }[];
                        operating: {
                            accountCode: string;
                            accountName: string;
                            amount: string;
                        }[];
                        totalOperating: string;
                        investing: {
                            accountCode: string;
                            accountName: string;
                            amount: string;
                        }[];
                        totalInvesting: string;
                        financing: {
                            accountCode: string;
                            accountName: string;
                            amount: string;
                        }[];
                        totalFinancing: string;
                        netCashFlow: string;
                        openingCash: string;
                        endingCash: string;
                        reconciled: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ConsolidationController_eliminations: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        period: string;
                        description: string;
                        debitAccountCode: string;
                        creditAccountCode: string;
                        amount: string;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        debitAccountName: string | null;
                        creditAccountName: string | null;
                    }[];
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ConsolidationController_createElimination: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    period: string;
                    description: string;
                    debitAccountCode: string;
                    creditAccountCode: string;
                    amount: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        period: string;
                        description: string;
                        debitAccountCode: string;
                        creditAccountCode: string;
                        amount: string;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        debitAccountName: string | null;
                        creditAccountName: string | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ConsolidationController_deleteElimination: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseReceiptController_list: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        warehouseId: string;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        deliveryDate?: string;
                        receiptDate?: string;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            quantity: string;
                            /** Format: uuid */
                            materialId: string;
                            materialCode?: string | null;
                            materialName?: string | null;
                        }[];
                    }[];
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseReceiptController_receive: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    warehouseId: string;
                    /** Format: date */
                    receiptDate: string;
                    remark?: (unknown | string) | "";
                    lines: {
                        /** Format: uuid */
                        lineId: string;
                        quantity: string;
                        batchNo?: (unknown | string) | "";
                        expiryDate?: (unknown | string) | "";
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        receipt: {
                            /** Format: uuid */
                            id: string;
                            documentNo: string;
                            /** Format: uuid */
                            warehouseId: string;
                            remark: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            deliveryDate?: string;
                            receiptDate?: string;
                            lines: {
                                /** Format: uuid */
                                id: string;
                                lineNo: number;
                                quantity: string;
                                /** Format: uuid */
                                materialId: string;
                                materialCode?: string | null;
                                materialName?: string | null;
                            }[];
                        };
                        orderStatus: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SalesDeliveryController_list: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        warehouseId: string;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        deliveryDate?: string;
                        receiptDate?: string;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            quantity: string;
                            /** Format: uuid */
                            materialId: string;
                            materialCode?: string | null;
                            materialName?: string | null;
                        }[];
                    }[];
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SalesDeliveryController_deliver: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    warehouseId: string;
                    /** Format: date */
                    deliveryDate: string;
                    remark?: (unknown | string) | "";
                    lines: {
                        /** Format: uuid */
                        lineId: string;
                        quantity: string;
                        batchNo?: (unknown | string) | "";
                        expiryDate?: (unknown | string) | "";
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        delivery: {
                            /** Format: uuid */
                            id: string;
                            documentNo: string;
                            /** Format: uuid */
                            warehouseId: string;
                            remark: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            deliveryDate?: string;
                            receiptDate?: string;
                            lines: {
                                /** Format: uuid */
                                id: string;
                                lineNo: number;
                                quantity: string;
                                /** Format: uuid */
                                materialId: string;
                                materialCode?: string | null;
                                materialName?: string | null;
                            }[];
                        };
                        orderStatus: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExpenseController_list: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                status?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            documentNo: string;
                            /** Format: uuid */
                            applicantId: string;
                            applicantName: string | null;
                            businessDate: string;
                            status: string;
                            totalAmount: string;
                            remark: string | null;
                            workflowInstanceId: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            legalEntityId?: string | null;
                            lines?: {
                                /** Format: uuid */
                                id: string;
                                lineNo: number;
                                expenseType: string;
                                description: string;
                                amount: string;
                                occurredDate: string;
                                remark: string | null;
                            }[];
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExpenseController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: date */
                    businessDate: string;
                    remark?: (unknown | string) | "";
                    lines: {
                        /**
                         * @default OTHER
                         * @enum {string}
                         */
                        expenseType?: "TRAVEL" | "MEAL" | "OFFICE" | "OTHER";
                        description: string;
                        amount: string;
                        /** Format: date */
                        occurredDate: string;
                        remark?: (unknown | string) | "";
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        applicantId: string;
                        applicantName: string | null;
                        businessDate: string;
                        status: string;
                        totalAmount: string;
                        remark: string | null;
                        workflowInstanceId: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        legalEntityId?: string | null;
                        lines?: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            expenseType: string;
                            description: string;
                            amount: string;
                            occurredDate: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExpenseController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        applicantId: string;
                        applicantName: string | null;
                        businessDate: string;
                        status: string;
                        totalAmount: string;
                        remark: string | null;
                        workflowInstanceId: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        legalEntityId?: string | null;
                        lines?: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            expenseType: string;
                            description: string;
                            amount: string;
                            occurredDate: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExpenseController_submit: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        applicantId: string;
                        applicantName: string | null;
                        businessDate: string;
                        status: string;
                        totalAmount: string;
                        remark: string | null;
                        workflowInstanceId: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        legalEntityId?: string | null;
                        lines?: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            expenseType: string;
                            description: string;
                            amount: string;
                            occurredDate: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExpenseController_cancel: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        applicantId: string;
                        applicantName: string | null;
                        businessDate: string;
                        status: string;
                        totalAmount: string;
                        remark: string | null;
                        workflowInstanceId: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        legalEntityId?: string | null;
                        lines?: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            expenseType: string;
                            description: string;
                            amount: string;
                            occurredDate: string;
                            remark: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_assetDepreciation: {
        parameters: {
            query?: {
                asOf?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        asOf: string;
                        items: {
                            /** Format: uuid */
                            id: string;
                            assetCode: string;
                            assetName: string;
                            category: string | null;
                            status: string;
                            originalValue: string;
                            purchaseDate: string | null;
                            usefulLifeMonths: number;
                            monthsUsed: number;
                            department: string | null;
                            residualValue: string;
                            depreciationMethod: string;
                            depreciableBase: string;
                            monthlyDepreciation: string;
                            accumulatedDepreciation: string;
                            netValue: string;
                            disposalDate: string | null;
                            disposalAmount: string;
                        }[];
                        totalOriginalValue: string;
                        totalAccumulatedDepreciation: string;
                        totalNetValue: string;
                        posted: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_postAssetDepreciation: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    period: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        period: string;
                        /** Format: uuid */
                        entryId: string;
                        voucherNo: string;
                        totalAmount: string;
                        assetCount: number;
                        departments: {
                            department: string;
                            assetCount: number;
                            amount: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_disposeAsset: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: date */
                    disposalDate: string;
                    /** @default 0 */
                    disposalAmount?: string;
                    reason: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        asset: {
                            [key: string]: unknown;
                        };
                        /** Format: uuid */
                        entryId: string;
                        voucherNo: string;
                        originalValue: string;
                        accumulatedDepreciation: string;
                        netBookValue: string;
                        disposalAmount: string;
                        gainOrLoss: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_bomLines: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        bom: {
                            /** Format: uuid */
                            id: string;
                            bomCode: string;
                            productName: string;
                            version: string;
                            status: string;
                        };
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            bomId: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            quantity: string;
                            remark: string | null;
                            materialCode: string;
                            materialName: string;
                            spec: string | null;
                            uomCode: string;
                            trackingType: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_replaceBomLines: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    lines: {
                        /** Format: uuid */
                        materialId: string;
                        quantity: string;
                        remark?: (unknown | string) | "";
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        bom: {
                            /** Format: uuid */
                            id: string;
                            bomCode: string;
                            productName: string;
                            version: string;
                            status: string;
                        };
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            bomId: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            quantity: string;
                            remark: string | null;
                            materialCode: string;
                            materialName: string;
                            spec: string | null;
                            uomCode: string;
                            trackingType: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_productionIssuePreview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        order: {
                            /** Format: uuid */
                            id: string;
                            productionNo: string;
                            productName: string;
                            bomCode: string | null;
                            quantity: string;
                            issuedQty: string;
                            remainingQty: string;
                            status: string;
                        };
                        bom: {
                            /** Format: uuid */
                            id: string;
                            bomCode: string;
                            productName: string;
                            status: string;
                        };
                        warehouseId: string | null;
                        warehouseName: string | null;
                        lines: {
                            /** Format: uuid */
                            lineId: string;
                            lineNo: number;
                            /** Format: uuid */
                            materialId: string;
                            unitQuantity: string;
                            requiredQty: string;
                            remark: string | null;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            trackingType: string | null;
                            materialStatus: string | null;
                            batches: {
                                batchNo: string;
                                quantity: string;
                                expiryDate: string | null;
                            }[];
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_issueProductionOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    quantity?: (unknown | string) | "";
                    businessDate?: (unknown | string) | "";
                    batches?: {
                        /** Format: uuid */
                        materialId: string;
                        batchNo?: (unknown | string) | "";
                    }[];
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        order: {
                            [key: string]: unknown;
                        };
                        issuedLineCount: number;
                        issueQuantity: string;
                        materialCost: string;
                        totalMaterialCost: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_completeProductionOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    quantity: string;
                    final?: boolean;
                    businessDate?: (unknown | string) | "";
                    batchNo?: (unknown | string) | "";
                    expiryDate?: (unknown | string) | "";
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        order: {
                            [key: string]: unknown;
                        };
                        completedCost: string;
                        unitCost: string;
                        cumulativeQty: string;
                        cumulativeCost: string;
                        closed: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_recordProductionCost: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    laborCost?: (unknown | string) | "";
                    overheadCost?: (unknown | string) | "";
                    businessDate?: (unknown | string) | "";
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        order: {
                            [key: string]: unknown;
                        };
                        /** Format: uuid */
                        entryId: string;
                        voucherNo: string;
                        laborCost: string;
                        overheadCost: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_disposeInspection: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    dispositionDate?: (unknown | string) | "";
                    unitCost?: (unknown | string) | "";
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        inspection: {
                            [key: string]: unknown;
                        };
                        qualifiedQty: string;
                        rejectedQty: string;
                        stockInQty: string;
                        unitCost: string;
                        inventoryAmount: string;
                        transactionId: string | null;
                        entryId: string | null;
                        voucherNo: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_impairAsset: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: date */
                    impairmentDate: string;
                    amount: string;
                    reason: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        asset: {
                            [key: string]: unknown;
                        };
                        /** Format: uuid */
                        entryId: string;
                        voucherNo: string;
                        impairmentAmount: string;
                        netBookValue: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_productionOutputs: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            [key: string]: unknown;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_replaceProductionOutputs: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    outputs: {
                        /** @enum {string} */
                        outputType: "CO_PRODUCT" | "BY_PRODUCT";
                        productName: string;
                        materialId?: (unknown | string) | "";
                        quantity: string;
                        /** @default 0 */
                        allocatedCost?: string;
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        productionOrderId: string;
                        outputs: {
                            [key: string]: unknown;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_recordProductionRework: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    quantity: string;
                    reason: string;
                    /** @default 0 */
                    cost?: string;
                    businessDate?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        rework: {
                            [key: string]: unknown;
                        };
                        entryId: string | null;
                        voucherNo: string;
                        reworkCost: string;
                        order: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_productionCostVariance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        productionNo: string;
                        status: string;
                        plannedQuantity: string;
                        completedQty: string;
                        standardMaterialCost: string;
                        actualMaterialCost: string;
                        materialVariance: string;
                        laborCost: string;
                        overheadCost: string;
                        reworkCost: string;
                        totalActualCost: string;
                        completedCost: string;
                        unitCost: string;
                        unfavorable: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_listManufacturingOverheads: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            [key: string]: unknown;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_createManufacturingOverhead: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    period: string;
                    description: string;
                    amount: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        overhead: {
                            [key: string]: unknown;
                        };
                        /** Format: uuid */
                        entryId: string;
                        voucherNo: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_allocateManufacturingOverhead: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    allocations: {
                        /** Format: uuid */
                        productionOrderId: string;
                        amount: string;
                    }[];
                    businessDate?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        overhead: {
                            [key: string]: unknown;
                        };
                        /** Format: uuid */
                        entryId: string;
                        voucherNo: string;
                        allocatedAmount: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_listContractChanges: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            [key: string]: unknown;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_addContractChange: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    changeNo: string;
                    changeDate?: (unknown | string) | "";
                    changeAmount: string;
                    description?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        change: {
                            [key: string]: unknown;
                        };
                        contract: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_listBudgetOccupations: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            [key: string]: unknown;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_occupyBudget: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    amount: string;
                    description?: (unknown | string) | "";
                    occurredDate?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        occupation: {
                            [key: string]: unknown;
                        };
                        budget: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_releaseBudgetOccupation: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        occupation: {
                            [key: string]: unknown;
                        };
                        budget: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_projectSettlement: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        project: {
                            /** Format: uuid */
                            id: string;
                            projectCode: string;
                            projectName: string;
                            status: string;
                            budgetAmount: string;
                        };
                        totalCost: string;
                        remaining: string;
                        overBudget: boolean;
                        categories: {
                            category: string;
                            amount: string;
                        }[];
                        taskCount: number;
                        completedTaskCount: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_list: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                status?: string;
            };
            header?: never;
            path: {
                entity: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            [key: string]: unknown;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                entity: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    [key: string]: unknown;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    ExtendedController_update: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                entity: string;
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    [key: string]: unknown;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    CrmController_convertLead: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        customerId: string;
                        customerCode: string;
                        customerName: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AlertsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: date-time */
                        generatedAt: string;
                        total: number;
                        counts: {
                            critical: number;
                            warning: number;
                            info: number;
                        };
                        items: {
                            id: string;
                            /** @enum {string} */
                            type: "LOW_STOCK" | "BATCH_EXPIRING" | "CONTRACT_EXPIRING" | "BUDGET_OVERUSED" | "APPROVAL_OVERDUE" | "RECEIVABLE_OVERDUE" | "SUPPLIER_RISK";
                            typeLabel: string;
                            /** @enum {string} */
                            severity: "CRITICAL" | "WARNING" | "INFO";
                            title: string;
                            detail: string;
                            link: string;
                            occurredAt: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SalesReturnController_list: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        warehouseId: string;
                        /** Format: uuid */
                        salesOrderId?: string;
                        /** Format: uuid */
                        purchaseOrderId?: string;
                        returnDate: string;
                        reason: string | null;
                        totalAmount: string;
                        taxAmount: string;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            quantity: string;
                            unitPrice: string;
                            amount: string;
                            taxAmount: string;
                            /** Format: uuid */
                            materialId: string;
                            materialCode?: string | null;
                            materialName?: string | null;
                        }[];
                    }[];
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SalesReturnController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    warehouseId: string;
                    /** Format: date */
                    returnDate: string;
                    reason?: (unknown | string) | "";
                    remark?: (unknown | string) | "";
                    lines: {
                        /** Format: uuid */
                        lineId: string;
                        quantity: string;
                        batchNo?: (unknown | string) | "";
                        expiryDate?: (unknown | string) | "";
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        warehouseId: string;
                        /** Format: uuid */
                        salesOrderId?: string;
                        /** Format: uuid */
                        purchaseOrderId?: string;
                        returnDate: string;
                        reason: string | null;
                        totalAmount: string;
                        taxAmount: string;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            quantity: string;
                            unitPrice: string;
                            amount: string;
                            taxAmount: string;
                            /** Format: uuid */
                            materialId: string;
                            materialCode?: string | null;
                            materialName?: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseReturnController_list: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        warehouseId: string;
                        /** Format: uuid */
                        salesOrderId?: string;
                        /** Format: uuid */
                        purchaseOrderId?: string;
                        returnDate: string;
                        reason: string | null;
                        totalAmount: string;
                        taxAmount: string;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            quantity: string;
                            unitPrice: string;
                            amount: string;
                            taxAmount: string;
                            /** Format: uuid */
                            materialId: string;
                            materialCode?: string | null;
                            materialName?: string | null;
                        }[];
                    }[];
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PurchaseReturnController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    warehouseId: string;
                    /** Format: date */
                    returnDate: string;
                    reason?: (unknown | string) | "";
                    remark?: (unknown | string) | "";
                    lines: {
                        /** Format: uuid */
                        lineId: string;
                        quantity: string;
                        batchNo?: (unknown | string) | "";
                        expiryDate?: (unknown | string) | "";
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        documentNo: string;
                        /** Format: uuid */
                        warehouseId: string;
                        /** Format: uuid */
                        salesOrderId?: string;
                        /** Format: uuid */
                        purchaseOrderId?: string;
                        returnDate: string;
                        reason: string | null;
                        totalAmount: string;
                        taxAmount: string;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        lines: {
                            /** Format: uuid */
                            id: string;
                            lineNo: number;
                            quantity: string;
                            unitPrice: string;
                            amount: string;
                            taxAmount: string;
                            /** Format: uuid */
                            materialId: string;
                            materialCode?: string | null;
                            materialName?: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FundsController_listAccounts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            legalEntityId: string | null;
                            accountCode: string;
                            accountName: string;
                            accountType: string;
                            bankName: string | null;
                            accountNo: string | null;
                            currency: string;
                            openingBalance: string;
                            status: string;
                            remark: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            balance: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FundsController_createAccount: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    accountCode: string;
                    accountName: string;
                    /**
                     * @default BANK
                     * @enum {string}
                     */
                    accountType?: "BANK" | "CASH";
                    bankName?: (unknown | string) | "";
                    accountNo?: (unknown | string) | "";
                    /** @default CNY */
                    currency?: string;
                    /** @default 0 */
                    openingBalance?: string;
                    /**
                     * @default ACTIVE
                     * @enum {string}
                     */
                    status?: "ACTIVE" | "DISABLED";
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        accountCode: string;
                        accountName: string;
                        accountType: string;
                        bankName: string | null;
                        accountNo: string | null;
                        currency: string;
                        openingBalance: string;
                        status: string;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        balance: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FundsController_updateAccount: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    accountName?: string;
                    /** @enum {string} */
                    accountType?: "BANK" | "CASH";
                    bankName?: (unknown | string) | "";
                    accountNo?: (unknown | string) | "";
                    currency?: string;
                    openingBalance?: string;
                    /** @enum {string} */
                    status?: "ACTIVE" | "DISABLED";
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        accountCode: string;
                        accountName: string;
                        accountType: string;
                        bankName: string | null;
                        accountNo: string | null;
                        currency: string;
                        openingBalance: string;
                        status: string;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        balance: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FundsController_listTransfers: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            legalEntityId: string | null;
                            transferNo: string;
                            /** Format: uuid */
                            fromAccountId: string;
                            /** Format: uuid */
                            toAccountId: string;
                            fromAccountName: string | null;
                            toAccountName: string | null;
                            amount: string;
                            transferDate: string;
                            remark: string | null;
                            createdBy: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FundsController_createTransfer: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    fromAccountId: string;
                    /** Format: uuid */
                    toAccountId: string;
                    amount: string;
                    /** Format: date */
                    transferDate: string;
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        transferNo: string;
                        /** Format: uuid */
                        fromAccountId: string;
                        /** Format: uuid */
                        toAccountId: string;
                        fromAccountName: string | null;
                        toAccountName: string | null;
                        amount: string;
                        transferDate: string;
                        remark: string | null;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FundsController_listStatement: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                accountId?: string;
                status?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            /** Format: uuid */
                            accountId: string;
                            accountName: string | null;
                            lineNo: number;
                            transactionDate: string;
                            direction: string;
                            amount: string;
                            counterpartyName: string | null;
                            summary: string | null;
                            bankRef: string | null;
                            status: string;
                            matchedPaymentId: string | null;
                            /** Format: date-time */
                            createdAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FundsController_importStatement: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    accountId: string;
                    lines: {
                        /** Format: date */
                        transactionDate: string;
                        /** @enum {string} */
                        direction: "IN" | "OUT";
                        amount: string;
                        counterpartyName?: (unknown | string) | "";
                        summary?: (unknown | string) | "";
                        bankRef?: (unknown | string) | "";
                    }[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        imported: number;
                        matched: number;
                        unmatched: number;
                        skipped: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FundsController_matchStatement: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    paymentId: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        /** Format: uuid */
                        accountId: string;
                        accountName: string | null;
                        lineNo: number;
                        transactionDate: string;
                        direction: string;
                        amount: string;
                        counterpartyName: string | null;
                        summary: string | null;
                        bankRef: string | null;
                        status: string;
                        matchedPaymentId: string | null;
                        /** Format: date-time */
                        createdAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FundsController_getSummary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        accountCount: number;
                        accountTotal: string;
                        totalInflow: string;
                        totalOutflow: string;
                        expectedInflow: string;
                        expectedOutflow: string;
                        projectedBalance: string;
                        monthly: {
                            month: string;
                            inflow: string;
                            outflow: string;
                            net: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FundsController_listRates: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            legalEntityId: string | null;
                            currency: string;
                            rate: string;
                            effectiveDate: string;
                            remark: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FundsController_upsertRate: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    currency: string;
                    rate: string;
                    /** Format: date */
                    effectiveDate: string;
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        legalEntityId: string | null;
                        currency: string;
                        rate: string;
                        effectiveDate: string;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PlanningController_mrp: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            materialId: string;
                            materialCode: string | null;
                            materialName: string | null;
                            uomCode: string | null;
                            standardPrice: string;
                            demand: string;
                            available: string;
                            inTransit: string;
                            shortage: string;
                            suggestedPurchase: string;
                        }[];
                        shortageItems: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PortalTokensController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            partyType: string;
                            /** Format: uuid */
                            partyId: string;
                            partyName: string | null;
                            token: string;
                            status: string;
                            expiresAt: string | null;
                            remark: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PortalTokensController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    partyType: "SUPPLIER" | "CUSTOMER";
                    /** Format: uuid */
                    partyId: string;
                    expiresAt?: (unknown | string) | "";
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        partyType: string;
                        /** Format: uuid */
                        partyId: string;
                        partyName: string | null;
                        token: string;
                        status: string;
                        expiresAt: string | null;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PortalTokensController_revoke: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        partyType: string;
                        /** Format: uuid */
                        partyId: string;
                        partyName: string | null;
                        token: string;
                        status: string;
                        expiresAt: string | null;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PortalPublicController_overview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                token: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        partyType: string;
                        partyName: string;
                        orders: {
                            /** Format: uuid */
                            id: string;
                            documentNo: string;
                            businessDate: string;
                            status: string;
                            totalAmount: string;
                            currency: string;
                            confirmed: boolean;
                        }[];
                        records: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            partyType: string;
                            /** Format: uuid */
                            partyId: string;
                            action: string;
                            orderType: string | null;
                            orderId: string | null;
                            orderNo: string | null;
                            remark: string | null;
                            /** Format: date-time */
                            createdAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PortalPublicController_confirmOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                token: string;
                orderId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        partyType: string;
                        /** Format: uuid */
                        partyId: string;
                        action: string;
                        orderType: string | null;
                        orderId: string | null;
                        orderNo: string | null;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        alreadyConfirmed: boolean;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PortalPublicController_confirmStatement: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                token: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        partyType: string;
                        /** Format: uuid */
                        partyId: string;
                        action: string;
                        orderType: string | null;
                        orderId: string | null;
                        orderNo: string | null;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PortalPublicController_feedback: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                token: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    orderNo?: (unknown | string) | "";
                    content: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        partyType: string;
                        /** Format: uuid */
                        partyId: string;
                        action: string;
                        orderType: string | null;
                        orderId: string | null;
                        orderNo: string | null;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    DataController_overview: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        customers: number;
                        suppliers: number;
                        materials: number;
                        salesOrders: number;
                        purchaseOrders: number;
                        inventoryBalances: number;
                        journalEntries: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    DataController_exportEntity: {
        parameters: {
            query?: {
                keyword?: string;
                status?: string;
            };
            header?: never;
            path: {
                entity: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": string;
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    DataController_listSources: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            code: string;
                            name: string;
                            sourceType: string;
                            url: string;
                            authType: string;
                            targetKind: string;
                            enabled: boolean;
                            hasToken: boolean;
                            remark: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    DataController_createSource: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    code: string;
                    name: string;
                    /** @enum {string} */
                    sourceType: "REST_JSON" | "CSV_URL";
                    /** Format: uri */
                    url: string;
                    /**
                     * @default NONE
                     * @enum {string}
                     */
                    authType?: "NONE" | "API_KEY" | "BEARER";
                    authToken?: (unknown | string) | "";
                    /** @enum {string} */
                    targetKind: "customers" | "suppliers" | "materials";
                    /** @default true */
                    enabled?: boolean;
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        code: string;
                        name: string;
                        sourceType: string;
                        url: string;
                        authType: string;
                        targetKind: string;
                        enabled: boolean;
                        hasToken: boolean;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    DataController_updateSource: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string;
                    /** @enum {string} */
                    sourceType?: "REST_JSON" | "CSV_URL";
                    /** Format: uri */
                    url?: string;
                    /** @enum {string} */
                    authType?: "NONE" | "API_KEY" | "BEARER";
                    authToken?: (unknown | string) | "";
                    /** @enum {string} */
                    targetKind?: "customers" | "suppliers" | "materials";
                    enabled?: boolean;
                    remark?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        code: string;
                        name: string;
                        sourceType: string;
                        url: string;
                        authType: string;
                        targetKind: string;
                        enabled: boolean;
                        hasToken: boolean;
                        remark: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    DataController_testSource: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        ok: boolean;
                        count?: number;
                        sample?: unknown[];
                        error?: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    DataController_syncSource: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        run: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            /** Format: uuid */
                            dataSourceId: string;
                            status: string;
                            fetched: number;
                            imported: number;
                            failed: number;
                            message: string | null;
                            /** Format: date-time */
                            createdAt: string;
                        };
                        result: {
                            total: number;
                            imported: number;
                            failed: number;
                            errors: {
                                index: number;
                                message: string;
                            }[];
                        } | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    DataController_listRuns: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            /** Format: uuid */
                            dataSourceId: string;
                            status: string;
                            fetched: number;
                            imported: number;
                            failed: number;
                            message: string | null;
                            /** Format: date-time */
                            createdAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PrintController_listTemplates: {
        parameters: {
            query?: {
                entityType?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string | null;
                            entityType: string;
                            name: string;
                            isSystem: boolean;
                            config: {
                                [key: string]: unknown;
                            };
                            /** Format: date-time */
                            createdAt: string | null;
                            /** Format: date-time */
                            updatedAt: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PrintController_createTemplate: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    entityType: "sales-order" | "purchase-order" | "expense-claim" | "journal-entry";
                    name: string;
                    config: {
                        title: string;
                        companyName?: (unknown | string) | "";
                        headerFields: {
                            label: string;
                            field: string;
                        }[];
                        lineColumns: {
                            label: string;
                            field: string;
                            /** @enum {string} */
                            align?: "left" | "right" | "center";
                        }[];
                        footerFields?: {
                            label: string;
                            field: string;
                        }[];
                        note?: (unknown | string) | "";
                    };
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        entityType: string;
                        name: string;
                        config: {
                            [key: string]: unknown;
                        };
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PrintController_deleteTemplate: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PrintController_updateTemplate: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string;
                    config?: {
                        title: string;
                        companyName?: (unknown | string) | "";
                        headerFields: {
                            label: string;
                            field: string;
                        }[];
                        lineColumns: {
                            label: string;
                            field: string;
                            /** @enum {string} */
                            align?: "left" | "right" | "center";
                        }[];
                        footerFields?: {
                            label: string;
                            field: string;
                        }[];
                        note?: (unknown | string) | "";
                    };
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        entityType: string;
                        name: string;
                        config: {
                            [key: string]: unknown;
                        };
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PrintController_render: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                entity: string;
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        entityType: string;
                        /** Format: uuid */
                        entityId: string;
                        entityNo: string;
                        data: {
                            [key: string]: string;
                        };
                        lines: {
                            [key: string]: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    PrintController_recordPrint: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    entityType: "sales-order" | "purchase-order" | "expense-claim" | "journal-entry";
                    /** Format: uuid */
                    entityId: string;
                    /** Format: uuid */
                    templateId?: string | null;
                    templateName?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        templateId: string | null;
                        templateName: string | null;
                        entityType: string;
                        /** Format: uuid */
                        entityId: string;
                        entityNo: string | null;
                        printedBy: string | null;
                        /** Format: date-time */
                        printedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AttachmentController_overview: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        totalFiles: number;
                        totalSize: number;
                        byType: {
                            entityType: string;
                            count: number;
                            size: number;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AttachmentController_listAll: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                keyword?: string;
                entityType?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            entityType: string;
                            /** Format: uuid */
                            entityId: string;
                            fileName: string;
                            mimeType: string;
                            size: number;
                            uploadedBy: string | null;
                            uploadedByName?: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            entityNo: string | null;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AttachmentController_list: {
        parameters: {
            query?: {
                entityType?: string;
                entityId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            entityType: string;
                            /** Format: uuid */
                            entityId: string;
                            fileName: string;
                            mimeType: string;
                            size: number;
                            uploadedBy: string | null;
                            uploadedByName?: string | null;
                            /** Format: date-time */
                            createdAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AttachmentController_upload: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    entityType: "sales-order" | "purchase-order" | "expense-claim" | "journal-entry" | "customer" | "supplier" | "material" | "contract" | "project" | "budget" | "inspection" | "asset" | "employee" | "bom" | "production-order" | "store" | "ecommerce-order" | "crm-lead" | "crm-opportunity" | "crm-activity";
                    /** Format: uuid */
                    entityId: string;
                    fileName: string;
                    mimeType?: (unknown | string) | "";
                    contentBase64: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        entityType: string;
                        /** Format: uuid */
                        entityId: string;
                        fileName: string;
                        mimeType: string;
                        size: number;
                        uploadedBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AttachmentController_download: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": string;
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AttachmentController_remove: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SchedulerController_listJobs: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            jobCode: string;
                            jobName: string;
                            description: string | null;
                            intervalSeconds: number;
                            enabled: boolean;
                            /** Format: date-time */
                            lastRunAt: string | null;
                            lastStatus: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SchedulerController_listRuns: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            jobCode: string;
                            triggerType: string;
                            status: string;
                            /** Format: date-time */
                            startedAt: string;
                            /** Format: date-time */
                            finishedAt: string | null;
                            durationMs: number | null;
                            message: string | null;
                            triggeredBy: string | null;
                            result: {
                                [key: string]: unknown;
                            } | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SchedulerController_updateJob: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    enabled?: boolean;
                    intervalSeconds?: number;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        jobCode: string;
                        jobName: string;
                        description: string | null;
                        intervalSeconds: number;
                        enabled: boolean;
                        /** Format: date-time */
                        lastRunAt: string | null;
                        lastStatus: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SchedulerController_run: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        jobCode: string;
                        triggerType: string;
                        status: string;
                        /** Format: date-time */
                        startedAt: string;
                        /** Format: date-time */
                        finishedAt: string | null;
                        durationMs: number | null;
                        message: string | null;
                        triggeredBy: string | null;
                        result: {
                            [key: string]: unknown;
                        } | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SubscriptionController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            name: string;
                            reportType: string;
                            intervalMinutes: number;
                            enabled: boolean;
                            /** Format: date-time */
                            lastRunAt: string | null;
                            createdBy: string | null;
                            createdByName?: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SubscriptionController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                    /** @enum {string} */
                    reportType: "SALES_SUMMARY" | "PURCHASE_SUMMARY" | "INVENTORY_SUMMARY" | "TAX_SUMMARY";
                    /** @default 1440 */
                    intervalMinutes?: number;
                    /** @default true */
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        name: string;
                        reportType: string;
                        intervalMinutes: number;
                        enabled: boolean;
                        /** Format: date-time */
                        lastRunAt: string | null;
                        createdBy: string | null;
                        createdByName?: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SubscriptionController_remove: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SubscriptionController_update: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string;
                    intervalMinutes?: number;
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        name: string;
                        reportType: string;
                        intervalMinutes: number;
                        enabled: boolean;
                        /** Format: date-time */
                        lastRunAt: string | null;
                        createdBy: string | null;
                        createdByName?: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    SubscriptionController_run: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                        title: string;
                        content: string;
                        /** Format: date-time */
                        sentAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AutomationController_listRules: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            name: string;
                            triggerType: string;
                            conditions: {
                                [key: string]: unknown;
                            } | null;
                            actionType: string;
                            enabled: boolean;
                            runCount: number;
                            /** Format: date-time */
                            lastRunAt: string | null;
                            createdBy: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AutomationController_createRule: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                    /** @enum {string} */
                    triggerType: "SALES_ORDER_APPROVED" | "PURCHASE_ORDER_APPROVED" | "SALES_ORDER_COMPLETED" | "PURCHASE_ORDER_COMPLETED" | "INVOICE_ISSUED" | "PAYMENT_REGISTERED";
                    /** @enum {string} */
                    actionType: "NOTIFY" | "AUTO_INVOICE";
                    conditions?: {
                        minAmount?: (unknown | string) | "";
                        maxAmount?: (unknown | string) | "";
                    };
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        name: string;
                        triggerType: string;
                        conditions: {
                            [key: string]: unknown;
                        } | null;
                        actionType: string;
                        enabled: boolean;
                        runCount: number;
                        /** Format: date-time */
                        lastRunAt: string | null;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AutomationController_deleteRule: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AutomationController_updateRule: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string;
                    conditions?: {
                        minAmount?: (unknown | string) | "";
                        maxAmount?: (unknown | string) | "";
                    };
                    /** @enum {string} */
                    actionType?: "NOTIFY" | "AUTO_INVOICE";
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        name: string;
                        triggerType: string;
                        conditions: {
                            [key: string]: unknown;
                        } | null;
                        actionType: string;
                        enabled: boolean;
                        runCount: number;
                        /** Format: date-time */
                        lastRunAt: string | null;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AutomationController_listRuns: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                kind?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            ruleId: string | null;
                            ruleName: string;
                            kind: string;
                            triggerType: string | null;
                            entityType: string | null;
                            entityId: string | null;
                            entityNo: string | null;
                            actionType: string;
                            status: string;
                            message: string | null;
                            /** Format: date-time */
                            createdAt: string;
                        }[];
                        page: number;
                        size: number;
                        total: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AutomationController_listPolicies: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            /** Format: uuid */
                            warehouseId: string;
                            warehouseName?: string | null;
                            /** Format: uuid */
                            materialId: string;
                            materialCode?: string | null;
                            materialName?: string | null;
                            uomCode?: string | null;
                            /** Format: uuid */
                            supplierId: string;
                            supplierName?: string | null;
                            minQty: string;
                            maxQty: string;
                            enabled: boolean;
                            /** Format: date-time */
                            lastTriggeredAt?: string | null;
                            createdBy?: string | null;
                            /** Format: date-time */
                            createdAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AutomationController_createPolicy: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    warehouseId: string;
                    /** Format: uuid */
                    materialId: string;
                    /** Format: uuid */
                    supplierId: string;
                    minQty: string;
                    maxQty: string;
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        /** Format: uuid */
                        warehouseId: string;
                        warehouseName?: string | null;
                        /** Format: uuid */
                        materialId: string;
                        materialCode?: string | null;
                        materialName?: string | null;
                        uomCode?: string | null;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName?: string | null;
                        minQty: string;
                        maxQty: string;
                        enabled: boolean;
                        /** Format: date-time */
                        lastTriggeredAt?: string | null;
                        createdBy?: string | null;
                        /** Format: date-time */
                        createdAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AutomationController_deletePolicy: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AutomationController_updatePolicy: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    supplierId?: string;
                    minQty?: string;
                    maxQty?: string;
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        /** Format: uuid */
                        warehouseId: string;
                        warehouseName?: string | null;
                        /** Format: uuid */
                        materialId: string;
                        materialCode?: string | null;
                        materialName?: string | null;
                        uomCode?: string | null;
                        /** Format: uuid */
                        supplierId: string;
                        supplierName?: string | null;
                        minQty: string;
                        maxQty: string;
                        enabled: boolean;
                        /** Format: date-time */
                        lastTriggeredAt?: string | null;
                        createdBy?: string | null;
                        /** Format: date-time */
                        createdAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    AutomationController_runReplenish: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        checked: number;
                        triggered: number;
                        skipped: number;
                        failed: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InsightsController_search: {
        parameters: {
            query?: {
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        keyword: string;
                        total: number;
                        groups: {
                            kind: string;
                            kindLabel: string;
                            items: {
                                kind: string;
                                kindLabel: string;
                                /** Format: uuid */
                                id: string;
                                title: string;
                                subtitle: string;
                                link: string;
                            }[];
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    InsightsController_briefing: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: date-time */
                        generatedAt: string;
                        period: string;
                        metrics: {
                            label: string;
                            current: string;
                            previous: string | null;
                            changeRate: string | null;
                            unit: string;
                        }[];
                        highlights: {
                            severity: string;
                            title: string;
                            detail: string;
                            link: string;
                        }[];
                        risks: {
                            severity: string;
                            title: string;
                            detail: string;
                            link: string;
                        }[];
                        todos: {
                            severity: string;
                            title: string;
                            detail: string;
                            link: string;
                        }[];
                        summary: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    BiController_overview: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: date-time */
                        generatedAt: string;
                        period: {
                            from: string;
                            to: string;
                            months: string[];
                        };
                        sales: {
                            trend: {
                                month: string;
                                amount: string;
                            }[];
                            statusCounts: {
                                status: string;
                                count: number;
                            }[];
                            topCustomers: {
                                name: string;
                                amount: string;
                                orders: number;
                            }[];
                        } | null;
                        purchase: {
                            trend: {
                                month: string;
                                amount: string;
                            }[];
                            statusCounts: {
                                status: string;
                                count: number;
                            }[];
                            topSuppliers: {
                                name: string;
                                amount: string;
                                orders: number;
                            }[];
                        } | null;
                        finance: {
                            receivableTotal: string;
                            receivedTotal: string;
                            receivableOutstanding: string;
                            payableTotal: string;
                            paidTotal: string;
                            payableOutstanding: string;
                            collectionRate: string;
                            mixedCurrency: boolean;
                            receivablesAging: {
                                bucket: string;
                                amount: string;
                            }[];
                            payablesAging: {
                                bucket: string;
                                amount: string;
                            }[];
                        } | null;
                        inventory: {
                            totalValue: string;
                            warehouseValues: {
                                warehouseName: string;
                                value: string;
                                qty: string;
                            }[];
                            lowStock: {
                                warehouseName: string | null;
                                materialCode: string | null;
                                materialName: string | null;
                                qty: string;
                                reservedQty: string;
                                available: string;
                            }[];
                            summary: {
                                warehouseCount: number;
                                balanceCount: number;
                                transactionCount: number;
                                lowStockCount: number;
                                quantityByUnit: {
                                    unit: string;
                                    quantity: string;
                                }[];
                            };
                        } | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    CustomFieldController_listDefinitions: {
        parameters: {
            query?: {
                objectType?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            objectType: string;
                            fieldCode: string;
                            fieldName: string;
                            fieldType: string;
                            required: boolean;
                            options: string[] | null;
                            sortOrder: number;
                            enabled: boolean;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    CustomFieldController_createDefinition: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    objectType: "customer" | "supplier" | "material" | "contract" | "project" | "budget" | "inspection" | "asset" | "employee" | "bom" | "production-order" | "store" | "ecommerce-order" | "crm-lead" | "crm-opportunity" | "crm-activity";
                    fieldCode: string;
                    fieldName: string;
                    /** @enum {string} */
                    fieldType: "TEXT" | "NUMBER" | "DATE" | "BOOLEAN" | "SELECT";
                    required?: boolean;
                    options?: string[];
                    sortOrder?: number;
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        objectType: string;
                        fieldCode: string;
                        fieldName: string;
                        fieldType: string;
                        required: boolean;
                        options: string[] | null;
                        sortOrder: number;
                        enabled: boolean;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    CustomFieldController_deleteDefinition: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    CustomFieldController_updateDefinition: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    fieldName?: string;
                    /** @enum {string} */
                    fieldType?: "TEXT" | "NUMBER" | "DATE" | "BOOLEAN" | "SELECT";
                    required?: boolean;
                    options?: string[];
                    sortOrder?: number;
                    enabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        objectType: string;
                        fieldCode: string;
                        fieldName: string;
                        fieldType: string;
                        required: boolean;
                        options: string[] | null;
                        sortOrder: number;
                        enabled: boolean;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    CustomFieldController_getValues: {
        parameters: {
            query?: {
                objectType?: string;
                objectId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        values: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    CustomFieldController_setValues: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    objectType: "customer" | "supplier" | "material" | "contract" | "project" | "budget" | "inspection" | "asset" | "employee" | "bom" | "production-order" | "store" | "ecommerce-order" | "crm-lead" | "crm-opportunity" | "crm-activity";
                    /** Format: uuid */
                    objectId: string;
                    values: {
                        [key: string]: unknown;
                    };
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        values: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    BackupController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            tenantId: string;
                            fileName: string;
                            size: number;
                            note: string | null;
                            tableCounts?: {
                                [key: string]: number;
                            } | null;
                            createdBy: string | null;
                            createdByName?: string | null;
                            /** Format: date-time */
                            createdAt: string;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    BackupController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    note?: (unknown | string) | "";
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        tenantId: string;
                        fileName: string;
                        size: number;
                        note: string | null;
                        tableCounts?: {
                            [key: string]: number;
                        } | null;
                        createdBy: string | null;
                        /** Format: date-time */
                        createdAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    BackupController_download: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": string;
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    BackupController_restore: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                        restoredTables: number;
                        restoredRows: number;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    BackupController_remove: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IntegrationController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            provider: string;
                            name: string;
                            description: string;
                            fields: {
                                key: string;
                                label: string;
                                secret?: boolean;
                                placeholder?: string | null;
                            }[];
                            config: {
                                [key: string]: unknown;
                            };
                            enabled: boolean;
                            hasSecrets: boolean;
                            configuredSecrets: string[];
                            /** Format: date-time */
                            lastTestAt: string | null;
                            lastTestStatus: string | null;
                            /** Format: date-time */
                            updatedAt: string | null;
                        }[];
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IntegrationController_reset: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                provider: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        ok: true;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IntegrationController_update: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                provider: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    enabled?: boolean;
                    config?: {
                        [key: string]: unknown;
                    };
                    secrets?: {
                        [key: string]: string;
                    };
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        provider: string;
                        name: string;
                        description: string;
                        fields: {
                            key: string;
                            label: string;
                            secret?: boolean;
                            placeholder?: string | null;
                        }[];
                        config: {
                            [key: string]: unknown;
                        };
                        enabled: boolean;
                        hasSecrets: boolean;
                        configuredSecrets: string[];
                        /** Format: date-time */
                        lastTestAt: string | null;
                        lastTestStatus: string | null;
                        /** Format: date-time */
                        updatedAt: string | null;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    IntegrationController_test: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                provider: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        ok: boolean;
                        message: string;
                        /** Format: date-time */
                        testedAt: string;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFinanceController_currencySummary: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFinanceController_auxiliaryBalance: {
        parameters: {
            query?: {
                dimension?: string;
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFinanceController_settings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFinanceController_updateSettings: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFinanceController_settlements: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                direction?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFinanceController_createSettlement: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFinanceController_reverseSettlement: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFinanceController_advances: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFinanceController_createAdvance: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFinanceController_applyAdvance: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapTaxController_codes: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapTaxController_createCode: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapTaxController_updateCode: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapTaxController_calc: {
        parameters: {
            query?: {
                amount?: string;
                rate?: string;
                inclusive?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapTaxController_filings: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapTaxController_generate: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapTaxController_file: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFundsController_plans: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFundsController_createPlan: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFundsController_updatePlan: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFundsController_cashForecast: {
        parameters: {
            query?: {
                from?: string;
                months?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFundsController_batches: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFundsController_createBatch: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFundsController_submitBatch: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapFundsController_confirmBatch: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPurchaseController_inquiries: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPurchaseController_createInquiry: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPurchaseController_inquiry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPurchaseController_addQuote: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPurchaseController_selectQuote: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPurchaseController_evaluations: {
        parameters: {
            query?: {
                supplierId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPurchaseController_createEvaluation: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPurchaseController_revisions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapManufacturingController_workCenters: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapManufacturingController_createWorkCenter: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapManufacturingController_calendar: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapManufacturingController_setCalendar: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapManufacturingController_routings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapManufacturingController_createRouting: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapManufacturingController_routing: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapManufacturingController_addOperation: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapManufacturingController_productionReports: {
        parameters: {
            query?: {
                productionOrderId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapManufacturingController_createProductionReport: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapInventoryController_locations: {
        parameters: {
            query?: {
                warehouseId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapInventoryController_createLocation: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapInventoryController_serials: {
        parameters: {
            query?: {
                materialId?: string;
                status?: string;
                keyword?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapInventoryController_createSerial: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapInventoryController_updateSerial: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapSalesController_priceLists: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapSalesController_createPriceList: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapSalesController_addPriceItem: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapSalesController_priceLookup: {
        parameters: {
            query?: {
                materialId?: string;
                customerId?: string;
                quantity?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapSalesController_discountPolicies: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapSalesController_createDiscountPolicy: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapSalesController_marginEvaluate: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapSalesController_marginApprove: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_assetTransfers: {
        parameters: {
            query?: {
                assetId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_createAssetTransfer: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_assetCounts: {
        parameters: {
            query?: {
                assetId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_createAssetCount: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_assetRepairs: {
        parameters: {
            query?: {
                assetId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_createAssetRepair: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_shiftSchedules: {
        parameters: {
            query?: {
                workDate?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_createShiftSchedule: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_leaveRequests: {
        parameters: {
            query?: {
                employeeNo?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_createLeaveRequest: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_milestones: {
        parameters: {
            query?: {
                projectId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_createMilestone: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_timesheets: {
        parameters: {
            query?: {
                projectId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_createTimesheet: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_promotions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_createPromotion: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_reconciliations: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_createReconciliation: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_portalAsns: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapExtendedController_createPortalAsn: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPlatformController_apiTokens: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPlatformController_createApiToken: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPlatformController_revokeApiToken: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPlatformController_ssoConfigs: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPlatformController_createSsoConfig: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPlatformController_updateSsoConfig: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPlatformController_roleScope: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    GapPlatformController_updateRoleScope: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_previewFx: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_listFx: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_createFx: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_translatedTrialBalance: {
        parameters: {
            query?: {
                period?: string;
                currency?: string;
                historicalRates?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_budgetLines: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_saveBudgetLines: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_budgetAdjustments: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_adjustBudget: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_budgetExecution: {
        parameters: {
            query?: {
                year?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_aging: {
        parameters: {
            query?: {
                asOfDate?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_listProvisions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_createProvision: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_listCollectionTasks: {
        parameters: {
            query?: {
                status?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_createCollectionTask: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_addCollectionRecord: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_listStandardCosts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_upsertStandardCost: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_costVariance: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_costCenters: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_createCostCenter: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_profitCenters: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_createProfitCenter: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_assignAccountCenters: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_responsibilityReport: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_taxSuggestions: {
        parameters: {
            query?: {
                fiscalYear?: string;
                revenueAmount?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_listIncomeTax: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_createIncomeTax: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_listInputTaxTransfers: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_createInputTaxTransfer: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_listTaxSurcharges: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_calculateTaxSurcharge: {
        parameters: {
            query?: never;
            header: {
                /** @description 同源浏览器写请求防护头，所有写接口包括登录和门户均必填 */
                "X-Nexus-CSRF": "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_equityChanges: {
        parameters: {
            query?: {
                year?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
    FinanceDepthController_indirectCashFlow: {
        parameters: {
            query?: {
                period?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description 请求失败 */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code?: string;
                        message: string | string[];
                    };
                };
            };
        };
    };
}
