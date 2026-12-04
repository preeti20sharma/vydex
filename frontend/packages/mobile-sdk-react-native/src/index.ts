/**
 * React Native SDK (preview).
 *
 * - `VaultstreamPlayer`: the web player in a WebView, with the `player.js` events and commands.
 * - `createNativePlayer`: the typed surface of the future native player (not implemented yet).
 * - `download`, `listDownloads`, `deleteDownload`, `rentalExpiry`: offline downloads (not
 *   implemented yet; they reject with `NotImplementedError`).
 * - `useAppIntegrity`, `sendIntegrityVerdict`: app integrity verdicts to the backend.
 */
export { BRAND_NAME, DEFAULT_API_URL, DEFAULT_PLAYER_URL } from './brand';
export { type BridgeEvent, commandScript, parseBridgeMessage, type PlayerCommand } from './bridge';
export { NotImplementedError } from './errors';
export { PLAYER_EVENTS, playerHtml, type PlayerPageOptions, playerSrc } from './html';
export {
  type IntegrityResult,
  type IntegrityState,
  type IntegrityVerdict,
  requestVerdict,
  sendIntegrityVerdict,
  type VerdictProvider,
} from './integrity';
export {
  createNativePlayer,
  type NativePlayer,
  type NativePlayerEvents,
  type NativePlayerOptions,
  nativePlayerSupport,
} from './native';
export {
  deleteDownload,
  download,
  type DownloadOptions,
  type DownloadStatus,
  listDownloads,
  type OfflineDownload,
  offlineSupport,
  rentalExpiry,
} from './offline';
export { useAppIntegrity } from './useAppIntegrity';
export {
  VaultstreamPlayer,
  type VaultstreamPlayerHandle,
  type VaultstreamPlayerProps,
} from './VaultstreamPlayer';
