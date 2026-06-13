/**
 * Catalog of the *source* fields on a single Form 867, laid out by the form's own anatomy
 * (867 א+ב capital gains; 867 ג dividend & interest), plus get/set accessors into the
 * `extract867Fields` result shape. Environment-agnostic and pure.
 *
 * The panel uses this to render an editable, reviewable mirror of each broker's 867:
 *   - show the lines that extracted a value,
 *   - let the user reveal & fill any other possible line on demand (the picker),
 *   - and write edits straight back into the file's `f867`, which `aggregate867` already reads —
 *     so corrections re-feed the §92 waterfall with no extra plumbing.
 *
 * `dest` is a *descriptive* note of where the number belongs on Form 1301 (review aid). It is NOT
 * a promise the extension auto-fills that cell — the destination fill-targets table (driven by the
 * waterfall + `mapping.js`) remains the source of truth for what actually gets written.
 */

/** Rate buckets each 867 block can carry (union across the real broker samples). */
// 0% included so an exempt gain that extracted a value is still shown for review, even though
// exempt gains do not enter §ג (see 867_to_1301_mapping.md); its dest annotation says so.
export const GAIN_RATES = [0, 15, 20, 25, 30, 35]
export const DIVIDEND_RATES = [0, 4, 15, 20, 23, 25]
export const INTEREST_RATES = [0, 10, 15, 20, 23, 25, 35]

/** Block ids and their Hebrew section titles (mirror the 867 sub-certificates). */
export const BLOCKS = {
  capgains: '867 א+ב — רווח הון מניירות ערך',
  dividend: '867 ג — דיבידנד מניירות ערך',
  interest: '867 ג — ריבית/דמי ניכיון מניירות ערך',
}

/** Net interest/dividend transfer ids on the main 1301, by rate (for honest dest annotation). */
const INTDIV_MAIN = { 15: 'txt060', 20: 'txt067', 25: 'txt141/txt157', 30: 'txt055' }
const intDivDest = (rate) =>
  INTDIV_MAIN[rate] ? `טבלת עזר → ${INTDIV_MAIN[rate]}` : 'טבלת עזר (אין שדה ייעודי בטופס)'

/**
 * Build the full catalog of possible source lines for an 867.
 * Each line: { path, block, label, rate?, dest, subset? }.
 * `path` is a stable `a.b[.rate]` key consumed by get/set below.
 */
export const SOURCE_LINES = [
  // --- 867 א+ב: capital gain on securities -------------------------------------------------
  ...GAIN_RATES.map((rate) => ({
    path: `cap.gain.${rate}`,
    block: 'capgains',
    rate,
    label: `רווח חייב במס לפני קיזוז @${rate}%`,
    dest: rate === 0 ? 'פטור — לא נכנס לנספח ג' : 'נספח ג · רווח חייב, שורה 1',
  })),
  { path: 'cap.losses', block: 'capgains', label: 'הפסדים ברי קיזוז', dest: 'קיזוז §92 (מחושב)' },
  { path: 'cap.sales', block: 'capgains', label: 'מחזור מכירות כולל (שדה 256)', dest: 'נספח ג שדה 56 → txt256' },
  { path: 'cap.tx', block: 'capgains', label: 'מספר עסקאות', dest: '— (מידע בלבד)' },
  { path: 'cap.tax', block: 'capgains', label: 'מס שנוכה במקור (שדה 040)', dest: 'זיכוי מס — טופס ראשי' },

  // --- 867 ג: dividend ---------------------------------------------------------------------
  ...DIVIDEND_RATES.map((rate) => ({
    path: `div.income.${rate}`,
    block: 'dividend',
    rate,
    label: `הכנסה מדיבידנד לפני קיזוז @${rate}%`,
    dest: intDivDest(rate),
  })),
  ...DIVIDEND_RATES.map((rate) => ({
    path: `div.foreign.${rate}`,
    block: 'dividend',
    rate,
    label: `מזה דיבידנד מחו"ל @${rate}% (כלול לעיל)`,
    dest: 'טפסים 1323/1324',
    subset: true,
  })),
  { path: 'div.tax', block: 'dividend', label: 'מס שנוכה במקור מדיבידנד', dest: 'זיכוי מס — טופס ראשי' },

  // --- 867 ג: interest / discount ----------------------------------------------------------
  ...INTEREST_RATES.map((rate) => ({
    path: `int.income.${rate}`,
    block: 'interest',
    rate,
    label: `הכנסה מריבית/דמי ניכיון לפני קיזוז @${rate}%`,
    dest: intDivDest(rate),
  })),
  ...INTEREST_RATES.map((rate) => ({
    path: `int.foreign.${rate}`,
    block: 'interest',
    rate,
    label: `מזה ריבית מחו"ל @${rate}% (כלול לעיל)`,
    dest: 'טפסים 1323/1324',
    subset: true,
  })),
  { path: 'int.refund', block: 'interest', label: 'החזר בגין קיזוז הפסדי הון', dest: 'בדיקת התאמה (לא נכנס לטופס)' },
  { path: 'int.tax', block: 'interest', label: 'מס שנוכה במקור מריבית', dest: 'זיכוי מס — טופס ראשי' },
]

