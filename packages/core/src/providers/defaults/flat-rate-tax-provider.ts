import type {
  TaxCalculationInput,
  TaxCalculationResult,
  TaxLineResult,
  TaxProvider,
} from "@zay/types";

/**
 * Built-in zero-plugin Flat-Rate Tax Provider.
 * Amounts are expressed in minor currency units (e.g. cents) and rounded cleanly.
 */
export class FlatRateTaxProvider implements TaxProvider {
  readonly id = "flat-rate-tax";

  constructor(
    private readonly rate = 0.05,
    private readonly taxName = "Standard Tax",
  ) {}

  async calculateTaxLines(input: TaxCalculationInput): Promise<TaxCalculationResult> {
    const lines: TaxLineResult[] = input.items.map((item) => {
      const lineTotal = item.amount * item.quantity;
      const taxAmount = input.taxInclusive
        ? Math.round(lineTotal - lineTotal / (1 + this.rate))
        : Math.round(lineTotal * this.rate);

      return {
        itemId: item.id,
        rate: this.rate,
        amount: taxAmount,
        name: this.taxName,
      };
    });

    const shippingBase = input.shippingAmount ?? 0;
    let shippingTaxAmount = 0;

    if (shippingBase > 0) {
      shippingTaxAmount = input.taxInclusive
        ? Math.round(shippingBase - shippingBase / (1 + this.rate))
        : Math.round(shippingBase * this.rate);
    }

    const totalTaxAmount = lines.reduce((sum, l) => sum + l.amount, 0) + shippingTaxAmount;

    return {
      lines,
      shippingTaxAmount,
      totalTaxAmount,
    };
  }
}
