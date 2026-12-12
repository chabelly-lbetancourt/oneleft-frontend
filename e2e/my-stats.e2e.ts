import { Page } from '@playwright/test';
import { ANA, expect, signIn, test } from './support/fixtures';

/**
 * HU-043 in the web: my statistics in my profile. The reputation service is answered in the browser, so the test
 * creates nothing and does not need a service that gives the statistics; only the sign-in and the profile go to the
 * real services.
 */
const month = (monthsAgo: number): string => {
  const date = new Date();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - monthsAgo);
  return date.toISOString().slice(0, 7);
};

const statistics = (page: Page, answer: { status?: number; json?: unknown }) =>
  page.route(
    (url) => url.pathname === '/api/v1/reputation/me/stats',
    (route) => route.fulfill(answer),
  );

const openProfile = async (page: Page) => {
  await page.goto('/profile');
  await signIn(page, ANA);
  await expect(page.locator('.profile-form')).toBeVisible();
};

test('shows my statistics in my profile: this month, my favourite activity and the months', async ({
  openPage,
  t,
}) => {
  const page = await openPage();
  await statistics(page, {
    json: {
      plansThisMonth: 6,
      plansCompleted: 42,
      plansOrganized: 12,
      plansJoined: 30,
      favoriteActivity: 'PADEL',
      activities: [
        { activity: 'PADEL', plans: 17 },
        { activity: 'RUNNING', plans: 9 },
      ],
      months: [
        { month: month(2), plans: 0, organized: 0, joined: 0 },
        { month: month(1), plans: 4, organized: 1, joined: 3 },
        { month: month(0), plans: 6, organized: 2, joined: 4 },
      ],
    },
  });
  await openProfile(page);

  const stats = page.locator('.my-stats');
  await expect(stats.getByRole('heading', { name: t('myStats.title') })).toBeVisible();
  await expect(stats.locator('.my-stats__month')).toHaveText(
    t('myStats.thisMonth').replace('{{count}}', '6'),
  );
  await expect(stats.locator('.my-stats__completed')).toHaveText('42');
  await expect(stats.locator('.my-stats__favorite')).toHaveText(t('activities.PADEL'));
  await expect(stats.locator('.my-stats__split-text')).toHaveText(
    t('myStats.split').replace('{{organized}}', '12').replace('{{joined}}', '30'),
  );
  await expect(stats.locator('.my-stats__activity')).toHaveCount(2);
  // The chart, with its numbers on it, and the same months as a table for a screen reader
  await expect(stats.locator('.chart__value')).toHaveText(['0', '4', '6']);
  await expect(stats.locator('.chart')).toHaveAttribute('aria-hidden', 'true');
  await expect(stats.getByRole('table', { name: t('myStats.monthsTitle') })).toBeAttached();
  await expect(stats.getByRole('row')).toHaveCount(4);
});

test('says there is nothing to count before my first plan', async ({ openPage, t }) => {
  const page = await openPage();
  await statistics(page, {
    json: {
      plansThisMonth: 0,
      plansCompleted: 0,
      plansOrganized: 0,
      plansJoined: 0,
      favoriteActivity: null,
      activities: [],
      months: [{ month: month(0), plans: 0, organized: 0, joined: 0 }],
    },
  });
  await openProfile(page);

  await expect(page.locator('.my-stats__empty')).toHaveText(t('myStats.empty'));
  await expect(page.locator('.my-stats .chart')).toHaveCount(0);
});

test('keeps my profile as it is when the service does not have the statistics', async ({
  openPage,
}) => {
  const page = await openPage();
  await statistics(page, { status: 404, json: { status: 404, title: 'Not Found' } });
  await openProfile(page);

  await expect(page.locator('.profile-card')).toBeVisible();
  await expect(page.locator('.my-stats')).toHaveCount(0);
});
