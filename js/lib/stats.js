// Numbers for the Stats page, Home and the Log a watch sheet. Pure functions
// over title documents.

import { yearOf, parseDay } from './dates.js';

/** Every watch with its title: [{ title, watch }], newest first. */
export function allWatches(titles) {
    const out = [];
    for (const t of titles) for (const w of t.watches || []) out.push({ title: t, watch: w });
    return out.sort((a, b) => (b.watch.watchedAt || '').localeCompare(a.watch.watchedAt || ''));
}

const minutesOf = (t) => Number(t.meta?.runtime) || 0;

export function yearSummary(titles, year) {
    const watches = allWatches(titles).filter(({ watch }) => !watch.dateUnknown && yearOf(watch.watchedAt) === year);
    const films = watches.filter(({ title }) => title.mediaType === 'movie');
    const seriesKeys = new Set(watches.filter(({ title }) => title.mediaType === 'tv').map(({ title }) => title.key));
    const months = Array(12).fill(0);
    const ratings = Array(11).fill(0);
    let minutes = 0, cinema = 0, streaming = 0, rated = 0, ratingSum = 0;
    const genres = new Map();
    for (const { title, watch } of watches) {
        const d = parseDay(watch.watchedAt);
        if (title.mediaType === 'movie') {
            months[d.getMonth()]++;
            minutes += minutesOf(title);
            for (const g of title.meta?.genres || []) genres.set(g, (genres.get(g) || 0) + 1);
        }
        if (watch.where === 'cinema') cinema++;
        if (watch.where === 'streaming') streaming++;
        if (watch.rating) { ratings[watch.rating]++; rated++; ratingSum += watch.rating; }
    }
    return {
        year,
        films: films.length,
        series: seriesKeys.size,
        minutes,
        hours: Math.round(minutes / 60),
        months,
        ratings,
        rated,
        averageRating: rated ? Math.round((ratingSum / rated) * 10) / 10 : null,
        cinema,
        streaming,
        topGenres: [...genres.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
        watches,
    };
}

/** Average of your ratings for titles sharing a genre (for "higher than your average for mystery films"). */
export function genreAverage(titles, genre) {
    let sum = 0, n = 0;
    for (const t of titles) {
        if (!(t.meta?.genres || []).includes(genre)) continue;
        for (const w of t.watches || []) if (w.rating) { sum += w.rating; n++; }
    }
    return n >= 3 ? Math.round((sum / n) * 10) / 10 : null;
}

/** Which film of the year a new watch on `day` would be (1-based). */
export function filmNumberInYear(titles, day, excludeKey = null) {
    const y = yearOf(day);
    let n = 0;
    for (const t of titles) {
        if (t.mediaType !== 'movie' || t.key === excludeKey) continue;
        for (const w of t.watches || []) if (!w.dateUnknown && yearOf(w.watchedAt) === y && w.watchedAt <= day) n++;
    }
    return n + 1;
}

/** Totals for the "Watched" header: films, series, average rating. */
export function watchedTotals(titles) {
    const watched = titles.filter((t) => (t.watches || []).length || t.status === 'watched');
    const rated = watched.map((t) => t.rating).filter((r) => r);
    return {
        films: watched.filter((t) => t.mediaType === 'movie').length,
        series: watched.filter((t) => t.mediaType === 'tv').length,
        averageRating: rated.length ? Math.round((rated.reduce((a, b) => a + b, 0) / rated.length) * 10) / 10 : null,
    };
}
