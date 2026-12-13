import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCompactVolume,
  formatCountdown,
  formatPrice,
  getCandleCloseInfo,
  roundPrice,
} from './marketFormat.js';

test('roundPrice rounds XAUUSD and BTCUSD to 2 decimal places', () => {
  assert.equal(roundPrice('XAUUSD', 3704.286), 3704.29);
  assert.equal(roundPrice('BTCUSD', 47649.214), 47649.21);
});

test('formatPrice formats numbers with thousand separators and 2 decimals', () => {
  assert.equal(formatPrice('XAUUSD', 3704.2), '3,704.20');
  assert.equal(formatPrice('BTCUSD', 47649.5), '47,649.50');
});

test('formatCompactVolume summarizes large volumes cleanly', () => {
  assert.equal(formatCompactVolume(2_500_000_000), '2.50B');
  assert.equal(formatCompactVolume(12_340_000), '12.34M');
  assert.equal(formatCompactVolume(4_200), '4.20K');
});

test('formatCountdown formats mm:ss and hh:mm:ss properly', () => {
  assert.equal(formatCountdown(75), '01:15');
  assert.equal(formatCountdown(3665), '01:01:05');
  assert.equal(formatCountdown(-5), '00:00');
});

test('getCandleCloseInfo computes exact close timestamp and remaining countdown', () => {
  const nowMs = 1_700_001_000_000; // 1700001000 sec (H1 bucket: 1699999200..1700002800)
  const info = getCandleCloseInfo('H1', nowMs);
  assert.equal(info.openTimeSec, 1_699_999_200);
  assert.equal(info.closeTimeSec, 1_700_002_800);
  assert.equal(info.remainingSec, 1800);
  assert.equal(info.countdownLabel, '30:00');
});
