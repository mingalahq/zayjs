# `@zay/admin-sdk`

Admin UI extension registry and RBAC permission helpers for `@zay/admin`, ZayJS plugins, and custom business modules.

## Overview

`@zay/admin-sdk` enables external ZayJS plugins and custom business modules to register Admin UI widgets into named `<PluginSlot />` / `<ModuleSlot />` zones, add sidebar routes, and gate UI visibility using wildcard-capable RBAC permissions.

## Responsibilities

- **Extension Registration**: `defineAdminExtension`, `defineModuleAdminExtension`, `PluginRegistryProvider`, `ModuleRegistryProvider`, `PluginSlot`, `ModuleSlot`, `collectZoneWidgets`, `collectAdminRoutes`, and `useAdminRoutes`.
- **RBAC Permission Helpers**: `RbacProvider`, `useRbac`, `useCanPermission`, `PermissionGate`, and `hasPermissionMatch` (supporting `*`, `<resource>:*`, and exact permissions).
- **Fault Isolation**: Every slot widget renders inside an error boundary with a built-in Retry action so extension errors cannot crash the host Admin Console.

## Usage

```tsx
import { defineAdminExtension, PermissionGate, PluginSlot } from "@zay/admin-sdk";

export const adminExtension = defineAdminExtension({
  pluginName: "@acme/order-sms",
  widgets: [
    {
      id: "order-sms.status",
      zone: "order.details.after",
      order: 50,
      requiredPermission: "orders:read",
      component: () => <div>SMS delivery status</div>,
    },
  ],
});

// Inside @zay/admin pages:
<PermissionGate permission="orders:read">
  <PluginSlot name="order.details.after" context={{ orderId }} />
</PermissionGate>;
```

## Development

```bash
pnpm --filter @zay/admin-sdk build
pnpm --filter @zay/admin-sdk typecheck
pnpm --filter @zay/admin-sdk test
```

## Related Modules

- [Root README](../../README.md)
- [`@zay/admin`](../../apps/admin/README.md)
- [`@zay/module-sdk`](../module-sdk/README.md)
