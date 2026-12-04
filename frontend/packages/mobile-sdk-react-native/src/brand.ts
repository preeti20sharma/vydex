/** Brand constants from the repository-root `brand.json` (the single source for every surface). */
import brandJson from '../../../../brand.json';

export const BRAND_NAME: string = brandJson.name;
export const PLAYER_GLOBAL: string = brandJson.playerGlobal;
/** Production hosts; pass `playerUrl` / `apiUrl` to use your own deployment. */
export const DEFAULT_PLAYER_URL = `https://player.${brandJson.domain}`;
export const DEFAULT_API_URL = `https://api.${brandJson.domain}`;
