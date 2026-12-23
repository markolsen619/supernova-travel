/**
 * The referral link page (spec 2026-12-22): supernovatravel.xyz/r/{code} — the inviter's first name, the month offer,
 * and store links that carry the code through the install (Play's install referrer; the App Store button copies the
 * link first, which the new app reads once). Same page shell as the trip-invite page. Pure.
 */
import { escapeHtml } from './tripPreview';
import { APP_STORE_URL, page } from './tripInviteLinks';
import { referralUrl } from './referrals';

const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.supernovatravel.app';

/** Apple's and Google's official badges, as on the bio link page (linksPage.ts). `apple` / `play` are the links' attributes. */
const storeBadges = (apple: string, play: string) => `
<style>
  .stores { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:16px; }
  @media (max-width:360px) { .stores { grid-template-columns:1fr; } }
  .stores a { display:flex; align-items:center; justify-content:center; min-height:54px; border-radius:12px; }
  .stores img { width:auto; max-width:100%; display:block; }
  .badge-apple { height:46px; }
  /* Google's badge carries its own transparent margin. */
  .badge-play { height:68px; margin-block:-11px; }
</style>
<div class="stores">
<a ${apple} aria-label="Download on the App Store"><img class="badge-apple" src="/links/app-store-badge.svg" alt="Download on the App Store"></a>
<a ${play} aria-label="Get it on Google Play"><img class="badge-play" src="/links/google-play-badge.png" alt="Get it on Google Play"></a>
</div>`;

export function referralPageHtml(a: { inviterFirstName: string | null; code: string | null }): string {
  if (!a.code || !a.inviterFirstName) {
    return page('Join Supernova', `
<p class="eyebrow">SUPERNOVA</p>
<h1>Join Supernova</h1>
<p class="lede">Plan trips your way or with AI, and keep all your bookings in one place.</p>${storeBadges(`href="${APP_STORE_URL}"`, `href="${PLAY_URL}"`)}`);
  }
  const who = escapeHtml(a.inviterFirstName);
  const url = referralUrl(a.code);
  return page(`${who} invited you to Supernova`, `
<p class="eyebrow">A GIFT FROM A FRIEND</p>
<h1>${who} invited you to Supernova</h1>
<p class="lede">Join and get a month of Pro free. Plan trips your way or with AI, and keep all your bookings in one place.</p>
<a class="cta" href="supernova://r/${escapeHtml(a.code)}">Open in Supernova</a>${storeBadges(`data-copy="${escapeHtml(url)}" href="${APP_STORE_URL}"`, `href="${escapeHtml(`${PLAY_URL}&referrer=ref%3D${a.code}`)}"`)}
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
