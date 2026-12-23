/**
 * The referral link page (spec 2026-12-22): supernovatravel.xyz/r/{code} — the inviter's first name, the month offer,
 * and store links that carry the code through the install (Play's install referrer; the App Store button copies the
 * link first, which the new app reads once). Same page shell as the trip-invite page. Pure.
 */
import { escapeHtml } from './tripPreview';
import { APP_STORE_URL, page } from './tripInviteLinks';
import { referralUrl } from './referrals';

const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.supernovatravel.app';

export function referralPageHtml(a: { inviterFirstName: string | null; code: string | null }): string {
  if (!a.code || !a.inviterFirstName) {
    return page('Join Supernova', `
<p class="eyebrow">SUPERNOVA</p>
<h1>Join Supernova</h1>
<p class="lede">Plan trips your way or with AI, and keep all your bookings in one place.</p>
<a class="store" href="${APP_STORE_URL}">Download on the App Store</a>
<a class="store" href="${PLAY_URL}">Get it on Google Play</a>`);
  }
  const who = escapeHtml(a.inviterFirstName);
  const url = referralUrl(a.code);
  return page(`${who} invited you to Supernova`, `
<p class="eyebrow">A GIFT FROM A FRIEND</p>
<h1>${who} invited you to Supernova</h1>
<p class="lede">Join and get a month of Pro free. Plan trips your way or with AI, and keep all your bookings in one place.</p>
<a class="cta" href="supernova://r/${escapeHtml(a.code)}">Open in Supernova</a>
<a class="store" data-copy="${escapeHtml(url)}" href="${APP_STORE_URL}">Download on the App Store</a>
<a class="store" href="${escapeHtml(`${PLAY_URL}&referrer=ref%3D${a.code}`)}">Get it on Google Play</a>
<p class="note">Install Supernova and sign up, and your free month is added. Already have it? Open in Supernova.</p>
<script>
// The App Store can't carry the invite through an install: copy the link so the new app can find it after sign-up.
document.querySelectorAll('[data-copy]').forEach(function (a) {
  a.addEventListener('click', function (e) {
    e.preventDefault();
    var go = function () { location.href = a.href; };
    try { navigator.clipboard.writeText(a.getAttribute('data-copy')).then(go, go); } catch (_) { go(); }
  });
});
</script>`);
}
