import { Route } from '@playwright/test';
import { ANA, expect, signIn, test } from './support/fixtures';

/**
 * HU-041 in the web: the organizer says what her plan costs each person and what it needs, and says she brings
 * something herself; the list of nearby plans shows the cost and what is missing. The plans service is answered in
 * the browser, so the test creates nothing and does not need a service that knows the needs; only the sign-in goes to
 * Keycloak.
 */
const PLAN_ID = '8a2d4f6b-1c3e-4a5b-9d7f-0e1a2b3c4d51';
const PALA = '8a2d4f6b-1c3e-4a5b-9d7f-0e1a2b3c4d52';
const PELOTAS = '8a2d4f6b-1c3e-4a5b-9d7f-0e1a2b3c4d53';

interface Item {
  id: string;
  name: string;
  covered: boolean;
  broughtBy: string | null;
  broughtByName: string | null;
}

/** The signed-in person, from the token the app sends */
const subjectOf = (route: Route): string => {
  const token = route.request().headers()['authorization']?.split(' ')[1] ?? '';
  const payload = token.split('.')[1] ?? '';
  return (JSON.parse(Buffer.from(payload, 'base64url').toString()) as { sub: string }).sub;
};

test('the organizer writes the cost and the material, brings something, and the list shows it', async ({
  openPage,
  t,
  lang,
}) => {
  // The amount is written and shown in the format of the language of the app
  const amount = lang === 'es' ? '4,35' : '4.35';
  const page = await openPage();
  const startsAt = new Date(Date.now() + 2 * 3600_000).toISOString();
  let cost: { amountCents: number; currency: string } | null = null;
  const material: Item[] = [
    { id: PALA, name: 'Pala de pádel', covered: false, broughtBy: null, broughtByName: null },
  ];
  const sentCosts: unknown[] = [];
  const plan = (organizerId: string) => ({
    id: PLAN_ID,
    organizerId,
    organizerName: 'Ana',
    activity: 'PADEL',
    title: 'Pádel con material',
    description: null,
    meetingPoint: { name: 'Pistas de la Albufera', latitude: 40.3912, longitude: -3.6288 },
    startsAt,
    spots: 3,
    occupied: 0,
    freeSpots: 3,
    level: null,
    status: 'OPEN',
    publishedAt: new Date().toISOString(),
    participants: [],
    waitlist: [],
    minimum: null,
    arrivals: [],
    costPerPerson: cost,
    material: material.map((item) => ({ ...item })),
  });
  await page.route(
    (url) => url.pathname === `/api/v1/plans/${PLAN_ID}`,
    (route) => route.fulfill({ json: plan(subjectOf(route)) }),
  );
  await page.route(
    (url) => url.pathname === `/api/v1/plans/${PLAN_ID}/cost`,
    (route) => {
      if (route.request().method() === 'PUT') {
        cost = route.request().postDataJSON();
        sentCosts.push(cost);
      } else {
        cost = null;
      }
      return route.fulfill({ json: plan(subjectOf(route)) });
    },
  );
  await page.route(
    (url) => url.pathname === `/api/v1/plans/${PLAN_ID}/material`,
    (route) => {
      const { name } = route.request().postDataJSON() as { name: string };
      material.push({ id: PELOTAS, name, covered: false, broughtBy: null, broughtByName: null });
      return route.fulfill({ status: 201, json: plan(subjectOf(route)) });
    },
  );
  await page.route(
    (url) => url.pathname === `/api/v1/plans/${PLAN_ID}/material/${PALA}/bringer`,
    (route) => {
      const me = subjectOf(route);
      material[0] = { ...material[0], covered: true, broughtBy: me, broughtByName: 'Ana' };
      return route.fulfill({ json: plan(me) });
    },
  );
  // Whatever else the page of the plan asks about it: nothing
  await page.route(
    (url) =>
      url.pathname.startsWith(`/api/v1/plans/${PLAN_ID}/`) &&
      !/\/(cost|material)/.test(url.pathname),
    (route) => route.fulfill({ status: 204 }),
  );
  await page.route(
    (url) => url.pathname === '/api/v1/plans/nearby',
    (route) => route.fulfill({ json: [{ plan: plan('someone-else'), distanceMeters: 300 }] }),
  );

  await page.goto('/profile');
  await signIn(page, ANA);
  await expect(page.locator('.profile-card')).toBeVisible();
  await page.goto(`/plans/${PLAN_ID}`);

  const needs = page.getByRole('region', { name: t('needs.title') });
  await expect(needs).toBeVisible();
  await expect(needs.locator('.material-item')).toContainText(t('needs.missing'));

  // 4,35 € is 435 cents exactly, not 434.99999…
  await needs.getByLabel(t('needs.costField')).fill(amount);
  await needs.getByRole('button', { name: t('needs.costSave') }).click();
  await expect(needs.locator('.plan-needs__amount')).toContainText(amount);
  expect(sentCosts).toEqual([{ amountCents: 435, currency: 'EUR' }]);
  await expect(needs.getByRole('status')).toContainText(amount);

  await needs.getByLabel(t('needs.addField')).fill('Bote de pelotas');
  // The name of the button also carries the glyph of its icon, so it is found by its place
  await needs.locator('.material-add button').click();
  await expect(needs.locator('.material-item')).toHaveCount(2);

  await needs
    .getByRole('button', { name: t('needs.bringLabel').replace('{{name}}', 'Pala de pádel') })
    .click();
  await expect(needs.locator('.material-item').first()).toContainText(t('needs.broughtByYou'));
  await expect(needs.getByRole('status')).toContainText('Pala de pádel');

  await page.goto('/plans/nearby');
  const card = page.locator('.nearby-card').first();
  await expect(card.locator('.ticket-cost')).toContainText(amount);
  await expect(card.locator('.ticket-missing')).toHaveText(t('needs.ticketMissingOne'));
});
