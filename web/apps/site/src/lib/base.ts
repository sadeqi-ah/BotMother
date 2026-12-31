/** Where the site is served from, set with SITE_BASE at build time. */
export const basename = import.meta.env.BASE_URL.replace(/\/$/, "")
