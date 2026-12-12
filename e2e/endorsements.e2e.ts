import { Page } from '@playwright/test';
import { ANA, expect, signIn, test } from './support/fixtures';

/**
 * HU-061 in the web: who vouches for the level of Diego in his hobbies, and endorsing it. The users, social and
 * reputation services are answered in the browser, the endorsement too, so the test creates nothing and does not need
 * a reputation service that has the endorsements. Only the sign-in goes to Keycloak.
 */
const DIEGO = '5d1c7c2e-2f0b-4d6e-9a43-0c1e7a9b0002';

/** Diego with two hobbies; `endorsements` answers his endorsements, as the service would or with a 404 */
const diego = async (page: Page, endorsements: Parameters<Page['route']>[1]) => {
  await page.route(
    (url) => url.pathname === `/api/v1/social/people/${DIEGO}`,
    (route) =>
      route.fulfill({
        json: {
          userId: DIEGO,
          name: 'Diego',
          visibility: 'PUBLIC',
          followers: 1,
          following: 0,
          relation: 'NONE',
          followsMe: false,
          activityVisible: false,
        },
      }),
  );
  await page.route(
    (url) => url.pathname === `/api/v1/users/${DIEGO}/profile`,
    (route) =>
      route.fulfill({
        json: {
          userId: DIEGO,
          displayName: 'Diego',
          bio: null,
          zoneName: 'Vallecas',
          hobbies: [
            { activity: 'PADEL', level: 'INTERMEDIATE' },
            { activity: 'RUNNING', level: 'ADVANCED' },
          ],
        },
      }),
  );
  await page.route(
    (url) => url.pathname.startsWith('/api/v1/reputation/people/'),
    (route) =>
      route.fulfill({
        json: /\/(badges|kudos)$/.test(new URL(route.request().url()).pathname)
          ? []
          : { userId: DIEGO, score: 45, plansCompleted: 3, plansOrganized: 1, activities: 2 },
      }),
  );
  // Registered after the others of the reputation service: the latest route that matches answers
  await page.route(
    (url) => url.pathname === `/api/v1/reputation/people/${DIEGO}/endorsements`,
    endorsements,
  );
  await page.route(
    (url) => url.pathname === '/api/v1/users/photos',
    (route) => route.fulfill({ json: [] }),
  );
  await page.goto('/profile');
  await signIn(page, ANA);
  await expect(page.locator('.profile-card')).toBeVisible();
  await page.goto(`/people/${DIEGO}`);
};

test('says who vouches for a level and endorses another one after asking', async ({
  openPage,
  t,
}) => {
  const page = await openPage();
  let endorsed: unknown = null;
  await diego(page, (route) => {
    if (route.request().method() === 'POST') {
      endorsed = route.request().postDataJSON();
      return route.fulfill({
        status: 201,
        json: { receiverId: DIEGO, ...(endorsed as object), givenAt: new Date().toISOString() },
      });
    }
    return route.fulfill({
      json: {
        userId: DIEGO,
        endorsements: [
          { activity: 'PADEL', level: 'INTERMEDIATE', count: 7 },
          ...(endorsed ? [{ activity: 'RUNNING', level: 'ADVANCED', count: 1 }] : []),
        ],
        mine: endorsed
          ? [{ activity: 'RUNNING', level: 'ADVANCED', givenAt: new Date().toISOString() }]
          : [],
        endorsable: endorsed ? [] : ['RUNNING'],
      },
    });
  });

  const chips = page.locator('.hobby-chip');
  await expect(chips).toHaveCount(2);
  await expect(chips.first()).toContainText(t('endorsements.endorsedBy').replace('{{count}}', '7'));
  await expect(chips.nth(1).locator('.hobby-chip__endorsed')).toHaveCount(0);

  // Only running can be endorsed; it asks first and says it is for good and anonymous
  await expect(page.locator('.endorse-button')).toHaveCount(1);
  await page.locator('.endorse-button button').click();
  const confirm = page.locator('.endorse-confirm');
  await expect(confirm).toBeFocused();
  await expect(confirm.locator('.endorse-confirm__hint')).toHaveText(
    t('endorsements.confirmHint').replace('{{name}}', 'Diego'),
  );
  expect(endorsed).toBeNull();

  await confirm.getByRole('button', { name: t('endorsements.confirm') }).click();
  await expect(page.locator('.endorse-status')).toContainText(
    t('endorsements.done')
      .replace('{{name}}', 'Diego')
      .replace('{{activity}}', t('activities.RUNNING')),
  );
  expect(endorsed).toEqual({ activity: 'RUNNING', level: 'ADVANCED' });
  await expect(chips.nth(1)).toContainText(t('endorsements.endorsedBy').replace('{{count}}', '1'));
  await expect(page.locator('.endorse-button')).toHaveCount(0);
});

test('keeps the hobbies as they are when the service does not have the endorsements', async ({
  openPage,
  t,
}) => {
  const page = await openPage();
  await diego(page, (route) =>
    route.fulfill({ status: 404, json: { status: 404, title: 'Not Found' } }),
  );

  await expect(page.locator('.hobby-chip')).toHaveCount(2);
  await expect(page.locator('.hobby-chip').first()).toContainText(t('levels.INTERMEDIATE'));
  await expect(page.locator('.hobby-chip__endorsed')).toHaveCount(0);
  await expect(page.locator('.endorse-button')).toHaveCount(0);
});
