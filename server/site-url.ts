// One public site URL for every user-facing signup/feature link.
// veddbuild.com is IONOS-locked; live site is veddbuild.xyz. When .com
// unlocks, flip PUBLIC_SITE_URL env (or this default) and redirect .xyz -> .com.
export const PUBLIC_SITE_URL = (process.env.PUBLIC_SITE_URL || 'https://veddbuild.xyz').replace(/\/$/, '');
export const PUBLIC_SITE_HOST = PUBLIC_SITE_URL.replace(/^https?:\/\//, '');
