import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CreateFulfillmentSetInput,
  CreateInviteInput,
  CreateServiceZoneInput,
  CreateShippingOptionInput,
  CreateShippingProfileInput,
  CreateTaxRateInput,
  CreateTaxRegionInput,
  UpdateTaxRegionInput,
} from "@zay/types";
import { useToast } from "@zay/ui";
import { queryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";
import { operationsApi } from "../api/operations.api";

type ListParams = { q?: string; sort?: string; direction?: "asc" | "desc" };

export function useStaffUsers(params: ListParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.settings.users(), params],
    queryFn: () => operationsApi.listUsers(params),
  });
}

export function useStaffInvites(params: ListParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.settings.invites(), params],
    queryFn: () => operationsApi.listInvites(params),
  });
}

export function useTeamMutations() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const updateRolesMutation = useMutation({
    mutationFn: (vars: { id: string; roleIds: string[] }) =>
      operationsApi.updateUserRoles(vars.id, vars.roleIds),
    onSuccess: () => {
      toast.success("User roles updated successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.users() });
    },
    onError: (err) =>
      toast.error("Unable to update user roles.", { description: getErrorMessage(err) }),
  });

  const deleteUserMutation = useMutation({
    mutationFn: operationsApi.deleteUser,
    onSuccess: () => {
      toast.success("User removed successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.users() });
    },
    onError: (err) => toast.error("Unable to remove user.", { description: getErrorMessage(err) }),
  });

  const createInviteMutation = useMutation({
    mutationFn: (payload: CreateInviteInput) => operationsApi.createInvite(payload),
    onSuccess: () => {
      toast.success("Invitation created successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.invites() });
    },
    onError: (err) =>
      toast.error("Unable to create invitation.", { description: getErrorMessage(err) }),
  });

  const deleteInviteMutation = useMutation({
    mutationFn: operationsApi.deleteInvite,
    onSuccess: () => {
      toast.info("Invitation revoked.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.invites() });
    },
    onError: (err) =>
      toast.error("Unable to revoke invitation.", { description: getErrorMessage(err) }),
  });

  return {
    updateRolesMutation,
    deleteUserMutation,
    createInviteMutation,
    deleteInviteMutation,
  };
}

export function useTaxRegions(params: ListParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.settings.taxRegions(), params],
    queryFn: () => operationsApi.listTaxRegions(params),
  });
}

export function useTaxMutations() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.settings.taxRegions() });
  };

  const createRegionMutation = useMutation({
    mutationFn: (payload: CreateTaxRegionInput) => operationsApi.createTaxRegion(payload),
    onSuccess: () => {
      invalidate();
      toast.success("Tax region created successfully.");
    },
    onError: (err) =>
      toast.error("Unable to create tax region.", { description: getErrorMessage(err) }),
  });

  const updateRegionMutation = useMutation({
    mutationFn: (vars: { id: string; payload: UpdateTaxRegionInput }) =>
      operationsApi.updateTaxRegion(vars.id, vars.payload),
    onSuccess: () => {
      invalidate();
      toast.success("Tax region updated successfully.");
    },
    onError: (err) =>
      toast.error("Unable to update tax region.", { description: getErrorMessage(err) }),
  });

  const deleteRegionMutation = useMutation({
    mutationFn: operationsApi.deleteTaxRegion,
    onSuccess: () => {
      invalidate();
      toast.success("Tax region deleted successfully.");
    },
    onError: (err) =>
      toast.error("Unable to delete tax region.", { description: getErrorMessage(err) }),
  });

  const createRateMutation = useMutation({
    mutationFn: (vars: { regionId: string; payload: CreateTaxRateInput }) =>
      operationsApi.createTaxRate(vars.regionId, vars.payload),
    onSuccess: () => {
      invalidate();
      toast.success("Tax rate added successfully.");
    },
    onError: (err) => toast.error("Unable to add tax rate.", { description: getErrorMessage(err) }),
  });

  const deleteRateMutation = useMutation({
    mutationFn: (vars: { regionId: string; rateId: string }) =>
      operationsApi.deleteTaxRate(vars.regionId, vars.rateId),
    onSuccess: () => {
      invalidate();
      toast.success("Tax rate removed successfully.");
    },
    onError: (err) =>
      toast.error("Unable to remove tax rate.", { description: getErrorMessage(err) }),
  });

  return {
    createRegionMutation,
    updateRegionMutation,
    deleteRegionMutation,
    createRateMutation,
    deleteRateMutation,
  };
}

