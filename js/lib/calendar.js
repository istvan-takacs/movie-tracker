// RFC 5545 calendar for release reminders. Used by the Worker's subscribed
// feed; pure, so it is tested in Node.

import { addDays } from './dates.js';
import { reminderText } from './reminders.js';

const compact = (day) => day.replace(/-/g, '');

function escapeText(s) {
    return String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Fold lines longer than 75 octets (RFC 5545 section 3.1). */
function fold(line) {
    const te = new TextEncoder();
    if (te.encode(line).length <= 75) return line;
    const out = [];
    let cur = '', len = 0;
    for (const ch of line) {
        const n = te.encode(ch).length;
        if (len + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; len = 0; }
        cur += ch; len += n;
    }
    out.push(cur);
    return out.join('\r\n ');
}

/** One all-day event per release from upcomingReleases(). */
export function releaseEvent(r, { appUrl = '' } = {}) {
    return {
        uid: `${r.key}-${r.kind}${r.season ? `-${r.season}` : ''}@movie-tracker`,
        date: r.date,
        title: reminderText(r),
        description: appUrl ? `${appUrl}#/title/${r.key}` : '',
    };
}

export function buildIcs(events, { name = 'Film and series releases', now = new Date() } = {}) {
    const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const lines = [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//movie-tracker//releases//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
        `X-WR-CALNAME:${escapeText(name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
    ];
    for (const e of events) {
        lines.push(
            'BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${stamp}`,
            `DTSTART;VALUE=DATE:${compact(e.date)}`, `DTEND;VALUE=DATE:${compact(addDays(e.date, 1))}`,
            `SUMMARY:${escapeText(e.title)}`,
            ...(e.description ? [`DESCRIPTION:${escapeText(e.description)}`] : []),
            'TRANSP:TRANSPARENT', 'END:VEVENT',
        );
    }
    lines.push('END:VCALENDAR');
    return lines.map(fold).join('\r\n') + '\r\n';
}
