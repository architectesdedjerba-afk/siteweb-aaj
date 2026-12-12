/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Test de fumée avant déploiement : sert le site compilé (dist/) avec
 * `vite preview`, l'ouvre dans Chromium avec une API simulée, et vérifie que
 * les pages publiques et tous les onglets de l'espace adhérents (compte
 * super-admin) s'affichent sans planter. Code de sortie 1 au moindre échec,
 * ce qui arrête le déploiement.
 *
 *   npm run build && node scripts/smoke-test.mjs
 *
 * Nécessite le paquet `playwright` (installé à la volée en CI, sans être
 * ajouté aux dépendances du projet).
 */

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PORT = 4179;
const BASE = `http://127.0.0.1:${PORT}`;

const PUBLIC_PAGES = [
  '/',
  '/aaj',
  '/evennements',
  '/partenaires',
  '/emplois',
  '/demander-adhesion',
  '/devenir-partenaire',
  '/mentions-legales',
  '/application',
];

const MEMBER_TABS = [
  'dashboard', 'commissions', 'bibliotheque', 'documents', 'annuaire', 'jobs', 'publish-job',
  'calls', 'member-partners', 'unesco', 'settings', 'news-history', 'admin-ads', 'admin-calls',
  'admin-card-logins', 'admin-chat', 'admin-comite', 'admin-commissions', 'admin-config',
  'admin-documents', 'admin-jobs', 'admin-members', 'admin-messages', 'admin-news',
  'admin-page-about', 'admin-page-home', 'admin-page-partners', 'admin-partners',
  'admin-profile-requests', 'admin-roles', 'admin-unesco', 'admin-unesco-requests', 'partner-ads',
];

const ADMIN = {
  uid: 'smoke-admin',
  email: 'smoke@example.test',
  displayName: 'Smoke Admin',
  firstName: 'Smoke',
  lastName: 'Admin',
  role: 'super-admin',
  status: 'active',
};

/** API simulée : listes vides, compte super-admin connecté (ou non). */
function mockApi(loggedIn) {
  return async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (body, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/api/auth/me') {
      return loggedIn ? json({ user: ADMIN, role: null }) : json({ error: 'unauthenticated' }, 401);
    }
    if (path === '/api/unesco/geojson') {
      return json({ type: 'FeatureCollection', features: [], bbox: null, sources: [] });
    }
    // Panneaux dont la réponse a une forme propre : une erreur suffit au test.
    if (path.startsWith('/api/auth/card') || path.startsWith('/api/notifications/schema')) {
      return json({ error: 'smoke' }, 500);
    }
    const m = path.match(/^\/api\/collections\/([^/]+)(?:\/([^/]+))?$/);
    if (m) {
      if (m[1] === 'users' && m[2]) return json({ item: ADMIN });
      if (m[2]) {
        if (req.method() === 'GET') return json({ error: 'not_found' }, 404);
        return json({ item: { id: m[2] } });
      }
      if (req.method() === 'GET') return json({ items: [] });
      return json({ item: { id: 'smoke' } });
    }
    return json({ items: [], count: 0 });
  };
}

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* pas encore prêt */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Le serveur ${url} ne répond pas.`);
}

async function checkPage(page, url, label, failures, errors) {
  errors.length = 0;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const text = await page.locator('body').innerText();
  const crashed = /Oups ! Quelque chose s'est mal passé/i.test(text);
  if (crashed || errors.length) {
    failures.push(`${label} : ${crashed ? 'écran d’erreur affiché' : ''} ${errors.join(' | ')}`.trim());
    console.log(`  ✗ ${label}`);
  } else {
    console.log(`  ✓ ${label}`);
  }
}

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  stdio: 'ignore',
});
let exitCode = 1;
try {
  await waitForServer(BASE);
  const browser = await chromium.launch();
  const failures = [];
  const errors = [];

  for (const loggedIn of [false, true]) {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
    // Seul le site local est joignable (cartes, polices… bloquées).
    await context.route(
      (url) => !url.href.startsWith(BASE),
      (route) => route.abort()
    );
    await context.route(`${BASE}/api/**`, mockApi(loggedIn));
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));

    if (!loggedIn) {
      console.log('Pages publiques :');
      for (const p of PUBLIC_PAGES) await checkPage(page, BASE + p, p, failures, errors);
    } else {
      console.log('Espace adhérents (super-admin) :');
      for (const t of MEMBER_TABS) {
        await checkPage(page, `${BASE}/espace-adherents?tab=${t}`, `onglet ${t}`, failures, errors);
      }
    }
    await context.close();
  }
  await browser.close();

  if (failures.length) {
    console.error(`\n${failures.length} échec(s) :\n- ${failures.join('\n- ')}`);
  } else {
    console.log('\nTout s’affiche sans erreur.');
    exitCode = 0;
  }
} catch (err) {
  console.error(err);
} finally {
  server.kill();
}
process.exit(exitCode);
