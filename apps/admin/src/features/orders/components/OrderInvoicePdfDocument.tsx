import { Document, Page, pdf, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { OrderDTO } from "@zay/types";
import { formatOrderNumber } from "@zay/utils";
import { formatDateTime, formatMinorAmount } from "@/shared/lib/format";
import { getInvoiceNumber, getOrderAddressLines } from "../lib/invoice-utils";

const COLORS = {
  ink: "#111111",
  muted: "#666666",
  border: "#e5e5e5",
  bg: "#ffffff",
} as const;

const styles = StyleSheet.create({
  page: {
    padding: 40,
    fontFamily: "Helvetica",
    fontSize: 10,
    color: COLORS.ink,
    backgroundColor: COLORS.bg,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  brand: {
    fontSize: 16,
    fontFamily: "Helvetica-Bold",
    color: COLORS.ink,
  },
  invoiceLabel: {
    fontSize: 8,
    textTransform: "uppercase",
    letterSpacing: 1,
    color: COLORS.muted,
  },
  invoiceNumber: {
    fontSize: 14,
    fontFamily: "Helvetica-Bold",
    marginTop: 2,
    color: COLORS.ink,
  },
  muted: {
    color: COLORS.muted,
    marginTop: 3,
  },
  mono: {
    fontFamily: "Courier",
    fontSize: 8.5,
    color: COLORS.muted,
    marginTop: 2,
  },
  metaGrid: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 24,
    paddingVertical: 18,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  metaCol: {
    flex: 1,
  },
  metaColRight: {
    flex: 1,
    alignItems: "flex-end",
  },
  sectionLabel: {
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    textTransform: "uppercase",
    letterSpacing: 0.8,
    color: COLORS.muted,
    marginBottom: 5,
  },
  line: {
    marginBottom: 2,
    color: COLORS.ink,
  },
  bold: {
    fontFamily: "Helvetica-Bold",
    color: COLORS.ink,
  },
  table: {
    marginTop: 18,
  },
  tableHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingBottom: 7,
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    color: COLORS.muted,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingVertical: 9,
  },
  colItem: { flex: 4, paddingRight: 8 },
  colQty: { flex: 1, textAlign: "right" },
  colUnit: { flex: 2, textAlign: "right" },
  colAmount: { flex: 2, textAlign: "right" },
  itemMeta: {
    fontSize: 8.5,
    color: COLORS.muted,
    marginTop: 2,
  },
  totalsWrap: {
    marginTop: 16,
    alignItems: "flex-end",
  },
  totalsBox: {
    width: 220,
  },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 3.5,
    color: COLORS.muted,
  },
  grandTotalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: 8,
    marginTop: 5,
    borderTopWidth: 1,
    borderTopColor: COLORS.ink,
    fontSize: 12,
    fontFamily: "Helvetica-Bold",
    color: COLORS.ink,
  },
  footer: {
    position: "absolute",
    bottom: 28,
    left: 40,
    right: 40,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    fontSize: 8,
    color: COLORS.muted,
  },
});

