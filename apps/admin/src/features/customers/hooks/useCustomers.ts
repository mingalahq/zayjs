import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@zay/ui";
import { queryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";
import { customersApi } from "../api/customers.api";

export function useCustomersList(
  params: {
    q?: string;
    limit?: number;
    offset?: number;
    sort?: string;
    direction?: "asc" | "desc";
  },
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
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: customersApi.create,
    onSuccess: () => {
      toast.success("Customer created successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.all() });
    },
    onError: (err) =>
      toast.error("Unable to create customer.", { description: getErrorMessage(err) }),
  });
}

export function useCustomerDetailActions(id: string) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const updateMutation = useMutation({
    mutationFn: (payload: Parameters<typeof customersApi.update>[1]) =>
      customersApi.update(id, payload),
    onSuccess: () => {
      toast.success("Customer updated successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.all() });
    },
    onError: (err) =>
      toast.error("Unable to update customer.", { description: getErrorMessage(err) }),
  });

  const addAddressMutation = useMutation({
    mutationFn: (payload: Parameters<typeof customersApi.addAddress>[1]) =>
      customersApi.addAddress(id, payload),
    onSuccess: () => {
      toast.success("Address added successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.detail(id) });
    },
    onError: (err) => toast.error("Unable to add address.", { description: getErrorMessage(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: () => customersApi.delete(id),
    onSuccess: () => {
      toast.success("Customer deleted successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.all() });
    },
    onError: (err) =>
      toast.error("Unable to delete customer.", { description: getErrorMessage(err) }),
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
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const createGroupMutation = useMutation({
    mutationFn: customersApi.createGroup,
    onSuccess: () => {
      toast.success("Customer group created successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.groups() });
    },
    onError: (err) =>
      toast.error("Unable to create customer group.", { description: getErrorMessage(err) }),
  });

  const assignMutation = useMutation({
    mutationFn: (vars: { groupId: string; customerId: string }) =>
      customersApi.assignToGroup(vars.groupId, [vars.customerId]),
    onSuccess: () => {
      toast.success("Customer added to group successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.all() });
    },
    onError: (err) =>
      toast.error("Unable to assign customer to group.", {
        description: getErrorMessage(err),
      }),
  });

  return { createGroupMutation, assignMutation };
}
