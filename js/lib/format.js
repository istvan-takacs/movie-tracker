// Words for numbers. No abbreviations: "1 hour 58 minutes", never "1h 58m".

export function plural(n, one, many = one + 's') {
    return `${fmtNumber(n)} ${n === 1 ? one : many}`;
}

export function fmtNumber(n) {
    return n == null ? '' : Number(n).toLocaleString('en-GB');
}

/** 118 → "1 hour 58 minutes"; 45 → "45 minutes"; 120 → "2 hours". */
export function runtime(minutes) {
    const m = Math.round(Number(minutes) || 0);
    if (m <= 0) return '';
    const h = Math.floor(m / 60), r = m % 60;
    const parts = [];
    if (h) parts.push(plural(h, 'hour'));
    if (r) parts.push(plural(r, 'minute'));
    return parts.join(' ');
}

/** 1 → "1st", 22 → "22nd", 113 → "113th". */
export function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/** A rating out of 10 with one decimal, or null. */
export function score(v) {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n.toFixed(1) : null;
}

export const RATING_WORDS = ['', 'Awful', 'Very poor', 'Poor', 'Weak', 'Average', 'Decent', 'Good', 'Great', 'Excellent', 'A favourite'];

export const REGIONS = {
    GB: 'the United Kingdom', US: 'the United States', IE: 'Ireland', CA: 'Canada', AU: 'Australia', NZ: 'New Zealand',
    DE: 'Germany', FR: 'France', ES: 'Spain', IT: 'Italy', NL: 'the Netherlands', SE: 'Sweden', NO: 'Norway', DK: 'Denmark',
    FI: 'Finland', HU: 'Hungary', PL: 'Poland', AT: 'Austria', CH: 'Switzerland', BE: 'Belgium', PT: 'Portugal', IN: 'India', JP: 'Japan', BR: 'Brazil', MX: 'Mexico',
};

export function regionName(code) {
    return REGIONS[code] || code;
}

/** "the United Kingdom" → "The United Kingdom" at the start of a label. */
export function capitalise(s) {
    return s ? s[0].toUpperCase() + s.slice(1) : s;
}
