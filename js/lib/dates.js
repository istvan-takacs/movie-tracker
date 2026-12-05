// Dates are calendar days in the reader's own time zone, written YYYY-MM-DD.
// Never compare them as UTC timestamps: "today" in London at 00:30 is not
// "today" in UTC.

const DAY = 86400000;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const pad = (n) => String(n).padStart(2, '0');

/** A Date as a local calendar day, "2026-12-05". */
export function isoDay(d = new Date()) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "2026-12-05" (or a full ISO timestamp) → a local Date at noon, or null. */
export function parseDay(s) {
    if (!s || typeof s !== 'string') return null;
    if (s.length > 10) {
        const d = new Date(s);
        return Number.isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
    }
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
}

export function addDays(day, n) {
    const d = parseDay(day);
    if (!d) return null;
    d.setDate(d.getDate() + n);
    return isoDay(d);
}

/** Whole days from `from` to `to` (both calendar days). */
export function daysBetween(from, to) {
    const a = parseDay(from), b = parseDay(to);
    if (!a || !b) return null;
    return Math.round((b - a) / DAY);
}

export function daysUntil(day, now = new Date()) {
    return daysBetween(isoDay(now), day);
}

/** "Friday 11 December", with the year when it is not this year. */
export function fullDate(day, now = new Date()) {
    const d = parseDay(day);
    if (!d) return '';
    const base = `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
    return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** "11 December", with the year when it is not this year. */
export function shortDate(day, now = new Date()) {
    const d = parseDay(day);
    if (!d) return '';
    const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
    return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export function monthYear(day) {
    const d = parseDay(day);
    return d ? `${MONTHS[d.getMonth()]} ${d.getFullYear()}` : '';
}

export function yearOf(day) {
    const d = parseDay(day);
    return d ? d.getFullYear() : null;
}

/** 3 → "3 days", 14 → "2 weeks", 60 → "2 months". */
export function duration(days) {
    const n = Math.abs(days);
    if (n < 14) return `${n} ${n === 1 ? 'day' : 'days'}`;
    if (n < 60) { const w = Math.round(n / 7); return `${w} weeks`; }
    if (n < 730) { const m = Math.round(n / 30.4); return `${m} months`; }
    const y = Math.round(n / 365); return `${y} years`;
}
