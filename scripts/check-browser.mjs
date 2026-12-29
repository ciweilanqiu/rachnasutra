// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Vatsal Shah
// Browser checks on 127.0.0.1 only: browser mode on the broken fixture, then the
// docs site at 390 and 1440 px for DOM, geometry, axe and links.
import { existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { BrowserMissing, runBrowserAudit, serve } from '../dist/browser.js';
import { HTML, at, list, main, read, unesc } from './lib/check.mjs';

export const PAGES = ['index.html', '00-overview.html', '03-architecture.html', '11-deployment-and-ci.html', '14-faq-and-glossary.html', '16-validation-and-benchmarks.html', '30-comparison.html', '33-gaps-and-flows.html'];
export const WIDTHS = [390, 1440];

/** Judge one rendered page. Pure, so a planted-bad result can be tested. */
export function judgePage(label, r) {
  const errors = [];
  if (r.h1 !== 1) errors.push(`${label}: ${r.h1} h1 elements`);
  if (!r.main) errors.push(`${label}: no main content`);
  if (r.overflow > 1) errors.push(`${label}: ${r.overflow}px wider than the viewport`);
  if (r.brokenImages) errors.push(`${label}: ${r.brokenImages} broken image(s)`);
  if (r.wideDiagrams) errors.push(`${label}: ${r.wideDiagrams} diagram(s) wider than the viewport`);
  for (const v of r.violations) errors.push(`${label}: axe ${v}`);
  return errors;
}

/** Local links in the built site that point at nothing. */
export function brokenLinks(dir = HTML) {
  const errors = [];
  for (const f of list(dir).filter((x) => x.endsWith('.html') && !x.includes('/samples/'))) {
    const text = read(f);
    const end = text.indexOf('<script>window.__DOCS_INDEX__');
    const html = end < 0 ? text : text.slice(0, end);
    for (const [, href] of html.matchAll(/(?:href|src)="([^"#?]+)(?:[#?][^"]*)?"/g)) {
      const h = unesc(href);
      if (/^(https?:|mailto:|data:|\/\/)/.test(h)) continue;
      const target = path.posix.join(path.posix.dirname(f), decodeURI(h));
      if (!existsSync(at(target))) errors.push(`${f}: broken link ${h}`);
    }
  }
  return errors;
}

async function launch(chromium) {
  for (const channel of ['msedge', 'chrome', undefined]) {
    try { return await chromium.launch({ channel, headless: true }); } catch { /* next */ }
  }
  console.log('browser start-up failed; one retry recorded');
  return chromium.launch({ headless: true });
}

main(import.meta.url, 'check-browser', async () => {
  const shots = process.env.SHOTS || at('tmp/shots');
  mkdirSync(shots, { recursive: true });
  const errors = brokenLinks();
  // Lighthouse is left to the scheduled browser workflow.
  const load = (s) => (s === 'lighthouse' ? Promise.reject(new Error('skipped on pull requests')) : import(s));
  let run;
  try { run = await runBrowserAudit(at('fixtures/intentionally-broken-ui'), path.join(shots, 'fixture'), { load }); } catch (e) {
    if (!(e instanceof BrowserMissing)) throw e;
    console.log('browser start-up failed; one retry recorded');
    run = await runBrowserAudit(at('fixtures/intentionally-broken-ui'), path.join(shots, 'fixture'), { load });
  }
  errors.push(...run.errors.map((e) => `NOT_RUN ${e}`));
  if (!run.findings.some((f) => f.rule.startsWith('axe/'))) errors.push('broken fixture produced no axe findings');
  if (!statSync(run.screenshot).size) errors.push('fixture screenshot is empty');

  const { chromium } = await import('playwright');
  const { AxeBuilder } = await import('@axe-core/playwright');
  const browser = await launch(chromium);
  const site = await serve(at(HTML));
  try {
    for (const width of WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
      await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
      const page = await context.newPage();
      for (const name of PAGES) {
        await page.goto(new URL(name, site.url).href, { waitUntil: 'load' });
        const r = await page.evaluate(() => ({
          h1: document.querySelectorAll('h1').length,
          main: Boolean(document.querySelector('main')),
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          brokenImages: [...document.images].filter((i) => i.complete && i.currentSrc && i.naturalWidth === 0).length,
          wideDiagrams: [...document.querySelectorAll('img[src*="diagrams/"]')].filter((i) => i.getBoundingClientRect().right > document.documentElement.clientWidth + 1).length,
        }));
        if (name === '03-architecture.html') {
          for (const theme of ['light', 'dark']) {
            const shown = await page.evaluate(async (t) => {
              document.documentElement.setAttribute('data-theme', t);
              const imgs = [...document.querySelectorAll(`img.t-${t}[src*="diagrams/arch-"]`)];
              await Promise.all(imgs.map((i) => { i.loading = 'eager'; return i.decode().catch(() => {}); }));
              return imgs.filter((i) => i.offsetWidth > 0 && i.naturalWidth > 0).length;
            }, theme);
            if (shown !== 3) errors.push(`${name}@${width}: ${shown} of 3 architecture diagrams shown in ${theme}`);
          }
          await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
        }
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        r.violations = axe.violations.map((v) => `${v.id} (${v.nodes[0]?.target.join(' ')})`);
        errors.push(...judgePage(`${name}@${width}`, r));
        await page.screenshot({ path: path.join(shots, `${name.replace('.html', '')}-${width}.png`) });
      }
      await context.close();
    }
  } finally {
    await browser.close();
    await site.close();
  }
  return errors;
});
