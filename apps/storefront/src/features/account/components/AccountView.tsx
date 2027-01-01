"use client";

import {
  IconHeart as Heart,
  IconLogout as LogOut,
  IconMapPin as MapPin,
  IconPackage as Package,
  IconUser as User,
} from "@tabler/icons-react";
import { Button, Card, DialogModal, Skeleton } from "@zay/ui";
import { useState } from "react";
import { WishlistTab } from "@/features/wishlist/components/WishlistTab";
import { useWishlist } from "@/features/wishlist/hooks/useWishlist";
import { QueryErrorState } from "@/shared/components/QueryErrorState";
import { TruncatedText } from "@/shared/components/TruncatedText";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { formatPersonName } from "@/shared/lib/format";
import { useCustomerOrders, useCustomerProfile, useCustomerSession } from "../hooks/useAccount";
import { useAuthPanel, useSignOut } from "../hooks/useAccountAuth";
import { useProfileForm } from "../hooks/useProfile";
import { AddressesTab } from "./AddressesTab";
import { AuthPanel } from "./AuthPanel";
import { OrdersTab } from "./OrdersTab";
import { ProfileTab } from "./ProfileTab";

export function AccountView() {
  const [activeTab, setActiveTab] = useState<"orders" | "wishlist" | "addresses" | "profile">(
    "orders",
  );

  const signOutConfirm = useDisclosure();

  const auth = useAuthPanel();

  const sessionQuery = useCustomerSession();
  const user = sessionQuery.data ?? null;

  const ordersQuery = useCustomerOrders(user?.id);
  const wishlistQuery = useWishlist();
  const customerQuery = useCustomerProfile(user?.id);
  const customer = customerQuery.data ?? null;

  const profileForm = useProfileForm(customer);

  const signOutMutation = useSignOut({
    onSuccess: () => {
      signOutConfirm.close();
      auth.authForm.reset({ name: "", email: "", password: "" });
    },
  });

  if (sessionQuery.isLoading) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <Card className="space-y-4">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-24 w-full" />
        </Card>
      </main>
    );
  }

  if (sessionQuery.isError) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <QueryErrorState
          title="Unable to load your account"
          error={sessionQuery.error}
          onRetry={() => void sessionQuery.refetch()}
        />
      </main>
    );
  }

  if (!user) {
    return <AuthPanel auth={auth} />;
  }

  const orders = ordersQuery.data?.pages.flatMap((page) => page.orders) ?? [];
  const ordersCount = ordersQuery.data?.pages[0]?.count ?? orders.length;
  const addresses = customer?.addresses ?? [];
  const displayName = formatPersonName(
    customer?.firstName,
    customer?.lastName,
    user.name || "My Account",
  );

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:space-y-8 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200/70 pb-6">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-neutral-950 text-white">
            <User className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="min-w-0 text-xl font-semibold tracking-tight text-neutral-950 sm:text-2xl">
              <TruncatedText>{displayName}</TruncatedText>
            </h1>
            <TruncatedText className="text-xs text-neutral-500">{user.email}</TruncatedText>
          </div>
        </div>

        <Button
          size="sm"
          variant="secondary"
          disabled={signOutMutation.isPending}
          onClick={signOutConfirm.open}
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </Button>
      </div>

      <div
        role="tablist"
        aria-label="Account sections"
        className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-1"
      >
        {(
          [
            { id: "orders", label: `Orders (${ordersCount})`, icon: Package },
            ...(wishlistQuery.isAvailable
              ? [
                  {
                    id: "wishlist" as const,
                    label: `Wishlist (${wishlistQuery.count})`,
                    icon: Heart,
                  },
                ]
              : []),
            { id: "addresses", label: `Addresses (${addresses.length})`, icon: MapPin },
            { id: "profile", label: "Profile", icon: User },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;

          return (
            <button
              key={tab.id}
              id={`account-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`account-panel-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs font-medium transition ${
                active
                  ? "bg-neutral-950 text-white"
                  : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200/80 hover:text-neutral-950"
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === "orders" &&
        (ordersQuery.isError ? (
          <QueryErrorState
            title="Unable to load orders"
            error={ordersQuery.error}
            onRetry={() => void ordersQuery.refetch()}
          />
        ) : (
          <OrdersTab
            orders={orders}
            isLoading={ordersQuery.isLoading}
            hasMore={Boolean(ordersQuery.hasNextPage)}
            isFetchingMore={ordersQuery.isFetchingNextPage}
            onLoadMore={() => void ordersQuery.fetchNextPage()}
          />
        ))}

      {activeTab === "wishlist" &&
        (wishlistQuery.isError ? (
          <QueryErrorState
            title="Unable to load wishlist"
            error={wishlistQuery.error}
            onRetry={() => void wishlistQuery.refetch()}
          />
        ) : (
          <WishlistTab items={wishlistQuery.items} isLoading={wishlistQuery.isLoading} />
        ))}

      {activeTab === "addresses" &&
        (customerQuery.isError ? (
          <QueryErrorState
            title="Unable to load addresses"
            error={customerQuery.error}
            onRetry={() => void customerQuery.refetch()}
          />
        ) : (
          <AddressesTab customer={customer} isLoading={customerQuery.isLoading} />
        ))}

      {activeTab === "profile" &&
        (customerQuery.isError ? (
          <QueryErrorState
            title="Unable to load profile"
            error={customerQuery.error}
            onRetry={() => void customerQuery.refetch()}
          />
        ) : (
          <ProfileTab email={user.email} profileForm={profileForm} />
        ))}

      <DialogModal
        open={signOutConfirm.isOpen}
        onClose={() => !signOutMutation.isPending && signOutConfirm.close()}
        ariaLabel="Confirm sign out"
        className="max-w-sm"
      >
        <div className="space-y-4 p-5 sm:p-6">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-neutral-950">Sign out of your account?</h2>
            <p className="text-xs text-neutral-500">
              You can sign back in anytime to view your orders and shipment updates.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={signOutMutation.isPending}
              onClick={signOutConfirm.close}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="danger"
              disabled={signOutMutation.isPending}
              onClick={() => signOutMutation.mutate()}
            >
              {signOutMutation.isPending ? "Signing out..." : "Sign out"}
            </Button>
          </div>
        </div>
      </DialogModal>
    </main>
  );
}
