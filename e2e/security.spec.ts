import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';

const FIRST_RUN_TIME = new Date('2026-12-23T09:00:00Z');

test('serves a self-only CSP and safety headers and loads the interface without policy violations', async ({
  page,
  server,
}) => {
  await page.addInitScript(() => {
    const violations: string[] = [];
    (window as unknown as { __rokaCspViolations: string[] }).__rokaCspViolations = violations;
    document.addEventListener('securitypolicyviolation', (event) => {
      violations.push(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });

  await page.clock.install({ time: FIRST_RUN_TIME });
  const response = await page.goto(`${server.baseUrl}/`);
  expect(response).not.toBeNull();
  const headers = response?.headers() ?? {};

  const csp = headers['content-security-policy'];
  expect(csp).toBeDefined();
  expect(csp).not.toMatch(/https?:\/\//);
  expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("style-src 'self'");
  expect(csp).toContain("img-src 'self'");
  expect(csp).toContain("font-src 'self'");
  expect(csp).toContain("connect-src 'self'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("base-uri 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("form-action 'self'");
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['referrer-policy']).toBe('no-referrer');
  expect(headers['cross-origin-opener-policy']).toBe('same-origin');
  expect(headers['cross-origin-resource-policy']).toBe('same-origin');
  expect(headers['permissions-policy']).toContain('camera=()');
  expect(headers['permissions-policy']).toContain('geolocation=()');
  expect(headers['permissions-policy']).toContain('microphone=()');
  expect(headers['access-control-allow-origin']).toBeUndefined();

  await expect(page).toHaveURL(/\/week\/2026-12-23$/);
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();
  await expect(page.getByText('No events this week')).toBeVisible();

  const violations = await page.evaluate(
    () => (window as unknown as { __rokaCspViolations: string[] }).__rokaCspViolations,
  );
  expect(violations).toEqual([]);
});

test('automated accessibility checks find no critical or serious issues', async ({
  page,
  server,
}) => {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/`);
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();

  const results = await new AxeBuilder({ page }).analyze();
  const blocking = results.violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
  expect(blocking).toEqual([]);
});
