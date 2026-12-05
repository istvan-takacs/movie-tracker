// TMDB JSON → the app's title metadata ("meta"). Every view reads meta, never
// raw TMDB fields, so a TMDB change is fixed here once.

const GENRES = {
    28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary', 18: 'Drama',
    10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance',
    878: 'Science fiction', 10770: 'Television film', 53: 'Thriller', 10752: 'War', 37: 'Western',
    10759: 'Action and adventure', 10762: 'Children', 10763: 'News', 10764: 'Reality', 10765: 'Science fiction and fantasy',
    10766: 'Soap', 10767: 'Talk', 10768: 'War and politics',
};
const GENRE_NAMES = { 'Science Fiction': 'Science fiction', 'TV Movie': 'Television film', 'Action & Adventure': 'Action and adventure', 'Sci-Fi & Fantasy': 'Science fiction and fantasy', 'War & Politics': 'War and politics', Kids: 'Children' };

export const keyOf = (mediaType, id) => `${mediaType === 'tv' ? 'tv' : 'movie'}_${id}`;

export function parseKey(key) {
    const m = /^(movie|tv)_(\d+)$/.exec(key || '');
    return m ? { mediaType: m[1], tmdbId: Number(m[2]) } : null;
}

const genreName = (g) => GENRE_NAMES[g] || g;
const yearOf = (d) => (d && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : null);
const nonEmpty = (s) => (typeof s === 'string' && s.trim() ? s.trim() : null);

/** A search or discover result (no credits, runtime or providers yet). */
export function fromListItem(raw, mediaType = raw?.media_type) {
    if (!raw || !raw.id) return null;
    const tv = mediaType === 'tv';
    const releaseDate = nonEmpty(tv ? raw.first_air_date : raw.release_date);
    return {
        key: keyOf(mediaType, raw.id),
        tmdbId: raw.id,
        mediaType: tv ? 'tv' : 'movie',
        title: nonEmpty(tv ? raw.name : raw.title) || nonEmpty(raw.original_title || raw.original_name) || 'Untitled',
        year: yearOf(releaseDate),
        releaseDate,
        firstAirDate: tv ? releaseDate : null,
        posterPath: raw.poster_path || null,
        backdropPath: raw.backdrop_path || null,
        overview: nonEmpty(raw.overview) || '',
        genres: (raw.genre_ids || []).map((id) => GENRES[id]).filter(Boolean),
        voteAverage: Number(raw.vote_average) || 0,
        voteCount: Number(raw.vote_count) || 0,
        popularity: Number(raw.popularity) || 0,
        originalLanguage: raw.original_language || null,
    };
}

// TMDB release types: 1 premiere, 2 limited cinema, 3 cinema, 4 digital, 5 physical, 6 television
function regionalDates(raw, region) {
    const entry = (raw.release_dates?.results || []).find((r) => r.iso_3166_1 === region);
    const list = entry?.release_dates || [];
    const day = (types) => {
        const hits = list.filter((r) => types.includes(r.type) && r.release_date).map((r) => r.release_date.slice(0, 10)).sort();
        return hits[0] || null;
    };
    const certification = list.map((r) => nonEmpty(r.certification)).find(Boolean) || null;
    return { cinemaDate: day([3, 2]), digitalDate: day([4]), certification };
}

function providers(raw, region) {
    const p = raw['watch/providers']?.results?.[region];
    if (!p) return null;
    const list = (arr) => (arr || []).map((x) => ({ id: x.provider_id, name: x.provider_name, logoPath: x.logo_path || null }));
    // "Amazon Prime Video with Ads" is the same service as "Amazon Prime Video"
    const stream = [...list(p.flatrate), ...list(p.free), ...list(p.ads)];
    const unique = stream.filter((x, i) => stream.findIndex((y) => y.id === x.id) === i && !stream.some((y) => y !== x && y.id !== x.id && x.name.startsWith(y.name + ' ')));
    return { link: p.link || null, stream: unique, rent: list(p.rent), buy: list(p.buy) };
}

