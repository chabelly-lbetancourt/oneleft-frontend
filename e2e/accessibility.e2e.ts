import { ANA, expect, signIn, test } from './support/fixtures';

/**
 * HU-046 in the web: the organizer declares what makes the place accessible, the plan and the nearby list say it in
 * words, and the nearby plans can be filtered by it. The plans service is answered in the browser, so the test
 * creates nothing and does not need a service that knows the accessibility; only the sign-in goes to Keycloak.
 */
const ACCESSIBLE = '8a2d4f6b-1c3e-4a5b-9d7f-0e1a2b3c4d41';
const UNKNOWN = '8a2d4f6b-1c3e-4a5b-9d7f-0e1a2b3c4d42';
const DIEGO = '5d1c7c2e-2f0b-4d6e-9a43-0c1e7a9b0002';

const plan = (id: string, title: string, accessibility?: string[]) => ({
  id,
  organizerId: DIEGO,
  organizerName: 'Diego',
  activity: 'BOARD_GAMES',
  title,
  description: null,
  // Without the list, as an older service answers: nothing declared
  meetingPoint: {
    name: 'Cafetería de la plaza',
    latitude: 40.3912,
    longitude: -3.6288,
    ...(accessibility ? { accessibility } : {}),
  },
  startsAt: new Date(Date.now() + 2 * 3600_000).toISOString(),
  spots: 2,
  occupied: 0,
  freeSpots: 2,
  level: null,
  status: 'OPEN',
  publishedAt: new Date().toISOString(),
  participants: [],
  waitlist: [],
  minimum: null,
  arrivals: [],
});

test('declares the accessibility of the place, says it in the plan and the list and filters by it', async ({
  openPage,
  t,
}) => {
  const page = await openPage();
  const accessible = plan(ACCESSIBLE, 'Catan sin escalones', [
    'WHEELCHAIR_ACCESSIBLE',
    'ACCESSIBLE_TOILET',
  ]);
  const unknown = plan(UNKNOWN, 'Partida sin datos del lugar');
  const sent: { meetingPoint: { accessibility?: string[] } }[] = [];
  const filters: string[][] = [];
  // No place suggestions (HU-071): the place is written and located by hand
  await page.route(
    (url) => url.pathname === '/api/v1/places',
    (route) => route.fulfill({ json: [] }),
  );
  await page.route(
    (url) => url.pathname === '/api/v1/plans',
    (route) => {
      if (route.request().method() !== 'POST') {
        return route.continue();
      }
      sent.push(route.request().postDataJSON());
      return route.fulfill({
        status: 201,
        json: accessible,
        headers: { Location: `/api/v1/plans/${ACCESSIBLE}` },
      });
    },
  );
  await page.route(
    (url) => url.pathname === `/api/v1/plans/${ACCESSIBLE}`,
    (route) => route.fulfill({ json: accessible }),
  );
  // Whatever else the page of the plan asks about it: nothing
  await page.route(
    (url) => url.pathname.startsWith(`/api/v1/plans/${ACCESSIBLE}/`),
    (route) => route.fulfill({ status: 204 }),
  );
  await page.route(
    (url) => url.pathname === '/api/v1/plans/nearby',
    (route) => {
      const asked = new URL(route.request().url()).searchParams.getAll('accessibility');
      filters.push(asked);
      return route.fulfill({
        json: (asked.length ? [accessible] : [accessible, unknown]).map((nearby) => ({
          plan: nearby,
          distanceMeters: 300,
        })),
      });
    },
  );

  await page.goto('/plans/new');
  await signIn(page, ANA);
  await expect(page.locator('.publish-form')).toBeVisible();

  await page.locator('p-select').click();
  await page.getByRole('option', { name: t('activities.BOARD_GAMES'), exact: true }).click();
  await page.locator('#title').fill(accessible.title);
  await page.locator(`p-togglebutton[aria-label="${t('publish.in120')}"]`).click();
  await page.locator('#placeName').fill(accessible.meetingPoint.name);
  await page.getByRole('button', { name: t('publish.here') }).click();
  await expect(page.locator('.meeting-coordinates')).toBeVisible();
  // A group of boxes named by its legend, each one by its label
  const declare = page.getByRole('group', { name: t('accessibility.title') });
  await expect(declare).toContainText(t('accessibility.hint'));
  await declare.getByLabel(t('accessibility.features.WHEELCHAIR_ACCESSIBLE')).check();
  await declare.getByLabel(t('accessibility.features.ACCESSIBLE_TOILET')).check();
  await page.getByRole('button', { name: t('publish.submit') }).click();

  await expect(page).toHaveURL(new RegExp(`/plans/${ACCESSIBLE}`));
  expect(sent).toHaveLength(1);
  expect([...(sent[0].meetingPoint.accessibility ?? [])].sort()).toEqual([
    'ACCESSIBLE_TOILET',
    'WHEELCHAIR_ACCESSIBLE',
  ]);
  const inPlan = page.locator('.plan-card__accessibility');
  await expect(inPlan).toContainText(t('accessibility.features.WHEELCHAIR_ACCESSIBLE'));
  await expect(inPlan).toContainText(t('accessibility.features.ACCESSIBLE_TOILET'));
  await expect(inPlan).toContainText(t('accessibility.declared'));

  await page.goto('/plans/nearby');
  const cards = page.locator('.nearby-card');
  await expect(cards).toHaveCount(2);
  expect(filters.at(-1)).toEqual([]);
  await expect(cards.nth(0)).toContainText(t('accessibility.features.WHEELCHAIR_ACCESSIBLE'));
  // Nothing declared says nothing, never «not accessible»
  await expect(cards.nth(1).locator('.plan-accessibility__feature')).toHaveCount(0);

  const filter = page.getByRole('group', { name: t('accessibility.title') });
  await filter
    .locator(`p-togglebutton[aria-label="${t('accessibility.features.WHEELCHAIR_ACCESSIBLE')}"]`)
    .click();
  await expect(cards).toHaveCount(1);
  expect(filters.at(-1)).toEqual(['WHEELCHAIR_ACCESSIBLE']);
  await expect(cards.nth(0)).toContainText(accessible.title);
});
