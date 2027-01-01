import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const out = path.resolve(args[args.indexOf('--out') + 1] || 'test-results/workspace-browser.json');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-workspace-browser-'));
const marker = path.join(directory, '.benchmark-owner');
fs.writeFileSync(marker, String(process.pid), { flag: 'wx' });
process.env.NEXUSTAVERN_DATA_DIR = directory;
let instance;
let browser;
try {
  fs.mkdirSync(path.join(directory, 'characters'));
  for (let index = 0; index < 800; index++) {
    const name = `Fixture ${String(index).padStart(4, '0')}`;
    fs.writeFileSync(path.join(directory, 'characters', `${name}.json`), JSON.stringify({ name, description: 'Synthetic library card', first_mes: 'Hello', extensions: {} }));
  }
  const { startServer } = await import('../../server/index.js');
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  instance = await startServer({ port, host: '127.0.0.1', open: false, reclaim: false, signals: false });
  const base = `http://127.0.0.1:${instance.server.address().port}`;
  browser = await chromium.launch({ headless: true });
  const results = [];
  for (const profile of [
    { name: 'desktop', viewport: { width: 1600, height: 1000 }, cpuRate: 1, latency: 0, throughput: -1 },
    { name: 'mobile-emulation', viewport: { width: 390, height: 844 }, cpuRate: 4, latency: 80, throughput: 200000 },
  ]) {
    for (let repetition = 0; repetition < 3; repetition++) {
      const context = await browser.newContext({ viewport: profile.viewport, reducedMotion: 'reduce',
        isMobile: profile.cpuRate > 1, hasTouch: profile.cpuRate > 1 });
      await context.addInitScript(() => {
        localStorage.setItem('nexustavern_onboarding_dismissed_v1', '1');
        localStorage.setItem('nexustavern_ui_session_v1', JSON.stringify({ leftTab: 'chats', rightTab: 'selected', leftOpen: true, rightOpen: true }));
      });
      const page = await context.newPage();
      const errors = [];
      const network = [];
      page.on('requestfailed', (request) => network.push({ url: request.url(), failed: request.failure() }));
      page.on('response', (response) => network.push({ url: response.url(), status: response.status(), headers: response.headers() }));
      page.on('console', (message) => { if (message.type() === 'error') network.push({ console: message.text() }); });
      page.on('pageerror', (error) => errors.push(error.message));
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setBlockedURLs', { urls: ['*fonts.googleapis.com*', '*fonts.gstatic.com*'] });
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: profile.latency,
        downloadThroughput: profile.throughput, uploadThroughput: profile.throughput });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuRate });
      await cdp.send('Performance.enable');
      await page.addInitScript(() => {
        globalThis.__longTasks = [];
        new PerformanceObserver((list) => globalThis.__longTasks.push(...list.getEntries().map((entry) => entry.duration)))
          .observe({ type: 'longtask', buffered: true });
      });
      const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((metric) => [metric.name, metric.value]));
      for (const cache of ['cold', 'warm']) {
        const started = Date.now();
        if (cache === 'cold') await page.goto(base);
        else await page.reload();
        await page.locator('.bb-app-shell').waitFor({ state: 'visible', timeout: 15000 }).catch(async (error) => {
          console.error(JSON.stringify({ errors, network, resources: await page.evaluate(() => performance.getEntriesByType('resource').map((entry) => entry.toJSON())), body: (await page.locator('body').innerText()).slice(0, 1500),
            scripts: await page.locator('script[src]').evaluateAll((elements) => elements.map((element) => element.src)) }));
          throw error;
        });
        await page.waitForFunction(() => globalThis.document.querySelectorAll('.bb-splash-screen').length === 0, null, { timeout: 60000 });
        const readyMs = Date.now() - started;
        await page.waitForTimeout(300);
        const loaded = await metrics();
        const resources = await page.evaluate(() => ({
          navigation: performance.getEntriesByType('navigation')[0].toJSON(),
          resources: performance.getEntriesByType('resource').filter((entry) => /\/assets\/.*\.(js|css)$/.test(entry.name))
            .map((entry) => ({ name: new URL(entry.name).pathname, transferSize: entry.transferSize,
              encodedBodySize: entry.encodedBodySize, decodedBodySize: entry.decodedBodySize })),
          longTasks: globalThis.__longTasks, nodes: globalThis.document.getElementsByTagName('*').length,
        }));
        await page.waitForTimeout(1000);
        const idle = await metrics();
        assert.deepEqual(errors, [], 'Production application must not throw');
        results.push({ profile: profile.name, repetition, cache, readyMs, ...resources,
          heapBytes: loaded.JSHeapUsedSize, idleTaskMs: (idle.TaskDuration - loaded.TaskDuration) * 1000 });
      }
      if (profile.name === 'desktop' && repetition === 0) {
        await page.getByRole('button', { name: 'Chars', exact: true }).click();
        await page.locator('.bb-char-gallery').waitFor({ timeout: 30000 });
        await page.getByRole('button', { name: 'Settings', exact: true }).click();
        await page.waitForTimeout(1000);
        assert.equal(await page.getByRole('alert').count(), 0, 'Deferred settings opens without a chunk failure');
        const scrim = page.locator('.bb-tome-scrim');
        if (await scrim.isVisible()) await scrim.click();
        const qrTrigger = page.getByRole('button', { name: 'Remote Access & QR Pairing', exact: true });
        await qrTrigger.click();
        await page.locator('.bb-remote-modal').waitFor();
        await page.getByRole('button', { name: 'Done', exact: true }).click();
        await page.locator('.bb-remote-modal').waitFor({ state: 'hidden' });
        await qrTrigger.click();
        await page.locator('.bb-remote-modal').waitFor();
        await page.getByRole('button', { name: 'Done', exact: true }).click();
        await page.locator('.bb-remote-modal').waitFor({ state: 'hidden' });
        await page.keyboard.press('Control+Shift+U');
        await page.getByText('NexusTavern UI Kit & Token Sandbox', { exact: true }).waitFor();
        assert.deepEqual(errors, []);
      }
      await context.close();
    }
  }
  await browser.close(); browser = null;
  assert.deepEqual(await instance.shutdown(), { graceful: true, timedOut: false });
  const report = { status: 0, node: process.version, browser: 'Chromium headless', cpu: os.cpus()[0]?.model,
    fixture: { cards: 800, chats: 0 }, profiles: 'Desktop loopback and viewport/4x CPU/1.6Mbps/80ms emulation, not a physical phone. Reduced motion, external fonts blocked. Cold browser cache then reload; OS cache not flushed.',
    noImages: true, results };
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ status: 0, out, navigations: results.length }));
} finally {
  await browser?.close();
  if (instance?.server.listening) await instance.shutdown();
  if (fs.readFileSync(marker, 'utf8') === String(process.pid)) fs.rmSync(directory, { recursive: true, force: true });
}