import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveOwnerNumber } from '../Guru Tech/lib/ownerIdentity.js';

test('configured owner number takes precedence over the linked session', () => {
  assert.equal(resolveOwnerNumber('+1 (202) 555-0123', { me: { id: '447700900123:7@s.whatsapp.net' } }), '12025550123');
});

test('blank owner setting falls back to the linked account phone JID', () => {
  assert.equal(resolveOwnerNumber('', { me: { id: '447700900123:7@s.whatsapp.net' } }), '447700900123');
});

test('invalid owner setting falls back to a valid session phone number', () => {
  assert.equal(resolveOwnerNumber('not-a-number', { me: { id: '447700900123@s.whatsapp.net' } }), '447700900123');
});

test('LID identifiers are not mistaken for phone numbers', () => {
  assert.equal(resolveOwnerNumber('', { me: { id: '123456789012345@lid' } }), '');
});

test('session without a usable phone JID resolves safely to no number', () => {
  assert.equal(resolveOwnerNumber('', { me: { id: 'device@unknown' } }), '');
});
