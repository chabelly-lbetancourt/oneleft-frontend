import { Route } from '@playwright/test';
import { ANA, API_URL, expect, KEYCLOAK_URL, signIn, test } from './support/fixtures';

/**
 * A link for a trusted contact (HU-034). Whoever goes to a plan creates it from the page of the plan, sees its address
 * only then and can revoke it; the contact opens it without an account. The plan, its links and what the contact sees
 * are answered in the browser, so the tests create nothing; only the sign-in of the first one goes to Keycloak.
 */
const PLAN_ID = '8a2d4f6b-1c3e-4a5b-9d7f-0e1a2b3c4d91';
const LINK_ID = '5b1f0c2e-7a3d-4e6f-8b9a-1c2d3e4f5a6b';
/** Made up, with the shape of a real one (43 characters of Base64 for URLs) */
const SECRET = 'e2e-Zm9yLXRlc3RzLW9ubHktbm90LWEtcmVhbC1vbmU';

/** The signed-in person, from the token the app sends */
const subjectOf = (route: Route): string => {
  const token = route.request().headers()['authorization']?.split(' ')[1] ?? '';
  const payload = token.split('.')[1] ?? '';
  return (JSON.parse(Buffer.from(payload, 'base64url').toString()) as { sub: string }).sub;
};

test('creates a link for a trusted contact, shows it once and revokes it', async ({
  openPage,
  baseURL,
  t,
}) => {
  const page = await openPage();
  const startsAt = new Date(Date.now() + 90 * 60_000).toISOString();
  const expiresAt = new Date(Date.now() + 270 * 60_000).toISOString();
  const link = { id: LINK_ID, planId: PLAN_ID, createdAt: new Date().toISOString(), expiresAt };
  const url = `${baseURL}/trusted/${SECRET}`;
  const calls: string[] = [];
  let links: (typeof link)[] = [];
  // A browser without a share sheet: the link is copied, and the test reads what was copied
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          (globalThis as unknown as { copied: string }).copied = text;
          return Promise.resolve();
        },
      },
    });
  });
  await page.route(
    (address) => address.pathname === `/api/v1/plans/${PLAN_ID}`,
    (route) =>
      route.fulfill({
        json: {
          id: PLAN_ID,
          organizerId: subjectOf(route),
          organizerName: 'Ana',
          activity: 'PADEL',
          title: 'Pádel 2 contra 2',
          description: null,
          meetingPoint: { name: 'Pistas de la Albufera', latitude: 40.3912, longitude: -3.6288 },
          startsAt,
          spots: 3,
          occupied: 2,
          freeSpots: 1,
          level: null,
          status: 'OPEN',
          publishedAt: new Date().toISOString(),
          participants: [],
          waitlist: [],
          arrivals: [],
        },
      }),
  );
  await page.route(
    (address) => address.pathname.startsWith(`/api/v1/plans/${PLAN_ID}/`),
    (route) => route.fulfill({ status: 204 }),
  );
  // Registered last, so it answers before the catch-all of the plan above
  await page.route(
    (address) => address.pathname.startsWith(`/api/v1/plans/${PLAN_ID}/trusted-links`),
    (route) => {
      const method = route.request().method();
      calls.push(method);
      if (method === 'POST') {
        links = [link];
        return route.fulfill({ status: 201, json: { ...link, url, token: SECRET } });
      }
      if (method === 'DELETE') {
        links = [];
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: { items: links } });
    },
  );
  await page.goto('/profile');
  await signIn(page, ANA);
  await expect(page.locator('.profile-card')).toBeVisible();

  await page.goto(`/plans/${PLAN_ID}`);
  const section = page.getByRole('region', { name: t('trusted.title') });
  await expect(section).toContainText(t('trusted.sees'));
  await expect(section).toContainText(t('trusted.once'));
  expect(calls).not.toContain('POST');

  await section.getByRole('button', { name: t('trusted.create') }).click();

  // The address is on the screen this once, with the warning, and has been copied
  const created = page.getByRole('group', { name: t('trusted.createdTitle') });
  await expect(created).toContainText(url);
  await expect(created).toContainText(t('trusted.onceNow'));
  await expect(section.getByRole('status').filter({ hasText: t('trusted.copied') })).toBeVisible();
  expect(await page.evaluate(() => (globalThis as unknown as { copied: string }).copied)).toBe(url);
  // Never kept in the storage of the browser
  const stored = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
  );
  expect(stored).not.toContain(SECRET);

  await created.getByRole('button', { name: t('trusted.done') }).click();
  await expect(section).not.toContainText(SECRET);
  await expect(section.locator('.trusted-link')).toHaveCount(1);

  // Revoking asks first
  const revokeLabel = t('trusted.revokeLabel').replace('{{number}}', '1');
  await section.getByRole('button', { name: revokeLabel }).click();
  const confirm = section.getByRole('group', { name: revokeLabel });
  await expect(confirm).toContainText(t('trusted.revokeConfirm'));
  expect(calls).not.toContain('DELETE');
  await confirm.getByRole('button', { name: t('trusted.revokeYes') }).click();

  await expect(section.getByRole('status').filter({ hasText: t('trusted.revoked') })).toBeVisible();
  await expect(section.locator('.trusted-link')).toHaveCount(0);
  expect(calls.filter((method) => method === 'DELETE')).toHaveLength(1);
});

