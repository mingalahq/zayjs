// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { FormEvent, ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useOnboarding } from "@/features/onboarding/hooks/useOnboarding";

const { create, toast } = vi.hoisted(() => ({
  create: vi.fn(async (_product: unknown) => ({})),
  toast: { warning: vi.fn(), success: vi.fn(), error: vi.fn() },
}));

vi.mock("@zay/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@zay/ui")>()),
  useToast: () => ({ toast }),
}));
vi.mock("@/features/products/api/products.api", () => ({ productsApi: { create } }));
vi.mock("@/features/settings/hooks/useSettings", () => ({
  useRegionMutations: () => ({ saveMutation: {} }),
  useRegionsList: () => ({}),
  useSalesChannelsList: () => ({}),
  useStoreSettings: () => ({}),
  useUpdateStoreSettings: () => ({ mutateAsync: vi.fn(async () => ({})) }),
}));

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

async function submitPrice(price: string) {
  const { result } = renderHook(() => useOnboarding(), { wrapper: Wrapper });

  await act(async () => {
    result.current.form.setValue("defaultCurrency", "usd");
    result.current.form.setValue("productTitle", "Tee");
    result.current.form.setValue("productPrice", price);
    await result.current.handleCreateProduct({ preventDefault: () => {} } as FormEvent);
  });
}

describe("onboarding product price", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(["1e308", "1e21", "-1", "abc"])("warns and saves nothing for %s", async (price) => {
    await submitPrice(price);

    expect(toast.warning).toHaveBeenCalledWith("Enter a valid product price.");
    expect(create).not.toHaveBeenCalled();
  });

  it("saves a normal price in minor units", async () => {
    await submitPrice("29.99");

    expect(create.mock.calls[0]?.[0]).toMatchObject({
      variants: [{ prices: [{ currencyCode: "usd", amount: 2999 }] }],
    });
  });
});