export function useShippingProfiles() {
  return useQuery({
    queryKey: queryKeys.settings.shippingProfiles(),
    queryFn: operationsApi.listShippingProfiles,
  });
}

export function useFulfillmentSets() {
  return useQuery({
    queryKey: queryKeys.settings.fulfillmentSets(),
    queryFn: operationsApi.listFulfillmentSets,
  });
}

export function useShippingMutations() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const invalidateAll = () => {
    void queryClient.invalidateQueries({
      queryKey: queryKeys.settings.shippingProfiles(),
    });
    void queryClient.invalidateQueries({
      queryKey: queryKeys.settings.fulfillmentSets(),
    });
  };

  const createProfileMutation = useMutation({
    mutationFn: (payload: CreateShippingProfileInput) =>
      operationsApi.createShippingProfile(payload),
    onSuccess: () => {
      invalidateAll();
      toast.success("Shipping profile created successfully.");
    },
    onError: (err) =>
      toast.error("Unable to create shipping profile.", {
        description: getErrorMessage(err),
      }),
  });

  const deleteProfileMutation = useMutation({
    mutationFn: operationsApi.deleteShippingProfile,
    onSuccess: () => {
      invalidateAll();
      toast.success("Shipping profile deleted successfully.");
    },
    onError: (err) =>
      toast.error("Unable to delete shipping profile.", {
        description: getErrorMessage(err),
      }),
  });

  const createSetMutation = useMutation({
    mutationFn: (payload: CreateFulfillmentSetInput & { stockLocationId?: string }) =>
      operationsApi.createFulfillmentSet(payload),
    onSuccess: () => {
      invalidateAll();
      toast.success("Fulfillment set created successfully.");
    },
    onError: (err) =>
      toast.error("Unable to create fulfillment set.", {
        description: getErrorMessage(err),
      }),
  });

  const deleteSetMutation = useMutation({
    mutationFn: operationsApi.deleteFulfillmentSet,
    onSuccess: () => {
      invalidateAll();
      toast.success("Fulfillment set deleted successfully.");
    },
    onError: (err) =>
      toast.error("Unable to delete fulfillment set.", {
        description: getErrorMessage(err),
      }),
  });

  const createZoneMutation = useMutation({
    mutationFn: (vars: { fulfillmentSetId: string; payload: CreateServiceZoneInput }) =>
      operationsApi.createServiceZone(vars.fulfillmentSetId, vars.payload),
    onSuccess: () => {
      invalidateAll();
      toast.success("Service zone added successfully.");
    },
    onError: (err) =>
      toast.error("Unable to add service zone.", { description: getErrorMessage(err) }),
  });

  const deleteZoneMutation = useMutation({
    mutationFn: (vars: { fulfillmentSetId: string; zoneId: string }) =>
      operationsApi.deleteServiceZone(vars.fulfillmentSetId, vars.zoneId),
    onSuccess: () => {
      invalidateAll();
      toast.success("Service zone removed successfully.");
    },
    onError: (err) =>
      toast.error("Unable to remove service zone.", { description: getErrorMessage(err) }),
  });

  const createOptionMutation = useMutation({
    mutationFn: (payload: CreateShippingOptionInput) => operationsApi.createShippingOption(payload),
    onSuccess: () => {
      invalidateAll();
      toast.success("Shipping option created successfully.");
    },
    onError: (err) =>
      toast.error("Unable to create shipping option.", {
        description: getErrorMessage(err),
      }),
  });

  const deleteOptionMutation = useMutation({
    mutationFn: operationsApi.deleteShippingOption,
    onSuccess: () => {
      invalidateAll();
      toast.success("Shipping option deleted successfully.");
    },
    onError: (err) =>
      toast.error("Unable to delete shipping option.", {
        description: getErrorMessage(err),
      }),
  });

  return {
    createProfileMutation,
    deleteProfileMutation,
    createSetMutation,
    deleteSetMutation,
    createZoneMutation,
    deleteZoneMutation,
    createOptionMutation,
    deleteOptionMutation,
  };
}
