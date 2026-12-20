import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { customersApi } from "../api/customers.api";

export function useCustomersList(
  params: Parameters<typeof customersApi.list>[0] = {},
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.customers.list(params as Record<string, unknown>),
    queryFn: () => customersApi.list(params),
    enabled,
  });
}

export function useCustomerDetail(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.customers.detail(id ?? ""),
    queryFn: () => customersApi.retrieve(id!),
    enabled: Boolean(id),
  });
}

export function useCreateCustomer() {
  return useAppMutation({
    mutationFn: customersApi.create,
    invalidateKeys: [queryKeys.customers.all()],
    successMessage: "Customer created successfully.",
    errorMessage: "Unable to create customer.",
  });
}

export function useCustomerDetailActions(id: string) {
  const updateMutation = useAppMutation({
    mutationFn: (payload: Parameters<typeof customersApi.update>[1]) =>
      customersApi.update(id, payload),
    invalidateKeys: [queryKeys.customers.all()],
    successMessage: "Customer updated successfully.",
    errorMessage: "Unable to update customer.",
  });

  const addAddressMutation = useAppMutation({
    mutationFn: (payload: Parameters<typeof customersApi.addAddress>[1]) =>
      customersApi.addAddress(id, payload),
    invalidateKeys: [queryKeys.customers.detail(id)],
    successMessage: "Address added successfully.",
    errorMessage: "Unable to add address.",
  });

  const deleteMutation = useAppMutation({
    mutationFn: () => customersApi.delete(id),
    invalidateKeys: [queryKeys.customers.all()],
    successMessage: "Customer deleted successfully.",
    errorMessage: "Unable to delete customer.",
  });

  return { updateMutation, addAddressMutation, deleteMutation };
}

export function useCustomerGroups(
  params: { q?: string; sort?: string; direction?: "asc" | "desc" } = {},
) {
  return useQuery({
    queryKey: [...queryKeys.customers.groups(), params],
    queryFn: () => customersApi.listGroups(params),
  });
}

export function useCustomerGroupMutations() {
  const createGroupMutation = useAppMutation({
    mutationFn: customersApi.createGroup,
    invalidateKeys: [queryKeys.customers.groups()],
    successMessage: "Customer group created successfully.",
    errorMessage: "Unable to create customer group.",
  });

  const assignMutation = useAppMutation({
    mutationFn: (vars: { groupId: string; customerId: string }) =>
      customersApi.assignToGroup(vars.groupId, [vars.customerId]),
    invalidateKeys: [queryKeys.customers.all()],
    successMessage: "Customer added to group successfully.",
    errorMessage: "Unable to assign customer to group.",
  });

  return { createGroupMutation, assignMutation };
}
