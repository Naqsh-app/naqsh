// Downloads go through a door of their own that lets only allowed addresses pass, also when a site sends us on to another one.
import { session } from 'electron'
import { localHost } from './hosts'

/** outside: also look up where the name leads. A name out on the internet can point to this computer or to the network around it. */
export function door(name: string, allowed: (url: URL) => boolean, outside = false): typeof fetch {
  let own: Electron.Session | null = null
  return ((url: string, init?: RequestInit) => {
    if (!own) {
      own = session.fromPartition(name) // nothing of it is kept when the app closes
      const here = own
      own.webRequest.onBeforeRequest(({ url }, done) => {
        const to = new URL(url)
        if (!allowed(to) || !outside) { done({ cancel: !allowed(to) }); return }
        // When the name is not found, the request fails by itself and says so.
        here.resolveHost(to.hostname).then(({ endpoints }) => done({ cancel: endpoints.some((e) => localHost(e.address)) }), () => done({ cancel: false }))
      })
    }
    return own.fetch(url, init)
  }) as typeof fetch
}
