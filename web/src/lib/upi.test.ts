import {test} from 'node:test';
import assert from 'node:assert/strict';
import {upiLink} from './upi.ts';

test('upiLink fills amount in rupees and escapes text', () => {
  assert.equal(
    upiLink({id: 'demobistro@upi', payee: 'Demo & Bistro'}, 41000, 'abc'),
    'upi://pay?pa=demobistro%40upi&pn=Demo%20%26%20Bistro&am=410.00&cu=INR&tn=Order%20abc',
  );
});
