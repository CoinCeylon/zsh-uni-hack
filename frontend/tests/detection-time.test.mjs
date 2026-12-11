import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectionTimestamp, localDateTime } from '../lib/detection-time.mjs';

test('Now uses the local date and time and preserves the selected instant', () => {
  const instant = new Date('2026-12-11T20:45:09Z');
  const { date, time } = localDateTime(instant);
  assert.equal(date, new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000).toISOString().slice(0, 10));
  assert.equal(detectionTimestamp(date, time), instant.toISOString());
});

test('typed time accepts hours and minutes or seconds and rejects invalid inputs', () => {
  assert.equal(detectionTimestamp('2026-12-11', ' 9:05 '), new Date(2026, 11, 11, 9, 5).toISOString());
  assert.equal(detectionTimestamp('2026-12-11', '23:01:59'), new Date(2026, 11, 11, 23, 1, 59).toISOString());
  for (const time of ['24:00', '12:60', '14:35:61', '3pm', '']) {
    assert.equal(detectionTimestamp('2026-12-11', time), undefined);
  }
  assert.equal(detectionTimestamp('2026-02-30', '12:00'), undefined);
});
