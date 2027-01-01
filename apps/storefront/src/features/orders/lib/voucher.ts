import type { OrderDTO } from "@zay/types";
import { formatOrderNumber } from "@zay/utils";
import { formatAddressLines, formatStorePrice } from "@/shared/lib/format";

const CANVAS_WIDTH = 720;
const PADDING_X = 48;
const CONTENT_WIDTH = CANVAS_WIDTH - PADDING_X * 2;
const FONT_SANS = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

function formatVoucherDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) {
    return text;
  }

  let truncated = text;

  while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }

  return `${truncated}…`;
}

function drawDivider(ctx: CanvasRenderingContext2D, y: number, dashed = false): void {
  ctx.save();
  ctx.strokeStyle = "#e5e5e5";
  ctx.lineWidth = 1;

  if (dashed) {
    ctx.setLineDash([5, 5]);
  }

  ctx.beginPath();
  ctx.moveTo(PADDING_X, y);
  ctx.lineTo(CANVAS_WIDTH - PADDING_X, y);
  ctx.stroke();
  ctx.restore();
}

function drawRow(
  ctx: CanvasRenderingContext2D,
  label: string,
  value: string,
  y: number,
  options: { bold?: boolean; color?: string; fontSize?: number } = {},
): number {
  const fontSize = options.fontSize ?? 14;
  const weight = options.bold ? "600" : "400";

  ctx.font = `${weight} ${fontSize}px ${FONT_SANS}`;
  ctx.fillStyle = options.color ?? (options.bold ? "#0a0a0a" : "#525252");
  ctx.textAlign = "left";
  ctx.fillText(label, PADDING_X, y);

  ctx.fillStyle = options.color ?? "#0a0a0a";
  ctx.textAlign = "right";
  ctx.fillText(value, CANVAS_WIDTH - PADDING_X, y);
  ctx.textAlign = "left";

  return y + (options.bold ? 30 : 24);
}

function computeTotalsRows(order: OrderDTO): Array<{
  label: string;
  value: string;
  bold?: boolean;
  color?: string;
  fontSize?: number;
}> {
  const refundedTotal = (order.paymentCollections ?? []).reduce(
    (sum, col) => sum + col.refundedAmount,
    0,
  );
  const netTotal = Math.max(0, order.total - refundedTotal);
  const rows: Array<{
    label: string;
    value: string;
    bold?: boolean;
    color?: string;
    fontSize?: number;
  }> = [{ label: "Subtotal", value: formatStorePrice(order.subtotal, order.currencyCode) }];

  if (order.discountTotal > 0) {
    rows.push({
      label: "Discount",
      value: `-${formatStorePrice(order.discountTotal, order.currencyCode)}`,
      color: "#047857",
    });
  }

  rows.push({
    label: "Shipping",
    value:
      order.shippingTotal === 0
        ? "Free"
        : formatStorePrice(order.shippingTotal, order.currencyCode),
  });
  rows.push({ label: "Tax", value: formatStorePrice(order.taxTotal, order.currencyCode) });
  rows.push({
    label: "Total",
    value: formatStorePrice(order.total, order.currencyCode),
    bold: true,
    fontSize: 18,
  });

  if (refundedTotal > 0) {
    rows.push({
      label: "Refunded",
      value: `-${formatStorePrice(refundedTotal, order.currencyCode)}`,
      color: "#be123c",
    });
    rows.push({
      label: "Net total",
      value: formatStorePrice(netTotal, order.currencyCode),
      bold: true,
      fontSize: 16,
    });
  }

  return rows;
}

