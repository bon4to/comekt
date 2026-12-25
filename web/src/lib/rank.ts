// Ranks catalog search results: iTunes returns loose matches ("bohe" brings Billie Jean), so each name is scored
// against the query, weak matches are hidden, and the section with the best match comes first.
// shortcut: no typo tolerance and no popularity, only how a name matches the query; a better one is #27.

// letters that Unicode doesn't split into a base letter and a mark, as people type them without the accent
const plain: Record<string, string> = { ł: 'l', ø: 'o', đ: 'd', ı: 'i', ß: 'ss', æ: 'ae', œ: 'oe' }

/** Lowercase, without diacritics, apostrophes or other punctuation: "Beyoncé's Hits!" is "beyonces hits", "Biały" "bialy". */
export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[łøđıßæœ]/g, (c) => plain[c])
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

function score(name: string, q: string) {
  if (!name) return 0
  if (name === q) return 100
  // a prefix that covers more of the name ranks higher: "abbey ro" is closer to "abbey road" than to "abbey road ensemble"
  if (name.startsWith(q)) return 90 + (9 * q.length) / name.length
  const words = name.split(' ')
  if (q.split(' ').every((w) => words.some((x) => x.startsWith(w)))) return 75
  if (name.includes(q)) return 50
  return 0
}

/** How well a name matches the query, 0 to 100. A version in brackets, "(2019 Mix)", may be left out. */
export function match(name: string, query: string) {
  const q = normalize(query)
  if (!q) return 0
  return Math.max(score(normalize(name), q), score(normalize(name.replace(/[([][^)\]]*[)\]]/g, ' ')), q))
}

/** What a result needs to show: a word that starts with what was typed, or the artist's name starting with it. */
export const shown = 60

export type Kind = 'artists' | 'songs' | 'albums'
type Named = { name: string }
type Titled = { title: string; artist: string }

/**
 * Keeps the results that match the query well enough, best first (iTunes' order among equals), and orders the
 * sections by their best match: Artists, then Songs, then Albums when they tie. An empty section is left out.
 */
export function rank<A extends Named, S extends Titled, L extends Titled>(query: string, found: { artists: A[]; songs: S[]; albums: L[] }) {
  const keep = <T>(items: T[], of: (x: T) => number) =>
    items
      .map((x) => ({ x, s: of(x) }))
      .filter((r) => r.s >= shown)
      .sort((a, b) => b.s - a.s) // stable: equals keep iTunes' order
  // a song or album by the artist searched for shows too, a little below one named like the query; so does one whose
  // title and artist hold the query's words between them ("cypis wegorz")
  const titled = (x: Titled) => Math.max(match(x.title, query), 0.8 * match(x.artist, query), match(`${x.title} ${x.artist}`, query))
  const artists = keep(found.artists, (a) => match(a.name, query))
  const songs = keep(found.songs, titled)
  const albums = keep(found.albums, titled)
  const best = { artists: artists[0]?.s ?? 0, songs: songs[0]?.s ?? 0, albums: albums[0]?.s ?? 0 }
  const order = (['artists', 'songs', 'albums'] as const).filter((k) => best[k] > 0).sort((a, b) => best[b] - best[a])
  return { order: order as Kind[], artists: artists.map((r) => r.x), songs: songs.map((r) => r.x), albums: albums.map((r) => r.x) }
}
