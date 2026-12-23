import type { CDPSession, Page } from '@playwright/test';
import { expect, spaceNamed, test } from './support.js';

/** Móvil de gama media con 4G lento: el mismo perfil que usa Lighthouse. */
async function slowPhone(page: Page): Promise<CDPSession> {
  const session = await page.context().newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  return session;
}

// Las máquinas compartidas de CI van a trompicones: allí solo se detecta un empeoramiento claro.
const MAX_LCP = process.env.CI ? 4000 : 2500;

const observe = (page: Page) =>
  page.addInitScript(() => {
    const vitals = { lcp: 0, cls: 0, moved: [] as string[] };
    Object.assign(window, { vitals });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) vitals.lcp = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
        sources: { node?: Element | null }[];
      })[]) {
        if (entry.hadRecentInput) continue;
        vitals.cls += entry.value;
        vitals.moved.push(...entry.sources.map(({ node }) => node?.className ?? '?'));
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
const read = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { vitals: { lcp: number; cls: number; moved: string[] } }).vitals,
  );

for (const name of ['portada', 'salas', 'sala', 'talleres'] as const) {
  test(`${name}: peso, LCP y saltos en un móvil lento`, async ({ page, request }) => {
    const path =
      name === 'sala'
        ? `/salas/${(await spaceNamed(request, 'Sala Tipos')).id}`
        : { portada: '/', salas: '/salas', talleres: '/talleres' }[name];
    await observe(page);
    const session = await slowPhone(page);
    const scripts = new Set<string>();
    let bytes = 0;
    session.on('Network.responseReceived', ({ requestId, type }) => {
      if (type === 'Script') scripts.add(requestId);
    });
    session.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
      if (scripts.has(requestId)) bytes += encodedDataLength;
    });
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const { lcp } = await read(page);
    const initial = bytes;

    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 300) {
        window.scrollTo(0, y);
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
    });
    await page.waitForLoadState('networkidle');
    const { cls, moved } = await read(page);
    const summary = `JS ${Math.round(initial / 1000)} kB, LCP ${Math.round(lcp)} ms, CLS ${cls.toFixed(3)}`;
    console.log(`${name}: ${summary}`);

    expect(initial, summary).toBeLessThan(200_000);
    expect(lcp, summary).toBeLessThan(MAX_LCP);
    expect(cls, `${summary} ${moved.join(' | ')}`).toBeLessThan(0.05);
  });
}
