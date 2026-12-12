import { knownReasons, scoreOf } from './compatibility';
import { nearbyListParams, NearbyQuery } from './nearby';

describe('compatibility', () => {
  it('should keep the reasons it knows, in the order of the service, and leave any other out', () => {
    expect(knownReasons({ score: 80, reasons: ['SAME_ACTIVITY', 'CLOSE_LEVEL'] })).toEqual([
      'SAME_ACTIVITY',
      'CLOSE_LEVEL',
    ]);
    expect(knownReasons({ score: 60, reasons: ['SAME_ACTIVITY', 'FAVOURITE_PLACE'] })).toEqual([
      'SAME_ACTIVITY',
    ]);
  });

  it('should have no reasons without a compatibility or without its list', () => {
    expect(knownReasons(null)).toEqual([]);
    expect(knownReasons(undefined)).toEqual([]);
    expect(knownReasons({ score: 50 } as never)).toEqual([]);
  });

  it('should give the score as a whole percentage, also when it is zero', () => {
    expect(scoreOf({ score: 100, reasons: [] })).toBe(100);
    expect(scoreOf({ score: 0, reasons: [] })).toBe(0);
    expect(scoreOf({ score: 59.6, reasons: [] })).toBe(60);
    expect(scoreOf({ score: 140, reasons: [] })).toBe(100);
    expect(scoreOf({ score: -5, reasons: [] })).toBe(0);
  });

  it('should have no score without a compatibility or with one that is not a number', () => {
    expect(scoreOf(null)).toBeNull();
    expect(scoreOf(undefined)).toBeNull();
    expect(scoreOf({ reasons: [] } as never)).toBeNull();
    expect(scoreOf({ score: Number.NaN, reasons: [] })).toBeNull();
  });
});

describe('nearbyListParams', () => {
  const query: NearbyQuery = {
    latitude: 40.391,
    longitude: -3.629,
    radius: 5000,
    activities: ['PADEL'],
    withinHours: 12,
  };

  it('should ask for the order only when it is by compatibility', () => {
    expect(nearbyListParams(query, 'COMPATIBILITY')).toEqual({
      latitude: 40.391,
      longitude: -3.629,
      radius: 5000,
      withinHours: 12,
      activity: ['PADEL'],
      sort: 'COMPATIBILITY',
    });
    expect('sort' in nearbyListParams(query, 'DISTANCE')).toBe(false);
  });
});
