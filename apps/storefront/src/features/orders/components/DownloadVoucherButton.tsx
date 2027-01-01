"use client";

import { IconDownload as Download } from "@tabler/icons-react";
import type { OrderDTO } from "@zay/types";
import { Button, useToast } from "@zay/ui";
import { useState } from "react";
import { downloadOrderVoucher } from "@/features/orders/lib/voucher";

export function DownloadVoucherButton({ order }: { order: OrderDTO }) {
  const { toast } = useToast();
  const [downloading, setDownloading] = useState(false);

  const handleDownloadVoucher = async () => {
    setDownloading(true);

    try {
      await downloadOrderVoucher(order);
    } catch {
      toast.error("Unable to download voucher.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Button
      type="button"
      size="lg"
      variant="secondary"
      className="w-full"
      disabled={downloading}
      onClick={() => void handleDownloadVoucher()}
    >
      <Download className="h-4 w-4" aria-hidden="true" />
      {downloading ? "Downloading..." : "Download voucher"}
    </Button>
  );
}
