import test from 'node:test';
import assert from 'node:assert/strict';
import { subscriptionReadback as sub, subscriptionEntitlement as ent } from './billing-readback.ts';

const by = (status) => ({ subscribed: true, subscription: { id: 'sub_x', status }, allSubscriptions: [] });
const free = { subscribed: false, subscription: null, allSubscriptions: [] };

test('entitlement only for active or trialing', () => {
  for (const s of ['active', 'trialing']) {
    assert.equal(sub(by(s), false, false, false), 'reported');
    assert.equal(ent(by(s), 'reported'), 'entitled');
  }
});

test('canceled, unpaid, incomplete, incomplete_expired and paused are never entitled', () => {
  for (const s of ['canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused']) {
    assert.equal(sub(by(s), false, false, false), 'reported');
    assert.equal(ent(by(s), 'reported'), 'not_entitled');
  }
});

test('past due keeps the plan but is never entitled', () => {
  assert.equal(ent(by('past_due'), 'reported'), 'payment_due');
});

test('free, demo, pending, unavailable and malformed never grant entitlement', () => {
  assert.equal(ent(free, 'free'), 'not_entitled');
  assert.equal(ent(free, 'pending'), 'unknown');
  assert.equal(ent(free, 'unavailable'), 'unknown');
  assert.equal(ent(free, 'demo'), 'unknown');
  assert.equal(ent(null, 'reported'), 'unknown');
  assert.equal(ent({ subscribed: true, subscription: { id: 'x', status: 42 } }, 'reported'), 'unknown');
});

test('a reported non-active status cannot name a paid plan in the component', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('./BillingAccount.tsx', import.meta.url), 'utf8');
  assert.match(src, /subscriptionEntitlement\(subsQuery\.data, subState\)/);
  assert.doesNotMatch(src, /const isSubscribed = subState === 'reported';/);
});
