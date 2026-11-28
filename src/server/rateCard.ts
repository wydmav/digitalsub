import { db } from '../db/index.ts';
import { rateCardConfig } from '../db/schema.ts';
import {
  DEFAULT_AD_HOC_CHARGES,
  DEFAULT_RATE_CARD_PLANS,
  DEFAULT_VOLUME_TIERS,
  type AdHocCharges,
  type RateCardPlan,
  type VolumeTier,
} from '../shared/agreementContent.ts';
import type { RateCardConfigData } from '../shared/types.ts';

export async function getOrCreateRateCard(): Promise<RateCardConfigData> {
  try {
    const existing = await db.select().from(rateCardConfig).limit(1);
    if (existing.length > 0) {
      const row = existing[0];
      return {
        id: row.id,
        version: row.version,
        effectiveFrom: row.effectiveFrom,
        plans: (row.plans as RateCardPlan[])?.length ? (row.plans as RateCardPlan[]) : DEFAULT_RATE_CARD_PLANS,
        adHocCharges:
          row.adHocCharges && Object.keys(row.adHocCharges as object).length > 0
            ? (row.adHocCharges as AdHocCharges)
            : DEFAULT_AD_HOC_CHARGES,
        volumeTiers: (row.volumeTiers as VolumeTier[])?.length
          ? (row.volumeTiers as VolumeTier[])
          : DEFAULT_VOLUME_TIERS,
        updatedBy: row.updatedBy,
        updatedAt: row.updatedAt.toISOString(),
      };
    }

    const [inserted] = await db
      .insert(rateCardConfig)
      .values({
        version: '2.0',
        effectiveFrom: '2026-11-01',
        plans: DEFAULT_RATE_CARD_PLANS,
        adHocCharges: DEFAULT_AD_HOC_CHARGES,
        volumeTiers: DEFAULT_VOLUME_TIERS,
        updatedBy: 'connect@tconnect.africa',
      })
      .returning();

    return {
      id: inserted.id,
      version: inserted.version,
      effectiveFrom: inserted.effectiveFrom,
      plans: inserted.plans as RateCardPlan[],
      adHocCharges: inserted.adHocCharges as AdHocCharges,
      volumeTiers: inserted.volumeTiers as VolumeTier[],
      updatedBy: inserted.updatedBy,
      updatedAt: inserted.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Rate card DB error:', error);
    throw new Error('Unable to load rate card configuration.', { cause: error });
  }
}
