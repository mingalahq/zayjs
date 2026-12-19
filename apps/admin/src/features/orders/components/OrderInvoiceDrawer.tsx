import { IconDownload as Download, IconPrinter as Printer } from "@tabler/icons-react";
import type { OrderDTO } from "@zay/types";
import { Button, Card, Drawer, StatusBadge, useToast } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import { useState } from "react";
import { formatDateTime, formatMinorAmount, getErrorMessage } from "@/shared/lib/format";
import { getInvoiceNumber, getOrderAddressLines } from "../lib/invoice-utils";

export interface OrderInvoiceDrawerProps {
  open: boolean;
  onClose: () => void;
  order: OrderDTO;
  storeName: string;
}

export function OrderInvoiceDrawer({ open, onClose, order, storeName }: OrderInvoiceDrawerProps) {
  const { toast } = useToast();
  const [exporting, setExporting] = useState<"download" | "print" | null>(null);
  const invoiceNumber = getInvoiceNumber(order.displayId);
  const orderNumber = formatOrderNumber(order.displayId);
  const addressLines = getOrderAddressLines(order);
  const refundedTotal = (order.paymentCollections ?? []).reduce(
    (sum, col) => sum + col.refundedAmount,
    0,
  );
  const netTotal = Math.max(0, order.total - refundedTotal);

  async function handleExport(mode: "download" | "print") {
    if (exporting) {
      return;
    }

    setExporting(mode);
    try {
      const { generateOrderInvoicePdfBlob } = await import("./OrderInvoicePdfDocument");
      const blob = await generateOrderInvoicePdfBlob(order, storeName);
      const url = URL.createObjectURL(blob);

      if (mode === "download") {
        const link = document.createElement("a");
        link.href = url;
        link.download = `${invoiceNumber.toLowerCase()}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        const iframe = document.createElement("iframe");
        iframe.style.position = "fixed";
        iframe.style.right = "0";
        iframe.style.bottom = "0";
        iframe.style.width = "0";
        iframe.style.height = "0";
        iframe.style.border = "0";
        iframe.setAttribute("aria-hidden", "true");
        iframe.src = url;
        iframe.onload = () => {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          window.setTimeout(() => {
            iframe.remove();
            URL.revokeObjectURL(url);
          }, 60_000);
        };
        document.body.appendChild(iframe);
      }
    } catch (err) {
      toast.error("Unable to generate invoice PDF.", {
        description: getErrorMessage(err),
      });
    } finally {
      setExporting(null);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={`Invoice ${invoiceNumber}`}
      description={`Order ${orderNumber} · Issued ${formatDateTime(order.createdAt)}`}
      width="max-w-2xl"
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={Boolean(exporting)}
            onClick={() => void handleExport("print")}
          >
            <Printer className="h-4 w-4" />
            {exporting === "print" ? "Preparing..." : "Print PDF"}
          </Button>
          <Button
            type="button"
            disabled={Boolean(exporting)}
            onClick={() => void handleExport("download")}
          >
            <Download className="h-4 w-4" />
            {exporting === "download" ? "Generating..." : "Download PDF"}
          </Button>
        </>
      }
    >
      <div className="space-y-5 text-xs">
        <Card className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <p className="text-base font-semibold text-slate-900">{storeName}</p>
              <p className="mt-0.5 text-slate-500">Order {orderNumber}</p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-400">{order.id}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge status={order.paymentStatus} />
              <StatusBadge status={order.fulfillmentStatus} />
            </div>
          </div>

          <div className="grid gap-4 border-b border-slate-100 pb-4 sm:grid-cols-2">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Bill / Ship To
              </p>
              <p className="font-medium text-slate-900">{order.email ?? "Guest customer"}</p>
              {addressLines.length > 0 ? (
                <div className="space-y-0.5 text-slate-600">
                  {addressLines.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
              ) : (
                <p className="text-slate-400">No shipping address recorded</p>
              )}
            </div>

            <div className="space-y-1 sm:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Invoice Details
              </p>
              <p className="font-mono font-semibold text-slate-900">{invoiceNumber}</p>
              <p className="text-slate-500">Issued {formatDateTime(order.createdAt)}</p>
              <p className="text-slate-500">Currency {order.currencyCode.toUpperCase()}</p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th scope="col" className="pb-2 pr-3">
                    Item
                  </th>
                  <th scope="col" className="whitespace-nowrap pb-2 pl-3 text-right">
                    Qty
                  </th>
                  <th scope="col" className="whitespace-nowrap pb-2 pl-3 text-right">
                    Unit
                  </th>
                  <th scope="col" className="whitespace-nowrap pb-2 pl-3 text-right">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {order.items.map((item) => (
                  <tr key={item.id}>
                    <td className="min-w-[140px] py-2.5 pr-3">
                      <p className="font-medium text-slate-900">{item.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {item.variantTitle ?? "Standard"}
                        {item.sku ? ` · ${item.sku}` : ""}
                      </p>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pl-3 text-right tabular-nums text-slate-600">
                      {item.quantity}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pl-3 text-right tabular-nums text-slate-600">
                      {formatMinorAmount(item.unitPrice, order.currencyCode)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pl-3 text-right font-semibold tabular-nums text-slate-900">
                      {formatMinorAmount(item.subtotal, order.currencyCode)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-1.5 border-t border-slate-100 pt-4 text-slate-600">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="tabular-nums">
                {formatMinorAmount(order.subtotal, order.currencyCode)}
              </span>
            </div>
            {order.discountTotal > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span className="tabular-nums">
                  -{formatMinorAmount(order.discountTotal, order.currencyCode)}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Shipping</span>
              <span className="tabular-nums">
                {order.shippingTotal === 0
                  ? "Free"
                  : formatMinorAmount(order.shippingTotal, order.currencyCode)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Tax</span>
              <span className="tabular-nums">
                {formatMinorAmount(order.taxTotal, order.currencyCode)}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2.5 text-sm font-semibold text-slate-900">
              <span>Total</span>
              <span className="tabular-nums">
                {formatMinorAmount(order.total, order.currencyCode)}
              </span>
            </div>
            {refundedTotal > 0 && (
              <>
                <div className="flex justify-between text-rose-700">
                  <span>Refunded</span>
                  <span className="tabular-nums">
                    -{formatMinorAmount(refundedTotal, order.currencyCode)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold text-slate-900">
                  <span>Net Total</span>
                  <span className="tabular-nums">
                    {formatMinorAmount(netTotal, order.currencyCode)}
                  </span>
                </div>
              </>
            )}
          </div>
        </Card>
      </div>
    </Drawer>
  );
}
