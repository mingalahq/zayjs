import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PromotionDTO } from "@zay/types";
import { useToast } from "@zay/ui";
import { queryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";
import { promotionsApi, type UpsertPromotionPayload } from "../api/promotions.api";

export function usePromotionsList(
  params: {
    limit?: number;
    offset?: number;
    q?: string;
    status?: string;
    sort?: string;
    direction?: "asc" | "desc";
  } = {},
) {
  return useQuery({
    queryKey: [...queryKeys.promotions.all(), params],
    queryFn: () => promotionsApi.list(params),
  });
}

export function usePromotionMutations() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const saveMutation = useMutation({
    mutationFn: (vars: { id?: string; payload: UpsertPromotionPayload }) =>
      vars.id ? promotionsApi.update(vars.id, vars.payload) : promotionsApi.create(vars.payload),
    onSuccess: (_, vars) => {
      toast.success(
        vars.id ? "Promotion updated successfully." : "Promotion created successfully.",
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.promotions.all() });
    },
    onError: (err) =>
      toast.error("Unable to save promotion.", { description: getErrorMessage(err) }),
  });

  const toggleMutation = useMutation({
    mutationFn: (promo: PromotionDTO) =>
      promotionsApi.update(promo.id, {
        status: promo.status === "active" ? "inactive" : "active",
      }),
    onSuccess: () => {
      toast.success("Promotion status updated successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.promotions.all() });
    },
    onError: (err) =>
      toast.error("Unable to update promotion status.", {
        description: getErrorMessage(err),
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: promotionsApi.delete,
    onSuccess: () => {
      toast.success("Promotion deleted successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.promotions.all() });
    },
    onError: (err) =>
      toast.error("Unable to delete promotion.", { description: getErrorMessage(err) }),
  });

  return { saveMutation, toggleMutation, deleteMutation };
}
