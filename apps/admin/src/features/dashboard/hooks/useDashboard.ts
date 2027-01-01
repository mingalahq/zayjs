import { useQuery } from "@tanstack/react-query";
import { useOrdersList } from "@/features/orders/hooks/useOrders";
import { productsApi } from "@/features/products/api/products-api";
import { settingsApi } from "@/features/settings/api/settings-api";
import { queryKeys } from "@/shared/api/query-keys";

export function useDashboardData(permissions: {
  canOrders: boolean;
  canProducts: boolean;
  canSettings: boolean;
}) {
  const metaQuery = useQuery({
    queryKey: queryKeys.kernel.meta(),
    queryFn: settingsApi.getKernelMeta,
    enabled: permissions.canSettings,
  });

  const ordersQuery = useOrdersList({ limit: 5, offset: 0 }, permissions.canOrders);

  const productsQuery = useQuery({
    queryKey: queryKeys.products.list({ limit: 5, offset: 0 }),
    queryFn: () => productsApi.list({ limit: 5, offset: 0 }),
    enabled: permissions.canProducts,
  });

  const regionsQuery = useQuery({
    queryKey: queryKeys.settings.regions(),
    queryFn: settingsApi.listRegions,
    enabled: permissions.canSettings,
  });

  const channelsQuery = useQuery({
    queryKey: queryKeys.settings.salesChannels(),
    queryFn: settingsApi.listSalesChannels,
    enabled: permissions.canProducts,
  });

  return {
    metaQuery,
    ordersQuery,
    productsQuery,
    regionsQuery,
    channelsQuery,
  };
}
