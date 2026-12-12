import {
  signatureValid, sign, newToken, tokenFromAddress, looksLikeBooking, gmailConfirmation, importGate,
  dailyKey, bookingsFromParse, emailPushCopy, trimImportLog } from '../../functions/src/emailImport';

describe('signatureValid', () => {
  const body = Buffer.from('{"to":"a@supernovatravel.xyz"}');
  it('accepts the Worker signature and rejects anything else', () => {
    expect(signatureValid(body, sign(body, 's3cret'), 's3cret')).toBe(true);
    expect(signatureValid(Buffer.from('{"to":"b"}'), sign(body, 's3cret'), 's3cret')).toBe(false);
    expect(signatureValid(body, sign(body, 'other'), 's3cret')).toBe(false);
    expect(signatureValid(body, undefined, 's3cret')).toBe(false);
    expect(signatureValid(body, 'zz', 's3cret')).toBe(false);
    expect(signatureValid(body, sign(body, ''), '')).toBe(false); // no secret configured: refuse
  });
});

describe('tokens and addresses', () => {
  it('makes 10-character a-z0-9 tokens', () => {
    const t = newToken();
    expect(t).toMatch(/^[a-z0-9]{10}$/);
    expect(newToken()).not.toBe(t);
  });
  it('reads the token from our domain only, ignoring case and +tags', () => {
    expect(tokenFromAddress('K7X2M9QPZ4@SupernovaTravel.xyz')).toBe('k7x2m9qpz4');
    expect(tokenFromAddress('k7x2m9qpz4+gmail@supernovatravel.xyz')).toBe('k7x2m9qpz4');
    expect(tokenFromAddress('Name <k7x2m9qpz4@supernovatravel.xyz>')).toBe('k7x2m9qpz4');
    expect(tokenFromAddress('k7x2m9qpz4@evil.xyz')).toBeNull();
    expect(tokenFromAddress('short@supernovatravel.xyz')).toBeNull();
    expect(tokenFromAddress('')).toBeNull();
  });
});

describe('looksLikeBooking', () => {
  it('lets confirmations through and keeps plainly unrelated mail out', () => {
    expect(looksLikeBooking('Your booking confirmation – Hotel Artemide', '', false)).toBe(true);
    expect(looksLikeBooking('Fwd: trip', 'Record locator: XK7P2Q', false)).toBe(true);
    expect(looksLikeBooking('Hello', 'see attached', true)).toBe(true);
    expect(looksLikeBooking('Weekly newsletter', 'Our favourite recipes', false)).toBe(false);
  });
});

describe('gmailConfirmation', () => {
  const body = `mark@example.com has requested to automatically forward mail to your email
address k7x2m9qpz4@supernovatravel.xyz.
Confirmation code: 123456789
To allow mark@example.com to automatically forward mail to your address, please click the link below`;
  it('pulls the code from Gmail\'s forwarding confirmation', () => {
    expect(gmailConfirmation('Gmail Team <forwarding-noreply@google.com>', '(#123456789) Gmail Forwarding Confirmation - Receive Mail from mark@example.com', body))
      .toBe('123456789');
  });
  it('ignores anything not from Google', () => {
    expect(gmailConfirmation('x@phish.com', 'Gmail Forwarding Confirmation', body)).toBeNull();
    expect(gmailConfirmation('forwarding-noreply@google.com', 'Something else', body)).toBeNull();
  });
});

describe('importGate', () => {
  const ok = { paid: true, consent: true, usedToday: 0, looksLikeBooking: true };
  it('checks Pro, then consent, then the daily cap, then the keyword filter', () => {
    expect(importGate(ok)).toBe('parse');
    expect(importGate({ ...ok, paid: false, consent: false })).toBe('needs_pro');
    expect(importGate({ ...ok, consent: false, usedToday: 99 })).toBe('needs_consent');
    expect(importGate({ ...ok, usedToday: 25, looksLikeBooking: false })).toBe('daily_limit');
    expect(importGate({ ...ok, looksLikeBooking: false })).toBe('not_booking');
  });
  it('the daily key is the UTC day', () => {
    expect(dailyKey(new Date('2026-10-04T23:30:00-07:00'))).toBe('email_imports_2026-10-05');
  });
});

