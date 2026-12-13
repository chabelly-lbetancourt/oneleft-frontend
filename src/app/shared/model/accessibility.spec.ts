import { accessibilityKey, accessibilityOf } from './accessibility';
import { nearbyParams, NearbyQuery } from './nearby';

describe('accessibility', () => {
  it('should keep the features it knows, once and in the order of the list', () => {
    expect(
      accessibilityOf({
        accessibility: [
          'ACCESSIBLE_PARKING',
          'WHEELCHAIR_ACCESSIBLE',
          'A_FEATURE_FROM_THE_FUTURE',
          'WHEELCHAIR_ACCESSIBLE',
        ],
      }),
    ).toEqual(['WHEELCHAIR_ACCESSIBLE', 'ACCESSIBLE_PARKING']);
  });

  it('should have nothing declared without a list, as with an older service', () => {
    expect(accessibilityOf({})).toEqual([]);
    expect(accessibilityOf({ accessibility: null })).toEqual([]);
    expect(accessibilityOf({ accessibility: [] })).toEqual([]);
    expect(accessibilityOf(null)).toEqual([]);
    expect(accessibilityOf(undefined)).toEqual([]);
  });

  it('should name each feature with its translation key', () => {
    expect(accessibilityKey('STEP_FREE_ACCESS')).toBe('accessibility.features.STEP_FREE_ACCESS');
  });
});

describe('nearbyParams with accessibility (HU-046)', () => {
  const query: NearbyQuery = {
    latitude: 40.391,
    longitude: -3.629,
    radius: 5000,
    activities: [],
    withinHours: 12,
  };

  it('should ask for the accessibility only when some is chosen, repeated like the activities', () => {
    expect(
      nearbyParams({ ...query, accessibility: ['WHEELCHAIR_ACCESSIBLE', 'ACCESSIBLE_TOILET'] }),
    ).toEqual({
      latitude: 40.391,
      longitude: -3.629,
      radius: 5000,
      withinHours: 12,
      accessibility: ['WHEELCHAIR_ACCESSIBLE', 'ACCESSIBLE_TOILET'],
    });
    expect('accessibility' in nearbyParams({ ...query, accessibility: [] })).toBe(false);
    expect('accessibility' in nearbyParams(query)).toBe(false);
  });
});
