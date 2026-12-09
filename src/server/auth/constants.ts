export const ADMIN_COOKIE = "folio_admin";
export const ADMIN_JWT_ISSUER = "folio";
export const ADMIN_JWT_AUDIENCE = "folio:admin";
export const ADMIN_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export const GITHUB_COOKIE = "folio_github";
export const GITHUB_STATE_COOKIE = "folio_github_state";
export const GITHUB_JWT_AUDIENCE = "folio:github";
export const GITHUB_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const GITHUB_STATE_TTL_SECONDS = 10 * 60; // 10 minutes

export const OAUTH_COOKIE = "folio_oauth";
export const OAUTH_STATE_COOKIE = "folio_oauth_state";
export const OAUTH_JWT_AUDIENCE = "folio:oauth";
export const OAUTH_STATE_JWT_AUDIENCE = "folio:oauth:state";
export const OAUTH_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const OAUTH_STATE_TTL_SECONDS = 10 * 60; // 10 minutes
