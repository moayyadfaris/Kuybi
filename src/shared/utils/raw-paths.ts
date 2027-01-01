import { pathOf } from './redact.util'

/**
 * Endpoints whose path and body other software defines: Prometheus metrics, the public
 * keys of shared sign-in (RFC 7517), and tokens for services (RFC 6749). Served without the /api prefix, and the body as it is:
 * no `{ success, data }` envelope and no request id.
 */
export const JWKS_PATH = '/.well-known/jwks.json'
export const SERVICE_TOKEN_PATH = '/oauth/token'
export const RAW_PATHS = ['/metrics', JWKS_PATH, SERVICE_TOKEN_PATH]

/** Exactly these: a route merely containing "/metrics", or a query naming it, is not raw */
export const isRawPath = (url?: string): boolean => !!url && RAW_PATHS.includes(pathOf(url))
