import type { Kind, Route, View } from '../store'

const views: View[] = ['home', 'search', 'playlists', 'albums', 'artists', 'queue', 'device', 'settings']
const kinds: Kind[] = ['playlist', 'album', 'artist']

/** A page as a URL fragment, `#/view` or `#/view/kind/id`, so a reload opens it again. */
export const hashOf = (r: Route) => `#/${r.view}${r.detail ? `/${r.detail.kind}/${r.detail.id}` : ''}`

/** The page a fragment names, or Home when it names none. IDs are digits: store IDs and persistentIDs both. */
export function routeOf(hash: string): Route {
  const [view, kind, id = ''] = hash.replace(/^#\/?/, '').split('/')
  if (!views.includes(view as View)) return { view: 'home' }
  if (kinds.includes(kind as Kind) && /^\d+$/.test(id)) return { view: view as View, detail: { kind: kind as Kind, id } }
  return { view: view as View }
}
