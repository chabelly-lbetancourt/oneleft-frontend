/**
 * What a plan needs (HU-041): what its organizer estimates it costs each person and the material, with who brings
 * each thing. Information only: nobody pays anything in OneLeft.
 */

/** The cost per person, as the service sends it: an integer in cents (never a decimal) and its ISO 4217 code. */
export interface CostPerPerson {
  amountCents: number;
  currency: string;
}

/** Something the plan needs. Who brings it is only for the group of the plan: null for anyone else. */
export interface MaterialItem {
  id: string;
  name: string;
  /** Someone brings it; false is «someone is still missing with it» */
  covered: boolean;
  broughtBy?: string | null;
  broughtByName?: string | null;
}

/** Something to ask for when publishing: only its name. */
export interface MaterialRequest {
  name: string;
}

/** The only currency the service takes for now */
export const COST_CURRENCY = 'EUR';
/** 1000 € in cents, the most the service takes */
export const MAX_COST_CENTS = 100_000;
/** Things a plan can ask for, at most */
export const MAX_MATERIAL = 20;
/** Characters of the name of a thing, at most */
export const MAX_MATERIAL_NAME = 60;

const CENTS_PER_UNIT = 100;
/** Whole euros and up to two decimals, with a comma or a point: «12», «12,5», «12.50». No thousands separators */
const EUROS = /^(\d{1,7})(?:[.,](\d{1,2}))?$/;

/**
 * Euros typed by a person, as whole cents. It works on the digits, never with floating point, so «0,29» is 29 and
 * «1,10» is 110 exactly. Null when it is not an amount; the range is checked apart ({@link costInRange}).
 */
export const eurosToCents = (text: string | null | undefined): number | null => {
  const match = EUROS.exec((text ?? '').trim());
  if (!match) {
    return null;
  }
  const [, units, decimals = ''] = match;
  return Number(units) * CENTS_PER_UNIT + Number(decimals.padEnd(2, '0'));
};

/** From free (0) to 1000 € */
export const costInRange = (cents: number): boolean =>
  Number.isInteger(cents) && cents >= 0 && cents <= MAX_COST_CENTS;

/** What is wrong with a typed cost: not an amount, or out of range; null when it can be sent. */
export const costProblem = (text: string | null | undefined): 'costFormat' | 'costRange' | null => {
  const cents = eurosToCents(text);
  if (cents === null) {
    return 'costFormat';
  }
  return costInRange(cents) ? null : 'costRange';
};

/** A cost the web can show: an integer amount in range and a currency code. Anything else is as if not said. */
export const costOf = (cost: CostPerPerson | null | undefined): CostPerPerson | null =>
  cost && costInRange(cost.amountCents) && /^[A-Z]{3}$/.test(cost.currency ?? '') ? cost : null;

/**
 * The cost in the currency it came in, for the locale of the person. The division only makes the number to show:
 * nothing is ever computed with it. Null when there is no cost or the currency is unknown to the browser.
 */
export const formatCost = (
  cost: CostPerPerson | null | undefined,
  locale: string,
): string | null => {
  const known = costOf(cost);
  if (!known) {
    return null;
  }
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: known.currency }).format(
      known.amountCents / CENTS_PER_UNIT,
    );
  } catch {
    return null;
  }
};

/** The amount ready to be edited again, in the same format the field takes («12,50» or «12.50»). */
export const centsToEuros = (cents: number, locale: string): string =>
  new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(cents / CENTS_PER_UNIT);

/** The material of a plan; an older service sends none, which is the same as nothing needed. */
export const materialOf = (plan: { material?: MaterialItem[] | null } | null | undefined) =>
  plan?.material ?? [];

/** How many things nobody brings yet */
export const missingCount = (material: readonly MaterialItem[]): number =>
  material.filter((item) => !item.covered).length;