describe('bookingsFromParse', () => {
  const ctx = { uid: 'u1', emailImportId: 'e1', nowIso: '2026-10-04T00:00:00.000Z' };
  it('maps each booking to its wallet document, with place fields', () => {
    const docs = bookingsFromParse({ bookings: [
      { kind: 'boarding_pass', fields: { airline: 'American', flightNumber: 'aa104', origin: 'jfk', destination: 'fco',
        destinationCity: 'Rome', destinationCountryCode: 'it', departureTime: '2026-07-25T12:10:00Z', departureLocalDate: '2026-07-25', seat: '14A' } },
      { kind: 'reservation', reservationType: 'hotel', fields: { title: 'Hotel Artemide', confirmationCode: '88213',
        checkIn: '2026-07-25', checkOut: '2026-07-28', city: 'Roma', countryCode: 'IT' } },
    ] }, ctx);
    expect(docs).toHaveLength(2);
    expect(docs[0]).toEqual({ collection: 'boarding_passes', title: 'AA104', emailKind: 'confirmation', data: expect.objectContaining({
      ownerUid: 'u1', source: 'email', emailImportId: 'e1', airline: 'American', flightNumber: 'AA104', origin: 'JFK',
      destination: 'FCO', status: 'upcoming', createdAt: ctx.nowIso, placeCity: 'Rome', placeCountryCode: 'IT',
      localDate: '2026-07-25', seat: '14A' }) });
    expect(docs[1]).toEqual({ collection: 'reservations', title: 'Hotel Artemide', emailKind: 'confirmation', data: expect.objectContaining({
      ownerUid: 'u1', source: 'email', type: 'hotel', title: 'Hotel Artemide', confirmationCode: '88213',
      checkIn: '2026-07-25', checkOut: '2026-07-28', placeCity: 'Roma', placeCountryCode: 'IT' }) });
  });
  it('drops entries missing what makes them a booking, and caps at 6', () => {
    expect(bookingsFromParse({ bookings: [{ kind: 'boarding_pass', fields: { airline: 'X' } }] }, ctx)).toEqual([]);
    expect(bookingsFromParse({ bookings: [{ kind: 'reservation', reservationType: 'activity', fields: {} }] }, ctx)).toEqual([]);
    expect(bookingsFromParse({ bookings: 'nope' }, ctx)).toEqual([]);
    expect(bookingsFromParse(null, ctx)).toEqual([]);
    const many = Array.from({ length: 9 }, (_, i) => ({ kind: 'reservation', reservationType: 'restaurant', fields: { title: `R${i}`, confirmationCode: `C${i}` } }));
    expect(bookingsFromParse({ bookings: many }, ctx)).toHaveLength(6);
  });
  it('an unknown reservation type becomes an activity; a date that is not a date is dropped', () => {
    const [d] = bookingsFromParse({ bookings: [{ kind: 'reservation', reservationType: 'spa', fields: { title: 'Spa', checkIn: 'soon', confirmationCode: 'S1' } }] }, ctx);
    expect(d.data.type).toBe('activity');
    expect(d.data.checkIn).toBeUndefined();
  });
});

describe('emailPushCopy', () => {
  it('reads naturally for each outcome', () => {
    expect(emailPushCopy([{ title: 'AA104' }], 'Rome in Spring', false))
      .toEqual({ title: 'Added to your wallet', body: 'AA104 · Rome in Spring' });
    expect(emailPushCopy([{ title: 'Hotel Artemide' }], null, true))
      .toEqual({ title: 'Is this for a trip?', body: 'Hotel Artemide — tap to choose' });
    expect(emailPushCopy([{ title: 'Hotel Artemide' }], null, false))
      .toEqual({ title: 'Added to your wallet', body: 'Hotel Artemide' });
    expect(emailPushCopy([{ title: 'A' }, { title: 'B' }], 'Rome in Spring', false))
      .toEqual({ title: 'Added 2 bookings to your wallet', body: 'Rome in Spring' });
  });
});

