/** Native builds must never silently become the built-in demo or share a local WebView URL. */
export function nativeBuildConfig(env) {
  const origin = (key) => {
    const value = env[key]?.trim()
    let url
    try { url = new URL(value) } catch { throw new Error(`${key} must be an absolute HTTPS origin for the iPhone build`) }
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error(`${key} must be an HTTPS origin without credentials, path, query or fragment`)
    }
    return url.origin
  }
  return { apiUrl: origin('VITE_API_URL'), publicAppUrl: origin('VITE_PUBLIC_APP_URL') }
}

/** Fail the build if shared URLs and the signed/native association point to different hosts. */
export function assertNativeLinkConfig(publicAppUrl, infoPlist, entitlements) {
  const nativeOrigins = [...infoPlist.matchAll(/<key>RealmUniversalLinkOrigin<\/key>\s*<string>([^<]+)<\/string>/g)]
  const domains = [...entitlements.matchAll(/<string>applinks:([^<]+)<\/string>/g)]
  if (nativeOrigins.length !== 1 || domains.length !== 1 || nativeOrigins[0][1] !== publicAppUrl ||
      domains[0][1] !== new URL(publicAppUrl).host) {
    throw new Error('Public invitation URL, native link origin and associated domain must match')
  }
}
