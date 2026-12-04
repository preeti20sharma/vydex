/// Brand constants. The single source is the repository-root `brand.json`; keep these in step
/// with it when the product is renamed (the web apps and the backend read the file directly).
const String brandName = 'Vaultstream';
const String playerGlobal = 'Vaultstream';
const String brandDomain = 'vaultstream.dev';

/// Production hosts. Pass `playerUrl` / `apiUrl` to use your own deployment.
const String defaultPlayerUrl = 'https://player.$brandDomain';
const String defaultApiUrl = 'https://api.$brandDomain';