describe('trimImportLog', () => {
  it('keeps the newest entries', () => {
    const rows = Array.from({ length: 53 }, (_, i) => ({ id: `r${i}`, receivedAt: i }));
    expect(trimImportLog(rows).sort()).toEqual(['r0', 'r1', 'r2']);
    expect(trimImportLog(rows.slice(0, 10))).toEqual([]);
  });
});

describe('review fixes', () => {
  const { importIdFor } = require('../../functions/src/emailImport');
  const ctx = { uid: 'u1', emailImportId: 'e1', nowIso: '2026-10-04T00:00:00.000Z' };

  it('the same message for the same person always gets the same import id (redelivery imports once)', () => {
    const raw = Buffer.from('Message-ID: <a@b>\r\n\r\nhi');
    const a = importIdFor('u1', '<abc@mail.example>', raw);
    expect(a).toMatch(/^[0-9a-f]{40}$/);
    expect(importIdFor('u1', '<abc@mail.example>', Buffer.from('different body'))).toBe(a);
    expect(importIdFor('u2', '<abc@mail.example>', raw)).not.toBe(a);
    expect(importIdFor('u1', undefined, raw)).toBe(importIdFor('u1', undefined, raw));
    expect(importIdFor('u1', undefined, raw)).not.toBe(importIdFor('u1', undefined, Buffer.from('other')));
  });

  it('a reservation needs something that makes it a booking, not just a title', () => {
    expect(bookingsFromParse({ bookings: [{ kind: 'reservation', reservationType: 'hotel', fields: { title: 'Paris hotel deals' } }] }, ctx)).toEqual([]);
    expect(bookingsFromParse({ bookings: [{ kind: 'reservation', reservationType: 'hotel', fields: { title: 'Artemide', confirmationCode: '1' } }] }, ctx)).toHaveLength(1);
    expect(bookingsFromParse({ bookings: [{ kind: 'reservation', reservationType: 'restaurant', fields: { title: 'Luzzi', checkIn: '2026-07-26' } }] }, ctx)).toHaveLength(1);
  });

  it('a single booking returned without the list still counts', () => {
    expect(bookingsFromParse({ kind: 'reservation', reservationType: 'hotel', fields: { title: 'Artemide', confirmationCode: '1' } }, ctx)).toHaveLength(1);
  });

  it('caps what an email can write', () => {
    const [d] = bookingsFromParse({ bookings: [{ kind: 'reservation', reservationType: 'hotel',
      fields: { title: 'x'.repeat(5000), confirmationCode: 'c'.repeat(500), notes: 'n'.repeat(9000) } }] }, ctx);
    expect((d.data.title as string).length).toBeLessThanOrEqual(200);
    expect(d.title.length).toBeLessThanOrEqual(200);
    expect((d.data.confirmationCode as string).length).toBeLessThanOrEqual(100);
    expect((d.data.notes as string).length).toBeLessThanOrEqual(2000);
  });
});

describe('gmailConfirmationLink', () => {
  const { gmailConfirmationLink } = require('../../functions/src/emailImport');
  const body = `mark@example.com has requested to automatically forward mail to your email address k7x2m9qpz4@supernovatravel.xyz.
To allow mark@example.com to automatically forward mail to your address, please click the link below to confirm the request:

https://mail-settings.google.com/mail/vf-%5BANGjdJ8abc%5D-def123

If you click the link and it appears to be broken, please copy and paste it into a new browser window.`;

  it('finds Gmail\'s confirm link — Gmail no longer takes a typed code', () => {
    expect(gmailConfirmationLink(body)).toBe('https://mail-settings.google.com/mail/vf-%5BANGjdJ8abc%5D-def123');
  });
  it('only ever a Google https link, so a forged email cannot plant another', () => {
    expect(gmailConfirmationLink('click https://evil.example/mail/vf-x')).toBeNull();
    expect(gmailConfirmationLink('click http://mail-settings.google.com/mail/vf-x')).toBeNull();
    expect(gmailConfirmationLink('click https://mail-settings.google.com.evil.io/mail/vf-x')).toBeNull();
    expect(gmailConfirmationLink('no link here')).toBeNull();
  });
});

