import { useQuery } from "@tanstack/react-query";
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
import { queryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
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
  const updateRolesMutation = useAppMutation({
    mutationFn: (vars: { id: string; roleIds: string[] }) =>
      operationsApi.updateUserRoles(vars.id, vars.roleIds),
    invalidateKeys: [queryKeys.settings.users()],
    successMessage: "User roles updated successfully.",
    errorMessage: "Unable to update user roles.",
  });

  const deleteUserMutation = useAppMutation({
    mutationFn: operationsApi.deleteUser,
    invalidateKeys: [queryKeys.settings.users()],
    successMessage: "User removed successfully.",
    errorMessage: "Unable to remove user.",
  });

  const createInviteMutation = useAppMutation({
    mutationFn: (payload: CreateInviteInput) => operationsApi.createInvite(payload),
    invalidateKeys: [queryKeys.settings.invites()],
    successMessage: "Invitation created successfully.",
    errorMessage: "Unable to create invitation.",
  });

  const deleteInviteMutation = useAppMutation({
    mutationFn: operationsApi.deleteInvite,
    invalidateKeys: [queryKeys.settings.invites()],
    successMessage: "Invitation revoked.",
    errorMessage: "Unable to revoke invitation.",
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
  const invalidateKeys = [queryKeys.settings.taxRegions()];

  const createRegionMutation = useAppMutation({
    mutationFn: (payload: CreateTaxRegionInput) => operationsApi.createTaxRegion(payload),
    invalidateKeys,
    successMessage: "Tax region created successfully.",
    errorMessage: "Unable to create tax region.",
  });

  const updateRegionMutation = useAppMutation({
    mutationFn: (vars: { id: string; payload: UpdateTaxRegionInput }) =>
      operationsApi.updateTaxRegion(vars.id, vars.payload),
    invalidateKeys,
    successMessage: "Tax region updated successfully.",
    errorMessage: "Unable to update tax region.",
  });

  const deleteRegionMutation = useAppMutation({
    mutationFn: operationsApi.deleteTaxRegion,
    invalidateKeys,
    successMessage: "Tax region deleted successfully.",
    errorMessage: "Unable to delete tax region.",
  });

  const createRateMutation = useAppMutation({
    mutationFn: (vars: { regionId: string; payload: CreateTaxRateInput }) =>
      operationsApi.createTaxRate(vars.regionId, vars.payload),
    invalidateKeys,
    successMessage: "Tax rate added successfully.",
    errorMessage: "Unable to add tax rate.",
  });

  const deleteRateMutation = useAppMutation({
    mutationFn: (vars: { regionId: string; rateId: string }) =>
      operationsApi.deleteTaxRate(vars.regionId, vars.rateId),
    invalidateKeys,
    successMessage: "Tax rate removed successfully.",
    errorMessage: "Unable to remove tax rate.",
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
  const invalidateKeys = [
    queryKeys.settings.shippingProfiles(),
    queryKeys.settings.fulfillmentSets(),
  ];

  const createProfileMutation = useAppMutation({
    mutationFn: (payload: CreateShippingProfileInput) =>
      operationsApi.createShippingProfile(payload),
    invalidateKeys,
    successMessage: "Shipping profile created successfully.",
    errorMessage: "Unable to create shipping profile.",
  });

  const deleteProfileMutation = useAppMutation({
    mutationFn: operationsApi.deleteShippingProfile,
    invalidateKeys,
    successMessage: "Shipping profile deleted successfully.",
    errorMessage: "Unable to delete shipping profile.",
  });

  const createSetMutation = useAppMutation({
    mutationFn: (payload: CreateFulfillmentSetInput & { stockLocationId?: string }) =>
      operationsApi.createFulfillmentSet(payload),
    invalidateKeys,
    successMessage: "Fulfillment set created successfully.",
    errorMessage: "Unable to create fulfillment set.",
  });

  const deleteSetMutation = useAppMutation({
    mutationFn: operationsApi.deleteFulfillmentSet,
    invalidateKeys,
    successMessage: "Fulfillment set deleted successfully.",
    errorMessage: "Unable to delete fulfillment set.",
  });

  const createZoneMutation = useAppMutation({
    mutationFn: (vars: { fulfillmentSetId: string; payload: CreateServiceZoneInput }) =>
      operationsApi.createServiceZone(vars.fulfillmentSetId, vars.payload),
    invalidateKeys,
    successMessage: "Service zone added successfully.",
    errorMessage: "Unable to add service zone.",
  });

  const deleteZoneMutation = useAppMutation({
    mutationFn: (vars: { fulfillmentSetId: string; zoneId: string }) =>
      operationsApi.deleteServiceZone(vars.fulfillmentSetId, vars.zoneId),
    invalidateKeys,
    successMessage: "Service zone removed successfully.",
    errorMessage: "Unable to remove service zone.",
  });

  const createOptionMutation = useAppMutation({
    mutationFn: (payload: CreateShippingOptionInput) => operationsApi.createShippingOption(payload),
    invalidateKeys,
    successMessage: "Shipping option created successfully.",
    errorMessage: "Unable to create shipping option.",
  });

  const deleteOptionMutation = useAppMutation({
    mutationFn: operationsApi.deleteShippingOption,
    invalidateKeys,
    successMessage: "Shipping option deleted successfully.",
    errorMessage: "Unable to delete shipping option.",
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
