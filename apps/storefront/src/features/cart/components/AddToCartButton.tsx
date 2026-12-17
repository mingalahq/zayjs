"use client";

import { IconShoppingBag as ShoppingBag } from "@tabler/icons-react";
import { Button } from "@zay/ui";
import { useState } from "react";
import { useCart } from "../hooks/useCart";

export function AddToCartButton({
  variantId,
  regionId,
  quantity = 1,
}: {
  variantId: string;
  regionId: string;
  quantity?: number;
}) {
  const { addToCart } = useCart();
  const [pending, setPending] = useState(false);

  async function handleAdd() {
    setPending(true);

    try {
      await addToCart({ variantId, regionId, quantity });
    } finally {
      setPending(false);
    }
  }

  return (
    <Button size="sm" disabled={pending} onClick={() => void handleAdd()} className="w-full">
      <ShoppingBag className="h-3.5 w-3.5" />
      {pending ? "Adding..." : "Add to Cart"}
    </Button>
  );
}
