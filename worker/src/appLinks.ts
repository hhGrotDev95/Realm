export const APP_LINKS_PATH = '/.well-known/apple-app-site-association'

const APP_ID_PATTERN = /^[A-Z0-9]{10}\.app\.realm\.festival$/

export function validAppLinksAppId(value: unknown): value is string {
  return typeof value === 'string' && APP_ID_PATTERN.test(value)
}

export function appLinksResponse(appId: unknown, method: string): Response {
  const headers = new Headers({
    'Cache-Control': 'public, max-age=300, s-maxage=300',
    'Content-Type': 'application/json',
    'X-Content-Type-Options': 'nosniff',
  })

  if (!validAppLinksAppId(appId)) {
    const body = JSON.stringify({ error: 'App links are not configured' })
    headers.set('Content-Length', String(new TextEncoder().encode(body).byteLength))
    return new Response(method === 'HEAD' ? null : body, { status: 404, headers })
  }

  const body = JSON.stringify({
    applinks: {
      details: [{
        appIDs: [appId],
        components: [
          { '#': '?*', exclude: true },
          { '/': '/', '?': { f: '??*', join: '????-????' } },
        ],
      }],
    },
  })
  headers.set('Content-Length', String(new TextEncoder().encode(body).byteLength))
  return new Response(method === 'HEAD' ? null : body, { status: 200, headers })
}
