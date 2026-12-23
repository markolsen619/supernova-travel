/** Hosting /r/** → the referral link page (spec 2026-12-22). Only the inviter's first name leaves the database. */
import { onRequest } from 'firebase-functions/v2/https';
import * as admin from 'firebase-admin';
import { firstNameOf, isReferralCode } from './referrals';
import { referralPageHtml } from './referralPage';

export const referralPage = onRequest({ region: 'us-central1', memory: '256MiB', maxInstances: 5 }, async (req, res) => {
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=60, s-maxage=300');
  try {
    const code = (req.path.match(/\/r\/([^/?#]+)/) ?? [])[1] ?? null;
    if (!isReferralCode(code)) { res.status(200).send(referralPageHtml({ inviterFirstName: null, code: null })); return; }
    const owner = (await admin.firestore().doc(`referralCodes/${code}`).get()).data()?.uid as string | undefined;
    const user = owner ? (await admin.firestore().doc(`users/${owner}`).get()).data() : undefined;
    const name = user ? firstNameOf(user.fullName ?? user.displayName) : null;
    res.status(200).send(referralPageHtml({ inviterFirstName: user ? name : null, code: user ? code : null }));
  } catch {
    res.status(200).send(referralPageHtml({ inviterFirstName: null, code: null }));
  }
});
