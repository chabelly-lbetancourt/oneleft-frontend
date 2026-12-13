import {
  centsToEuros,
  costInRange,
  costOf,
  costProblem,
  eurosToCents,
  formatCost,
  MaterialItem,
  materialOf,
  missingCount,
} from './plan-needs';

describe('plan needs (HU-041)', () => {
  describe('eurosToCents', () => {
    it.each([
      ['0', 0],
      ['6', 600],
      ['6,5', 650],
      ['6.50', 650],
      ['12,05', 1205],
      // Amounts that floating point gets wrong: 0.29 * 100 is 28.999999999999996 and 1.1 * 100 is 110.00000000000001
      ['0,29', 29],
      ['1,10', 110],
      ['4,35', 435],
      ['1000', 100_000],
      ['1000,01', 100_001],
      [' 7,25 ', 725],
      ['007', 700],
    ])('should read «%s» as %i cents, exactly', (text, cents) => {
      expect(eurosToCents(text)).toBe(cents);
    });

    it.each([
      '',
      '   ',
      'abc',
      '-1',
      '1,234',
      '1.2.3',
      '12,',
      ',5',
      '1 000',
      '6 €',
      '1e3',
      null,
      undefined,
    ])('should not read «%s» as an amount', (text) => {
      expect(eurosToCents(text)).toBeNull();
    });
  });

  it('should take from free to 1000 €, in whole cents', () => {
    expect(costInRange(0)).toBe(true);
    expect(costInRange(100_000)).toBe(true);
    expect(costInRange(100_001)).toBe(false);
    expect(costInRange(-1)).toBe(false);
    expect(costInRange(12.5)).toBe(false);
  });

  it('should say what is wrong with a typed cost', () => {
    expect(costProblem('6,50')).toBeNull();
    expect(costProblem('0')).toBeNull();
    expect(costProblem('1000,00')).toBeNull();
    expect(costProblem('1000,01')).toBe('costRange');
    expect(costProblem('seis')).toBe('costFormat');
    expect(costProblem('')).toBe('costFormat');
  });

  it('should leave out a cost it cannot show, as if it was not said', () => {
    const cost = { amountCents: 1250, currency: 'EUR' };
    expect(costOf(cost)).toBe(cost);
    expect(costOf(null)).toBeNull();
    expect(costOf(undefined)).toBeNull();
    expect(costOf({ amountCents: 12.5, currency: 'EUR' })).toBeNull();
    expect(costOf({ amountCents: 1250, currency: 'euro' })).toBeNull();
  });

  it('should format the cost in its currency for the locale of the person', () => {
    const cost = { amountCents: 1250, currency: 'EUR' };
    expect(formatCost(cost, 'es-ES')?.replace(/\s/g, ' ')).toBe('12,50 €');
    expect(formatCost(cost, 'en-GB')).toBe('€12.50');
    expect(formatCost({ amountCents: 29, currency: 'EUR' }, 'en-GB')).toBe('€0.29');
    expect(formatCost({ amountCents: 600, currency: 'USD' }, 'en-GB')).toBe('US$6.00');
    expect(formatCost(null, 'es-ES')).toBeNull();
  });

  it('should give the amount back ready to edit, and read it again the same', () => {
    for (const cents of [0, 29, 110, 650, 100_000]) {
      expect(eurosToCents(centsToEuros(cents, 'es-ES'))).toBe(cents);
      expect(eurosToCents(centsToEuros(cents, 'en-GB'))).toBe(cents);
    }
    expect(centsToEuros(100_000, 'es-ES')).toBe('1000,00');
  });

  it('should count what nobody brings yet, with no list as an empty one', () => {
    const item = (covered: boolean): MaterialItem => ({
      id: String(Math.random()),
      name: 'x',
      covered,
    });
    expect(missingCount([item(false), item(true), item(false)])).toBe(2);
    expect(materialOf({})).toEqual([]);
    expect(materialOf({ material: null })).toEqual([]);
    expect(materialOf(null)).toEqual([]);
  });
});