describe('transit tickets', () => {
  const ctx = { uid: 'u1', emailImportId: 'e1', nowIso: '2026-10-08T00:00:00.000Z' };
  it('a train ticket becomes a transit reservation with its route, times as printed, and both cities', () => {
    const [d] = bookingsFromParse({ bookings: [{ kind: 'reservation', reservationType: 'transit', fields: {
      title: 'ICE 918 Munich → Cologne', confirmationCode: '584772518091', checkIn: '2026-12-01',
      transitMode: 'train', operator: 'Deutsche Bahn', fromPlace: 'München Hbf', toPlace: 'Köln Messe/Deutz',
      departureLocalTime: '09:19', arrivalLocalTime: '13:29', seat: '55, 56 (car 39)',
      city: 'Cologne', countryCode: 'DE', originCity: 'Munich', originCountryCode: 'DE',
    } }] }, ctx);
    expect(d.collection).toBe('reservations');
    // Stored as an activity + transitMode: apps before 1.0.3 crash on an unknown reservation type.
    expect(d.data).toEqual(expect.objectContaining({
      type: 'activity', title: 'ICE 918 Munich → Cologne', checkIn: '2026-12-01', transitMode: 'train',
      operator: 'Deutsche Bahn', fromPlace: 'München Hbf', toPlace: 'Köln Messe/Deutz',
      departureLocalTime: '09:19', arrivalLocalTime: '13:29', seat: '55, 56 (car 39)',
      placeCity: 'Cologne', placeCountryCode: 'DE', originCity: 'Munich', originCountryCode: 'DE',
    }));
  });
  it('drops a time that is not HH:MM and an unknown mode', () => {
    const [d] = bookingsFromParse({ bookings: [{ kind: 'reservation', reservationType: 'transit', fields: {
      title: 'Ferry', confirmationCode: 'F1', departureLocalTime: '9am', transitMode: 'hovercraft' } }] }, ctx);
    expect(d.data.departureLocalTime).toBeUndefined();
    expect(d.data.transitMode).toBe('train'); // unknown mode: still a transit ticket
    expect(d.data.type).toBe('activity');
  });
});

describe('parse result for older apps', () => {
  const { forOlderApps } = require('../../functions/src/emailImport');
  it('never hands "transit" to an app that cannot draw it', () => {
    expect(forOlderApps({ kind: 'reservation', reservationType: 'transit', fields: { title: 'ICE 918' } }))
      .toEqual({ kind: 'reservation', reservationType: 'activity', fields: { title: 'ICE 918', transitMode: 'train' } });
    const hotel = { kind: 'reservation', reservationType: 'hotel', fields: { title: 'H' } };
    expect(forOlderApps(hotel)).toBe(hotel);
  });
});

describe('reservation times', () => {
  const ctx = { uid: 'u1', emailImportId: 'e1', nowIso: '2026-10-08T00:00:00.000Z' };
  it('keeps a restaurant’s time as printed, and drops one that is not HH:MM', () => {
    const [d] = bookingsFromParse({ bookings: [{ kind: 'reservation', reservationType: 'restaurant', fields: {
      title: 'Lokál Dlouhá', confirmationCode: 'L1', checkIn: '2026-11-19', time: '19:30' } }] }, ctx);
    expect(d.data.time).toBe('19:30');
    const [e] = bookingsFromParse({ bookings: [{ kind: 'reservation', reservationType: 'restaurant', fields: {
      title: 'Lokál Dlouhá', confirmationCode: 'L1', checkIn: '2026-11-19', time: '7:30pm' } }] }, ctx);
    expect(e.data.time).toBeUndefined();
  });
});


import { importNotice } from '../../functions/src/emailImport';