const LINE_BY_PATH = Object.fromEntries(SOURCE_LINES.map((l) => [l.path, l]))

/** Read a source line's current value from an `f867`, defaulting absent/blank to 0. */
export function getLineValue(f867, path) {
  const [a, b, rate] = path.split('.')
  if (a === 'cap') {
    const cg = f867.capitalGains ?? {}
    if (b === 'gain') return cg.taxableGainByRate?.[rate] ?? 0
    if (b === 'losses') return cg.lossesAvailable ?? 0
    if (b === 'sales') return cg.totalSales ?? 0
    if (b === 'tx') return cg.transactions ?? 0
    if (b === 'tax') return cg.taxWithheld ?? 0
  }
  if (a === 'div') {
    const d = f867.dividend ?? {}
    if (b === 'income') return d.incomeByRate?.[rate] ?? 0
    if (b === 'foreign') return d.foreignByRate?.[rate] ?? 0
    if (b === 'tax') return d.taxWithheld ?? 0
  }
  if (a === 'int') {
    const i = f867.interest ?? {}
    if (b === 'income') return i.incomeByRate?.[rate] ?? 0
    if (b === 'foreign') return i.foreignByRate?.[rate] ?? 0
    if (b === 'refund') return i.refundForLossOffset ?? 0
    if (b === 'tax') return i.taxWithheld ?? 0
  }
  return 0
}

/** Ensure a nested category object exists, then assign. */
function ensure(obj, key) {
  if (obj[key] == null || typeof obj[key] !== 'object') obj[key] = {}
  return obj[key]
}

/**
 * Write a source line's value back into `f867` *in place* (creating nested rate maps / category
 * objects when the extractor returned null because a page was missing). The mutated `f867` is what
 * `aggregate867` reads, so the §92 waterfall recomputes from edits with no further wiring.
 */
export function setLineValue(f867, path, value) {
  const v = Number.isFinite(value) ? value : 0
  const [a, b, rate] = path.split('.')
  if (a === 'cap') {
    const cg = ensure(f867, 'capitalGains')
    if (b === 'gain') ensure(cg, 'taxableGainByRate')[rate] = v
    else if (b === 'losses') cg.lossesAvailable = v
    else if (b === 'sales') cg.totalSales = v
    else if (b === 'tx') cg.transactions = v
    else if (b === 'tax') cg.taxWithheld = v
  } else if (a === 'div') {
    const d = ensure(f867, 'dividend')
    if (b === 'income') ensure(d, 'incomeByRate')[rate] = v
    else if (b === 'foreign') ensure(d, 'foreignByRate')[rate] = v
    else if (b === 'tax') d.taxWithheld = v
  } else if (a === 'int') {
    const i = ensure(f867, 'interest')
    if (b === 'income') ensure(i, 'incomeByRate')[rate] = v
    else if (b === 'foreign') ensure(i, 'foreignByRate')[rate] = v
    else if (b === 'refund') i.refundForLossOffset = v
    else if (b === 'tax') i.taxWithheld = v
  }
  return f867
}

/** Look up a catalog line descriptor by path. */
export function lineByPath(path) {
  return LINE_BY_PATH[path] ?? null
}

/**
 * Split the catalog for one `f867` into the lines to show now and the lines the picker offers.
 * A line is shown when it has a non-zero value OR the user explicitly revealed it; everything else
 * is offered in the picker (so a 0-valued field can be added on demand and filled manually).
 * @param {object} f867
 * @param {string[]} revealed paths the user opted to show
 * @returns {{ visible: object[], hidden: object[] }}
 */
export function partitionLines(f867, revealed = []) {
  const revealedSet = new Set(revealed)
  const visible = []
  const hidden = []
  for (const line of SOURCE_LINES) {
    if (getLineValue(f867, line.path) !== 0 || revealedSet.has(line.path)) visible.push(line)
    else hidden.push(line)
  }
  return { visible, hidden }
}
