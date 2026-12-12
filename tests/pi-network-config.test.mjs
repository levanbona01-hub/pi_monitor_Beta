import test from 'node:test';
import assert from 'node:assert/strict';
import { horizonBase, horizonHref } from '../PiMonitor_API_v2_5_0_dev.js';

test('Worker defaults to Pi Mainnet when PI_NETWORK is omitted', () => {
  assert.equal(horizonBase({}), 'https://api.mainnet.minepi.com');
});

test('Worker selects Pi Testnet when PI_NETWORK=testnet', () => {
  assert.equal(horizonBase({ PI_NETWORK: 'testnet' }), 'https://api.testnet.minepi.com');
});

test('Worker rejects unsupported Pi network values', () => {
  assert.throws(() => horizonBase({ PI_NETWORK: 'devnet' }), /PI_NETWORK/);
});

test('Horizon pagination links must stay on the configured network', () => {
  const testnet = { PI_NETWORK: 'testnet' };
  assert.equal(horizonHref('/accounts/GABC', testnet), 'https://api.testnet.minepi.com/accounts/GABC');
  assert.throws(() => horizonHref('https://api.mainnet.minepi.com/accounts/GABC', testnet), /mạng Pi đã cấu hình/);
});