describe('emailKind on parsed bookings', () => {
  const ctx = { uid: 'u1', emailImportId: 'e1', nowIso: '2026-12-11T00:00:00Z' };
  it('reads it per booking, defaulting to confirmation', () => {
    const docs = bookingsFromParse({ bookings: [
      { kind: 'reservation', reservationType: 'hotel', emailKind: 'cancellation', fields: { title: 'Hotel Sacher', checkIn: '2026-11-24' } },
      { kind: 'reservation', reservationType: 'hotel', fields: { title: 'Moods', checkIn: '2026-11-18' } },
      { kind: 'reservation', reservationType: 'hotel', emailKind: 'nonsense', fields: { title: 'X', checkIn: '2026-11-18' } },
    ] }, ctx);
    expect(docs.map((d) => d.emailKind)).toEqual(['cancellation', 'confirmation', 'confirmation']);
    expect(docs[0].data.emailKind).toBeUndefined(); // never stored on the booking
  });
});

describe('importNotice', () => {
  const base = { update: {}, filled: [], changed: [], suggested: [], cancelled: false, stale: false };
  it('a change: what changed, old → new', () => {
    expect(importNotice('Train to Vienna', { ...base, changed: [{ field: 'departureLocalTime', from: '09:19', to: '09:49' }] }))
      .toEqual({ title: 'Train to Vienna changed', body: 'Departure 09:19 → 09:49' });
  });
  it('filled blanks: what was added', () => {
    expect(importNotice('Train to Vienna', { ...base, filled: [{ field: 'seat', from: null, to: '12A' }, { field: 'departureLocalTime', from: null, to: '09:19' }] }))
      .toEqual({ title: 'Updated Train to Vienna', body: 'Added the seat and departure' });
  });
  it('a cancellation', () => {
    expect(importNotice('Hotel Sacher', { ...base, cancelled: true })).toEqual({ title: 'Booking cancelled', body: 'Hotel Sacher was cancelled, per your email' });
  });
  it('a suggestion only', () => {
    expect(importNotice('Hotel Sacher', { ...base, suggested: ['checkOut'] })).toEqual({ title: 'Hotel Sacher', body: 'Your email has a different check-out — tap to review' });
  });
  it('probably the same', () => {
    expect(importNotice('Hotel Sacher', 'probably')).toEqual({ title: 'Saved to your wallet', body: 'Hotel Sacher · it may already be in your wallet' });
  });
  it('nothing changed or stale: no notice', () => {
    expect(importNotice('Hotel Sacher', base)).toBeNull();
    expect(importNotice('Hotel Sacher', { ...base, stale: true })).toBeNull();
  });
});

import { batchNotice } from '../../functions/src/emailImport';

describe('batchNotice (final review I1)', () => {
  const base = { update: {}, filled: [], changed: [], suggested: [], cancelled: false, stale: false };
  const changed = (from: string, to: string) => ({ ...base, changed: [{ field: 'departureLocalTime', from, to }] });
  it('a reminder for both legs that changes nothing: no push', () => {
    expect(batchNotice([], [{ title: 'Train to Vienna', result: base }, { title: 'Train to Prague', result: base }], null, false)).toBeNull();
  });
  it('both legs changed: says they changed, never "Added"', () => {
    expect(batchNotice([], [{ title: 'Train to Vienna', result: changed('09:19', '09:49') }, { title: 'Train to Prague', result: changed('17:02', '17:32') }], null, false))
      .toEqual({ title: 'Updated 2 bookings', body: 'Train to Vienna · Train to Prague' });
  });
  it('one leg changed among several: that leg\'s own notice', () => {
    expect(batchNotice([], [{ title: 'Train to Vienna', result: changed('09:19', '09:49') }, { title: 'Train to Prague', result: base }], null, false))
      .toEqual({ title: 'Train to Vienna changed', body: 'Departure 09:19 → 09:49' });
  });
  it('new bookings: the usual "Added" copy, counting only the new ones', () => {
    expect(batchNotice([{ title: 'Hotel Sacher' }, { title: 'Lokál' }], [{ title: 'Train to Vienna', result: base }], 'Christmas Markets', false))
      .toEqual({ title: 'Added 2 bookings to your wallet', body: 'Christmas Markets' });
  });
});