function renderVoucherCanvas(order: OrderDTO, storeName: string): HTMLCanvasElement {
  const addressLines = formatAddressLines(order.shippingAddress);
  const totalsRows = computeTotalsRows(order);
  const itemsHeight = order.items.length * 52;
  const metaHeight = (order.email ? 22 : 0) + Math.max(1, addressLines.length) * 20 + 36;
  const totalsHeight = totalsRows.length * 28 + 32;
  const totalHeight = 200 + metaHeight + itemsHeight + totalsHeight + 68;

  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_WIDTH * scale;
  canvas.height = totalHeight * scale;

  const ctx = canvas.getContext("2d");

  if (!ctx) {
    throw new Error("Unable to initialize voucher canvas.");
  }

  ctx.scale(scale, scale);

  // Clean white card background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, CANVAS_WIDTH, totalHeight);

  // Top accent bar
  ctx.fillStyle = "#0a0a0a";
  ctx.fillRect(0, 0, CANVAS_WIDTH, 6);

  let y = 52;

  // Header
  ctx.font = `600 12px ${FONT_SANS}`;
  ctx.fillStyle = "#737373";
  ctx.fillText(storeName.toUpperCase(), PADDING_X, y);

  ctx.textAlign = "right";
  ctx.fillText("ORDER VOUCHER", CANVAS_WIDTH - PADDING_X, y);
  ctx.textAlign = "left";

  y += 32;
  ctx.font = `700 26px ${FONT_SANS}`;
  ctx.fillStyle = "#0a0a0a";
  ctx.fillText(`Order ${formatOrderNumber(order.displayId)}`, PADDING_X, y);

  y += 24;
  ctx.font = `400 13px ${FONT_SANS}`;
  ctx.fillStyle = "#737373";
  ctx.fillText(
    `${formatVoucherDate(order.createdAt)} · Payment: ${order.paymentStatus} · Fulfillment: ${order.fulfillmentStatus}`,
    PADDING_X,
    y,
  );

  y += 26;
  drawDivider(ctx, y);
  y += 28;

  // Customer & shipping info
  ctx.font = `600 12px ${FONT_SANS}`;
  ctx.fillStyle = "#525252";
  ctx.fillText("CUSTOMER & SHIPPING", PADDING_X, y);
  y += 22;

  ctx.font = `400 13px ${FONT_SANS}`;
  ctx.fillStyle = "#262626";

  if (order.email) {
    ctx.fillText(order.email, PADDING_X, y);
    y += 20;
  }

  if (addressLines.length > 0) {
    for (const line of addressLines) {
      ctx.fillText(truncateText(ctx, line, CONTENT_WIDTH), PADDING_X, y);
      y += 20;
    }
  } else {
    ctx.fillStyle = "#a3a3a3";
    ctx.fillText("No shipping address recorded", PADDING_X, y);
    y += 20;
  }

  y += 14;
  drawDivider(ctx, y, true);
  y += 28;

  // Items
  ctx.font = `600 12px ${FONT_SANS}`;
  ctx.fillStyle = "#525252";
  ctx.fillText("ITEMS", PADDING_X, y);
  ctx.textAlign = "right";
  ctx.fillText("AMOUNT", CANVAS_WIDTH - PADDING_X, y);
  ctx.textAlign = "left";
  y += 26;

  for (const item of order.items) {
    const priceText = formatStorePrice(item.subtotal, order.currencyCode);
    ctx.font = `600 14px ${FONT_SANS}`;
    ctx.fillStyle = "#0a0a0a";
    ctx.fillText(truncateText(ctx, item.title, CONTENT_WIDTH - 140), PADDING_X, y);

    ctx.textAlign = "right";
    ctx.fillText(priceText, CANVAS_WIDTH - PADDING_X, y);
    ctx.textAlign = "left";

    y += 18;
    ctx.font = `400 12px ${FONT_SANS}`;
    ctx.fillStyle = "#737373";
    ctx.fillText(
      `${item.variantTitle ?? "Standard"} · Qty ${item.quantity} × ${formatStorePrice(item.unitPrice, order.currencyCode)}`,
      PADDING_X,
      y,
    );
    y += 30;
  }

  drawDivider(ctx, y, true);
  y += 28;

  // Totals
  for (const row of totalsRows) {
    y = drawRow(ctx, row.label, row.value, y, row);
  }

  y += 16;
  drawDivider(ctx, y);
  y += 28;

  // Footer
  ctx.font = `400 12px ${FONT_SANS}`;
  ctx.fillStyle = "#737373";
  ctx.textAlign = "center";
  ctx.fillText("Thank you for your order.", CANVAS_WIDTH / 2, y);

  return canvas;
}

export async function downloadOrderVoucher(
  order: OrderDTO,
  storeName = "Zay Store",
): Promise<void> {
  const canvas = renderVoucherCanvas(order, storeName);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));

  if (!blob) {
    throw new Error("Unable to export voucher image.");
  }

  const orderTag = formatOrderNumber(order.displayId).replace(/^#/, "");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `voucher-${orderTag}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
