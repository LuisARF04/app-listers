// «Siguiendo»: favoritos de cosas que aún no tienes (estrenos, resultados del buscador).
// Avisa cuando se confirma la fecha de una película y cuando sale la temporada nueva de una serie.

const today = (now) => new Date(now).toISOString().slice(0, 10);

export function followFromResult(r, now = Date.now()) {
  const kind = r.type === 'series' || r.type === 'anime' || r.kind === 'series' ? 'series' : r.type === 'game' || r.kind === 'game' ? 'game' : 'movie';
  return {
    key: r.key, kind, title: r.title, alt: r.alt ?? [], year: r.year ?? null, imdb: r.imdb ?? null, tvmaze: r.tvmaze ?? null,
    poster: r.poster ?? null, anime: r.type === 'anime' || !!r.anime, date: r.date ?? null, season: r.season ?? null, where: r.where ?? null, addedAt: now,
  };
}

export const isFollowing = (list, key) => (list ?? []).some((f) => f.key === key);

export function toggleFollow(list, r, now = Date.now()) {
  const cur = list ?? [];
  return isFollowing(cur, r.key) ? cur.filter((f) => f.key !== r.key) : [...cur, followFromResult(r, now)];
}

// Lo que la revisión en segundo plano necesita: la fecha que ya conocías de cada película
// (si aparece una distinta o una nueva, se avisa) y la última temporada ya estrenada de cada serie.
export function followStateForWorker(list, now = Date.now()) {
  const t = today(now);
  const movies = [], series = [];
  for (const f of list ?? []) {
    if (f.kind === 'movie') movies.push({ id: f.key, title: f.title, alt: f.alt ?? [], imdb: f.imdb ?? null, known: f.date ?? null });
    else if (f.kind === 'series' && f.tvmaze) {
      const known = f.knownSeason ?? (f.season ? (f.date && f.date > t ? f.season - 1 : f.season) : 0);
      series.push({ id: f.key, title: f.title, tvmaze: f.tvmaze, knownSeason: known });
    }
  }
  return { movies, series };
}

// Próximos de la lista: primero lo que tiene fecha (de hoy en adelante, por fecha), luego lo que aún no tiene.
export function upcomingFollowed(list, now = Date.now()) {
  const t = today(now);
  const dated = (list ?? []).filter((f) => f.date && f.date >= t).sort((a, b) => a.date.localeCompare(b.date));
  const undated = (list ?? []).filter((f) => !f.date);
  return [...dated, ...undated];
}
