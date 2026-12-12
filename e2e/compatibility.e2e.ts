import { ANA, expect, signIn, test } from './support/fixtures';

/**
 * HU-031 in the web: each nearby plan says how well it fits me and why, the list can be ordered by it and the plan
 * says it too. The plans are answered in the browser, so the test creates nothing and does not need a plans service
 * that gives the compatibility; only the sign-in goes to Keycloak.
 */
const PADEL = '8a2d4f6b-1c3e-4a5b-9d7f-0e1a2b3c4d31';
const CINEMA = '8a2d4f6b-1c3e-4a5b-9d7f-0e1a2b3c4d32';
const DIEGO = '5d1c7c2e-2f0b-4d6e-9a43-0c1e7a9b0002';

const plan = (id: string, activity: string, title: string, compatibility: unknown) => ({
  id,
  organizerId: DIEGO,
  organizerName: 'Diego',
  activity,
  title,
  description: null,
  meetingPoint: { name: 'Pistas de la Albufera', latitude: 40.3912, longitude: -3.6288 },
  startsAt: new Date(Date.now() + 2 * 3600_000).toISOString(),
  spots: 2,
  occupied: 0,
  freeSpots: 2,
  level: null,
  status: 'OPEN',
  publishedAt: new Date().toISOString(),
  participants: [],
  waitlist: [],
  arrivals: [],
  compatibility,
});

test('says how well each nearby plan fits me, orders the list by it and says it in the plan', async ({
  openPage,
  t,
}) => {
  const page = await openPage();
  const near = {
    plan: plan(CINEMA, 'CINEMA', 'Cine de verano', {
      score: 30,
      // A reason the web does not know yet is left out
      reasons: ['SIMILAR_ACTIVITY', 'A_REASON_FROM_THE_FUTURE'],
    }),
    distanceMeters: 120,
  };
  const fitting = {
    plan: plan(PADEL, 'PADEL', 'Pádel 2 contra 2', {
      score: 80,
      reasons: ['SAME_ACTIVITY', 'CLOSE_LEVEL'],
    }),
    distanceMeters: 900,
  };
  const sorts: (string | null)[] = [];
  await page.route(
    (url) => url.pathname === '/api/v1/plans/nearby',
    (route) => {
      const sort = new URL(route.request().url()).searchParams.get('sort');
      sorts.push(sort);
      return route.fulfill({ json: sort === 'COMPATIBILITY' ? [fitting, near] : [near, fitting] });
    },
  );
  await page.route(
    (url) => url.pathname === `/api/v1/plans/${PADEL}`,
    (route) => route.fulfill({ json: fitting.plan }),
  );
  // Whatever else the page of the plan asks about it: nothing
  await page.route(
    (url) => url.pathname.startsWith(`/api/v1/plans/${PADEL}/`),
    (route) => route.fulfill({ status: 204 }),
  );

  await page.goto('/plans/nearby');
  await signIn(page, ANA);

  const cards = page.locator('.nearby-card');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText('Cine de verano');
  await expect(cards.nth(0)).toContainText(t('compatibility.score').replace('{{score}}', '30'));
  await expect(cards.nth(0)).toContainText(t('compatibility.reasons.SIMILAR_ACTIVITY'));
  await expect(cards.nth(0)).not.toContainText('A_REASON_FROM_THE_FUTURE');
  await expect(cards.nth(1)).toContainText(t('compatibility.score').replace('{{score}}', '80'));
  expect(sorts.at(-1)).toBeNull();

  // The order is a group named by its visible label
  const order = page.getByRole('group', { name: t('nearby.sort.label') });
  await order.locator(`p-togglebutton[aria-label="${t('nearby.sort.COMPATIBILITY')}"]`).click();
  await expect(cards.nth(0)).toContainText('Pádel 2 contra 2');
  expect(sorts.at(-1)).toBe('COMPATIBILITY');
  await expect(order).toBeVisible();

  await cards.nth(0).click();
  await expect(page).toHaveURL(new RegExp(`/plans/${PADEL}$`));
  const fits = page.locator('.plan-card__compatibility');
  await expect(fits).toContainText(t('compatibility.score').replace('{{score}}', '80'));
  await expect(fits).toContainText(t('compatibility.reasons.SAME_ACTIVITY'));
  await expect(fits).toContainText(t('compatibility.reasons.CLOSE_LEVEL'));
});