test('a trusted contact sees the plan without an account, and one message when the link shows nothing', async ({
  openPage,
  baseURL,
  t,
}) => {
  const page = await openPage();
  let available = true;
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('websocket', (socket) => requests.push(socket.url()));
  // The only sites the page may talk to: the app itself, the API and Keycloak of the environment of the tests.
  // By host, not by origin: the live reload of ng serve opens ws://localhost:4200, which is the app itself
  const allowed = new Set(
    [baseURL, API_URL, KEYCLOAK_URL].map((address) => new URL(address!).host),
  );
  /** data: and blob: addresses are made in the browser: nothing goes out with them */
  const leaves = (address: string) => {
    const { protocol, host } = new URL(address);
    return protocol !== 'data:' && protocol !== 'blob:' && !allowed.has(host);
  };
  await page.route(
    (address) => address.pathname === `/api/v1/public/plans/trusted-links/${SECRET}`,
    (route) =>
      available
        ? route.fulfill({
            json: {
              title: 'Pádel 2 contra 2',
              activity: 'PADEL',
              activityOther: null,
              meetingPoint: {
                name: 'Pistas de la Albufera',
                latitude: 40.3912,
                longitude: -3.6288,
              },
              startsAt: new Date(Date.now() + 90 * 60_000).toISOString(),
              endsAt: new Date(Date.now() + 270 * 60_000).toISOString(),
              status: 'CANCELLED',
              organizerName: 'Ana García',
              sharedBy: 'Lucía Martín',
              expiresAt: new Date(Date.now() + 270 * 60_000).toISOString(),
            },
          })
        : route.fulfill({
            status: 404,
            contentType: 'application/problem+json',
            json: { status: 404, code: 'trustedLink.notFound' },
          }),
  );

  await page.goto(`/trusted/${SECRET}`);

  // No session and none asked for: the page stays where it is
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('trusted.page.heading'));
  expect(new URL(page.url()).pathname).toBe(`/trusted/${SECRET}`);
  const card = page.locator('.trusted-card');
  await expect(card).toContainText('Pádel 2 contra 2');
  await expect(card.locator('.trusted-status')).toContainText(t('trusted.page.statuses.CANCELLED'));
  await expect(card.locator('.trusted-place')).toContainText('Pistas de la Albufera');
  await expect(card.locator('.trusted-organizer')).toHaveText('Ana García');
  await expect(card.locator('.trusted-shared-by')).toHaveText('Lucía Martín');
  await expect(card.locator('.trusted-place a')).toHaveAttribute('referrerpolicy', 'no-referrer');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
  // Nothing about the person is asked for, nothing goes to another site and the secret is not kept
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.filter(leaves)).toEqual([]);
  const stored = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
  );
  expect(stored).not.toContain(SECRET);

  // Expired, revoked or never there: the same single message
  available = false;
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('trusted.page.unavailable'));
  await expect(page.locator('.trusted-card')).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe(`/trusted/${SECRET}`);
});
