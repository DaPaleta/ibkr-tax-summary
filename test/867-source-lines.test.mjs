/**
 * Tests for the 867 source-line catalog + get/set accessors (`node --test`).
 * Proves: reading defaults blanks to 0, writing mutates the `f867` in place (creating nested maps
 * when a page was missing), and the show/picker partition reacts to values and reveals.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SOURCE_LINES,
  getLineValue,
  setLineValue,
  partitionLines,
  lineByPath,
} from '../lib/867/source-lines.js'

/** A minimal extract867Fields-shaped object (IBI 2024 worked example, trimmed). */
function sampleF867() {
  return {
    meta: { taxYear: 2024, broker: 'IBI' },
    capitalGains: {
      taxableGainByRate: { 25: 5686 },
      lossesAvailable: 10378,
      totalSales: 93969,
      transactions: 16,
      taxWithheld: 0,
    },
    dividend: { incomeByRate: { 0: 9, 25: 341 }, foreignByRate: null, taxWithheld: 85 },
    interest: { incomeByRate: { 15: 3673 }, foreignByRate: null, taxWithheld: 551 },
  }
}

test('getLineValue reads nested rate maps and scalars, defaulting blanks to 0', () => {
  const f = sampleF867()
  assert.equal(getLineValue(f, 'cap.gain.25'), 5686)
  assert.equal(getLineValue(f, 'cap.losses'), 10378)
  assert.equal(getLineValue(f, 'cap.sales'), 93969)
  assert.equal(getLineValue(f, 'int.income.15'), 3673)
  assert.equal(getLineValue(f, 'div.income.25'), 341)
  // Absent rate / scalar → 0, not undefined/NaN.
  assert.equal(getLineValue(f, 'cap.gain.15'), 0)
  assert.equal(getLineValue(f, 'int.income.35'), 0)
})

test('getLineValue tolerates a missing category (null page)', () => {
  const f = { capitalGains: null, dividend: null, interest: null }
  assert.equal(getLineValue(f, 'cap.gain.25'), 0)
  assert.equal(getLineValue(f, 'div.income.15'), 0)
})

test('setLineValue mutates in place and creates nested maps when missing', () => {
  const f = { capitalGains: null, dividend: null, interest: null }
  setLineValue(f, 'cap.gain.20', 1000)
  setLineValue(f, 'div.income.15', 200)
  setLineValue(f, 'int.tax', 30)
  assert.equal(f.capitalGains.taxableGainByRate[20], 1000)
  assert.equal(f.dividend.incomeByRate[15], 200)
  assert.equal(f.interest.taxWithheld, 30)
})

test('setLineValue overwrites an existing extracted value', () => {
  const f = sampleF867()
  setLineValue(f, 'cap.gain.25', 6000)
  assert.equal(f.capitalGains.taxableGainByRate[25], 6000)
})

test('non-finite writes coerce to 0', () => {
  const f = sampleF867()
  setLineValue(f, 'cap.sales', NaN)
  assert.equal(f.capitalGains.totalSales, 0)
})

test('partitionLines shows valued lines, hides zero lines, honors reveals', () => {
  const f = sampleF867()
  const { visible, hidden } = partitionLines(f, ['int.income.25'])
  const vPaths = new Set(visible.map((l) => l.path))
  // Extracted, non-zero → visible.
  assert.ok(vPaths.has('cap.gain.25'))
  assert.ok(vPaths.has('int.income.15'))
  assert.ok(vPaths.has('div.income.25'))
  // Zero but revealed → visible.
  assert.ok(vPaths.has('int.income.25'))
  // Zero, not revealed → hidden (offered in picker).
  assert.ok(hidden.some((l) => l.path === 'cap.gain.15'))
  // Every line lands in exactly one bucket.
  assert.equal(visible.length + hidden.length, SOURCE_LINES.length)
})

test('lineByPath resolves catalog descriptors with dest annotations', () => {
  assert.equal(lineByPath('cap.sales').dest, 'נספח ג שדה 56 → txt256')
  assert.equal(lineByPath('div.income.15').dest, 'טבלת עזר → txt060')
  // A rate with no dedicated main-form field degrades honestly (no fabricated id).
  assert.ok(/אין שדה ייעודי/.test(lineByPath('div.income.4').dest))
  assert.equal(lineByPath('nope.nope'), null)
})
