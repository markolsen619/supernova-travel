// scripts/funnel-report.mjs — read-only funnel report (spec docs/superpowers/specs/2026-12-17-crash-reporting-and-funnel-design.md)
// Usage: (cd functions && npm run build) && node scripts/funnel-report.mjs [--weeks N] [--include-owner]
import { createRequire } from 'node:module';
import os from 'node:os';
const require = createRequire(import.meta.url);
const admin = require('../functions/node_modules/firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require(`${os.homedir()}/.config/supernova/service-account.json`)) });
const { funnelRows, formatReport } = require('../functions/lib/funnelReport.js');

const db = admin.firestore();
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const weeks = Math.max(1, Number(arg('--weeks') ?? 4) || 4);

// Test accounts never count: the editorial account(s), the App Review demo account, and the owner unless asked.
const exclude = new Set((await db.collection('users').where('isEditorial', '==', true).get()).docs.map((d) => d.id));
const testEmails = ['appreview@galaxielabs.space', ...(process.argv.includes('--include-owner') ? [] : ['olsen.mark85@gmail.com'])];
for (const email of testEmails) {
  try { exclude.add((await admin.auth().getUserByEmail(email)).uid); } catch { /* not an account */ }
}

const docs = (await db.collection('funnel').get()).docs.map((d) => ({ uid: d.id, data: d.data() }));
console.log(formatReport(funnelRows(docs, exclude, Date.now(), weeks)));
console.log(`\n${docs.length} funnel records; ${exclude.size} test accounts left out.`);
