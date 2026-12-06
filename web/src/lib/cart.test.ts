import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyCartChanges, cleanCart} from './cart.ts';

const available = new Set([1, 2, 3]);

test('applies valid changes; 0 removes', () => {
  const r = applyCartChanges({1: 2, 2: 1}, {changes: [{menu_item_id: 1, quantity: 3}, {menu_item_id: 2, quantity: 0}, {menu_item_id: 3, quantity: 1}]}, available);
  assert.deepEqual(r, {cart: {1: 3, 3: 1}});
});

test('rejects the whole update on any bad change, leaving the cart alone', () => {
  const cart = {1: 2};
  for (const input of [
    {changes: [{menu_item_id: 1, quantity: 3}, {menu_item_id: 99, quantity: 1}]}, // not on the menu
    {changes: [{menu_item_id: 1, quantity: 100}]},
    {changes: [{menu_item_id: 1, quantity: 1.5}]},
    {changes: [{menu_item_id: 1, quantity: -1}]},
    {changes: [{menu_item_id: '1', quantity: 1}]},
    {changes: []},
    null,
  ]) {
    assert.ok('error' in applyCartChanges(cart, input, available), JSON.stringify(input));
  }
  assert.deepEqual(cart, {1: 2});
});

test('cleans a browser-sent cart', () => {
  assert.deepEqual(cleanCart({1: 2, 2: 0, 3: 100, 99: 1, x: 1}, available), {1: 2});
  assert.deepEqual(cleanCart('nope', available), {});
});
