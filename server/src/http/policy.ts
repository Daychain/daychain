// What a page of the app may do. The development server of app/ sends the same, so that a page that breaks it is seen there too.
// A picture or a film of the proof is fetched with the sign-in of its reader and shown from memory: that is what blob: is for.

export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