function trailer(raw) {
    const vids = (raw.videos?.results || []).filter((v) => v.site === 'YouTube' && v.key);
    const pick = vids.find((v) => v.type === 'Trailer' && v.official) || vids.find((v) => v.type === 'Trailer') || vids.find((v) => v.type === 'Teaser');
    return pick ? { key: pick.key, name: pick.name || 'Trailer' } : null;
}

function episodeOf(e) {
    if (!e) return null;
    return { season: e.season_number, episode: e.episode_number, name: nonEmpty(e.name), airDate: nonEmpty(e.air_date), runtime: e.runtime || null };
}

/** Full details from /movie/{id} or /tv/{id} with appended credits, videos, providers and dates. */
export function fromDetails(raw, mediaType, region = 'GB') {
    const base = fromListItem({ ...raw, genre_ids: [] }, mediaType);
    if (!base) return null;
    const tv = base.mediaType === 'tv';
    const credits = tv ? (raw.aggregate_credits || raw.credits) : raw.credits;
    const cast = (credits?.cast || []).slice(0, 10).map((c) => ({
        id: c.id,
        name: c.name,
        character: nonEmpty(c.character) || nonEmpty(c.roles?.[0]?.character) || '',
        profilePath: c.profile_path || null,
    }));
    const meta = {
        ...base,
        genres: (raw.genres || []).map((g) => genreName(g.name)),
        cast,
        trailer: trailer(raw),
        providers: providers(raw, region),
        providersRegion: region,
        imdbId: raw.imdb_id || raw.external_ids?.imdb_id || null,
        status: raw.status || null,
    };
    if (!tv) {
        const r = regionalDates(raw, region);
        return {
            ...meta,
            runtime: raw.runtime || null,
            directors: (credits?.crew || []).filter((c) => c.job === 'Director').map((c) => c.name).slice(0, 3),
            cinemaDate: r.cinemaDate,
            digitalDate: r.digitalDate,
            // the date that matters in your country: cinema first, then digital, then the worldwide date
            releaseDate: r.cinemaDate || r.digitalDate || base.releaseDate,
            certification: r.certification,
        };
    }
    const seasons = (raw.seasons || []).filter((s) => s.season_number > 0).map((s) => ({
        season: s.season_number, episodes: s.episode_count || 0, airDate: nonEmpty(s.air_date), name: nonEmpty(s.name),
    }));
    const rating = (raw.content_ratings?.results || []).find((r) => r.iso_3166_1 === region);
    return {
        ...meta,
        creators: (raw.created_by || []).map((c) => c.name).slice(0, 3),
        runtime: raw.episode_run_time?.[0] || raw.last_episode_to_air?.runtime || null,
        seasons,
        numberOfSeasons: raw.number_of_seasons || seasons.length,
        numberOfEpisodes: raw.number_of_episodes || 0,
        nextEpisode: episodeOf(raw.next_episode_to_air),
        lastEpisode: episodeOf(raw.last_episode_to_air),
        lastAirDate: nonEmpty(raw.last_air_date),
        inProduction: !!raw.in_production,
        certification: nonEmpty(rating?.rating),
    };
}

/** One season's episodes from /tv/{id}/season/{n}. */
export function fromSeason(raw) {
    return (raw?.episodes || []).map((e) => ({
        season: e.season_number, episode: e.episode_number, name: nonEmpty(e.name) || `Episode ${e.episode_number}`,
        airDate: nonEmpty(e.air_date), runtime: e.runtime || null,
    }));
}

/** OMDb → IMDb and Rotten Tomatoes ratings. */
export function fromOmdb(raw) {
    if (!raw || raw.Response === 'False') return null;
    const num = (s) => { const n = parseFloat(String(s || '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
    const rt = (raw.Ratings || []).find((r) => r.Source === 'Rotten Tomatoes');
    return {
        imdbRating: num(raw.imdbRating),
        imdbVotes: num(raw.imdbVotes),
        rottenTomatoes: rt ? num(rt.Value) : null,
        metascore: num(raw.Metascore),
    };
}
