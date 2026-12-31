/** V20.36: npm run test:dark opens every page, tab, list and window of the portals in the dark theme and reads the colours (about 15 minutes). PORTALS=, VIEWS= and WIDTHS= narrow it down. */
Object.assign(process.env, { CRAWL: '1', THEMES: 'dark', WIDTHS: process.env.WIDTHS || 'laptop' });
await import('./portals.browser.mjs');
