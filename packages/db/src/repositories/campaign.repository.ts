import type {
  CampaignBudgetType,
  CampaignDTO,
  CreateCampaignInput,
  CreatePromotionRuleInput,
  PromotionRuleAttribute,
  PromotionRuleDTO,
} from "@zay/types";
import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import { campaigns, promotionRules } from "../schemas/promotion.js";

export interface CampaignRepository {
  listCampaigns(): Promise<CampaignDTO[]>;
  findCampaignById(id: string): Promise<CampaignDTO | null>;
  createCampaign(input: CreateCampaignInput): Promise<CampaignDTO>;
  incrementBudgetUsed(id: string, delta: number): Promise<CampaignDTO | null>;
  deleteCampaign(id: string): Promise<boolean>;

  listRules(promotionId: string): Promise<PromotionRuleDTO[]>;
  addRule(promotionId: string, input: CreatePromotionRuleInput): Promise<PromotionRuleDTO>;
  deleteRule(ruleId: string): Promise<boolean>;
}

export class PostgresCampaignRepository implements CampaignRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private toCampaignDTO(row: typeof campaigns.$inferSelect): CampaignDTO {
    return {
      id: row.id,
      name: row.name,
      campaignIdentifier: row.campaignIdentifier,
      description: row.description ?? null,
      budgetType: row.budgetType as CampaignBudgetType,
      budgetLimit: row.budgetLimit ?? null,
      budgetUsed: row.budgetUsed,
      currencyCode: row.currencyCode ?? null,
      startsAt: row.startsAt ? row.startsAt.toISOString() : null,
      endsAt: row.endsAt ? row.endsAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listCampaigns(): Promise<CampaignDTO[]> {
    const rows = await this.db.select().from(campaigns).orderBy(desc(campaigns.createdAt));
    return rows.map((r) => this.toCampaignDTO(r));
  }

  async findCampaignById(id: string): Promise<CampaignDTO | null> {
    const [row] = await this.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    return row ? this.toCampaignDTO(row) : null;
  }

  async createCampaign(input: CreateCampaignInput): Promise<CampaignDTO> {
    const [row] = await withPersistenceErrors(() =>
      this.db
        .insert(campaigns)
        .values({
          id: generateEntityId("camp"),
          name: input.name,
          campaignIdentifier: input.campaignIdentifier.toLowerCase(),
          description: input.description ?? null,
          budgetType: input.budgetType ?? "usage",
          budgetLimit: input.budgetLimit ?? null,
          currencyCode: input.currencyCode?.toLowerCase() ?? null,
          startsAt: input.startsAt ? new Date(input.startsAt) : null,
          endsAt: input.endsAt ? new Date(input.endsAt) : null,
        })
        .returning(),
    );

    return this.toCampaignDTO(row!);
  }

  async incrementBudgetUsed(id: string, delta: number): Promise<CampaignDTO | null> {
    const budgetGuard =
      delta > 0
        ? or(
            isNull(campaigns.budgetLimit),
            sql`${campaigns.budgetUsed} + ${delta} <= ${campaigns.budgetLimit}`,
          )
        : undefined;
    const [row] = await this.db
      .update(campaigns)
      .set({
        budgetUsed: sql`GREATEST(0, ${campaigns.budgetUsed} + ${delta})`,
      })
      .where(budgetGuard ? and(eq(campaigns.id, id), budgetGuard) : eq(campaigns.id, id))
      .returning();

    return row ? this.toCampaignDTO(row) : null;
  }

  async deleteCampaign(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(campaigns)
      .where(eq(campaigns.id, id))
      .returning({ id: campaigns.id });

    return rows.length > 0;
  }

  async listRules(promotionId: string): Promise<PromotionRuleDTO[]> {
    const rows = await this.db
      .select()
      .from(promotionRules)
      .where(eq(promotionRules.promotionId, promotionId));

    return rows.map((r) => ({
      id: r.id,
      promotionId: r.promotionId,
      attribute: r.attribute as PromotionRuleAttribute,
      operator: r.operator as "in" | "eq" | "ne",
      values: r.values ?? [],
    }));
  }

  async addRule(promotionId: string, input: CreatePromotionRuleInput): Promise<PromotionRuleDTO> {
    const [row] = await this.db
      .insert(promotionRules)
      .values({
        id: generateEntityId("prul"),
        promotionId,
        attribute: input.attribute,
        operator: input.operator ?? "in",
        values: input.values,
      })
      .returning();

    return {
      id: row!.id,
      promotionId: row!.promotionId,
      attribute: row!.attribute as PromotionRuleAttribute,
      operator: row!.operator as "in" | "eq" | "ne",
      values: row!.values ?? [],
    };
  }

  async deleteRule(ruleId: string): Promise<boolean> {
    const rows = await this.db
      .delete(promotionRules)
      .where(eq(promotionRules.id, ruleId))
      .returning({ id: promotionRules.id });

    return rows.length > 0;
  }
}