export function OrderInvoicePdfDocument({
  order,
  storeName,
}: {
  order: OrderDTO;
  storeName: string;
}) {
  const invoiceNumber = getInvoiceNumber(order.displayId);
  const orderNumber = formatOrderNumber(order.displayId);
  const addressLines = getOrderAddressLines(order);
  const refundedTotal = (order.paymentCollections ?? []).reduce(
    (sum, col) => sum + col.refundedAmount,
    0,
  );
  const netTotal = Math.max(0, order.total - refundedTotal);

  return (
    <Document title={`${invoiceNumber} — ${storeName}`} author={storeName}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>{storeName}</Text>
            <Text style={styles.muted}>Order {orderNumber}</Text>
            <Text style={styles.mono}>{order.id}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={styles.invoiceLabel}>Invoice</Text>
            <Text style={styles.invoiceNumber}>{invoiceNumber}</Text>
            <Text style={styles.muted}>Issued {formatDateTime(order.createdAt)}</Text>
          </View>
        </View>

        <View style={styles.metaGrid}>
          <View style={styles.metaCol}>
            <Text style={styles.sectionLabel}>Bill / Ship To</Text>
            <Text style={[styles.line, styles.bold]}>{order.email ?? "Guest customer"}</Text>
            {addressLines.length > 0 ? (
              addressLines.map((line) => (
                <Text key={line} style={styles.line}>
                  {line}
                </Text>
              ))
            ) : (
              <Text style={styles.muted}>No shipping address recorded</Text>
            )}
          </View>

          <View style={styles.metaColRight}>
            <Text style={styles.sectionLabel}>Status</Text>
            <Text style={styles.line}>Order: {order.status}</Text>
            <Text style={styles.line}>Payment: {order.paymentStatus}</Text>
            <Text style={styles.line}>Fulfillment: {order.fulfillmentStatus}</Text>
            <Text style={styles.line}>Currency: {order.currencyCode.toUpperCase()}</Text>
          </View>
        </View>

        <View style={styles.table}>
          <View style={styles.tableHeader}>
            <Text style={styles.colItem}>Item</Text>
            <Text style={styles.colQty}>Qty</Text>
            <Text style={styles.colUnit}>Unit Price</Text>
            <Text style={styles.colAmount}>Amount</Text>
          </View>

          {order.items.map((item) => {
            const meta = [item.variantTitle ?? "Standard", item.sku ? `SKU: ${item.sku}` : null]
              .filter(Boolean)
              .join(" · ");
            return (
              <View key={item.id} style={styles.tableRow} wrap={false}>
                <View style={styles.colItem}>
                  <Text style={styles.bold}>{item.title}</Text>
                  <Text style={styles.itemMeta}>{meta}</Text>
                </View>
                <Text style={styles.colQty}>{item.quantity}</Text>
                <Text style={styles.colUnit}>
                  {formatMinorAmount(item.unitPrice, order.currencyCode)}
                </Text>
                <Text style={[styles.colAmount, styles.bold]}>
                  {formatMinorAmount(item.subtotal, order.currencyCode)}
                </Text>
              </View>
            );
          })}
        </View>

        <View style={styles.totalsWrap}>
          <View style={styles.totalsBox}>
            <View style={styles.totalRow}>
              <Text>Subtotal</Text>
              <Text>{formatMinorAmount(order.subtotal, order.currencyCode)}</Text>
            </View>
            {order.discountTotal > 0 && (
              <View style={styles.totalRow}>
                <Text>Discount</Text>
                <Text>-{formatMinorAmount(order.discountTotal, order.currencyCode)}</Text>
              </View>
            )}
            <View style={styles.totalRow}>
              <Text>Shipping</Text>
              <Text>
                {order.shippingTotal === 0
                  ? "Free"
                  : formatMinorAmount(order.shippingTotal, order.currencyCode)}
              </Text>
            </View>
            <View style={styles.totalRow}>
              <Text>Tax</Text>
              <Text>{formatMinorAmount(order.taxTotal, order.currencyCode)}</Text>
            </View>
            <View style={styles.grandTotalRow}>
              <Text>Total</Text>
              <Text>{formatMinorAmount(order.total, order.currencyCode)}</Text>
            </View>
            {refundedTotal > 0 && (
              <>
                <View style={styles.totalRow}>
                  <Text>Refunded</Text>
                  <Text>-{formatMinorAmount(refundedTotal, order.currencyCode)}</Text>
                </View>
                <View style={styles.grandTotalRow}>
                  <Text>Net Total</Text>
                  <Text>{formatMinorAmount(netTotal, order.currencyCode)}</Text>
                </View>
              </>
            )}
          </View>
        </View>

        <View style={styles.footer} fixed>
          <Text>{storeName}</Text>
          <Text>
            {invoiceNumber} · {orderNumber}
          </Text>
        </View>
      </Page>
    </Document>
  );
}

export async function generateOrderInvoicePdfBlob(
  order: OrderDTO,
  storeName: string,
): Promise<Blob> {
  return pdf(<OrderInvoicePdfDocument order={order} storeName={storeName} />).toBlob();
}
