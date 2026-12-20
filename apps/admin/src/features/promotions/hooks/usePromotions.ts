import { useQuery } from "@tanstack/react-query";
import type { PromotionDTO } from "@zay/types";
import { queryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { promotionsApi, type UpsertPromotionPayload } from "../api/promotions.api";

export function usePromotionsList(params: Parameters<typeof promotionsApi.list>[0] = {}) {
  return useQuery({
    queryKey: [...queryKeys.promotions.all(), params],
    queryFn: () => promotionsApi.list(params),
  });
}

export function usePromotionMutations() {
  const invalidateKeys = [queryKeys.promotions.all()];

  const saveMutation = useAppMutation({
    mutationFn: (vars: { id?: string; payload: UpsertPromotionPayload }) =>
      vars.id ? promotionsApi.update(vars.id, vars.payload) : promotionsApi.create(vars.payload),
    invalidateKeys,
    successMessage: (_, vars) =>
      vars.id ? "Promotion updated successfully." : "Promotion created successfully.",
    errorMessage: "Unable to save promotion.",
  });

  const toggleMutation = useAppMutation({
    mutationFn: (promo: PromotionDTO) =>
      promotionsApi.update(promo.id, {
        status: promo.status === "active" ? "inactive" : "active",
      }),
    invalidateKeys,
    successMessage: "Promotion status updated successfully.",
    errorMessage: "Unable to update promotion status.",
  });

  const deleteMutation = useAppMutation({
    mutationFn: promotionsApi.delete,
    invalidateKeys,
    successMessage: "Promotion deleted successfully.",
    errorMessage: "Unable to delete promotion.",
  });

  return { saveMutation, toggleMutation, deleteMutation };
}
