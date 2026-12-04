/**
 * The preview player: the web player in a WebView, with the same OTP flow, player profile and
 * theme as a web embed, and the `player.js` events and commands bridged to React Native.
 */
import type { IntegrityPlatform } from '@vaultstream/player-sdk';
import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { DEFAULT_PLAYER_URL } from './brand';
import { type BridgeEvent, commandScript, type PlayerCommand, parseBridgeMessage } from './bridge';
import { type PlayerPageOptions, playerHtml } from './html';

export interface VaultstreamPlayerProps extends Omit<PlayerPageOptions, 'playerUrl' | 'events'> {
  /**
   * The site the player treats as its embedding page, e.g. https://app.example.com. It must pass
   * the OTP's and the account's domain whitelist.
   */
  baseUrl: string;
  /** Your player host; defaults to the brand's production player. */
  playerUrl?: string;
  style?: StyleProp<ViewStyle>;
  onReady?(data: { duration: number; qualities: number[] }): void;
  onPlay?(): void;
  onPause?(): void;
  onTimeUpdate?(data: { currentTime: number; duration: number }): void;
  onEnded?(): void;
  onError?(data: { code: string; message: string }): void;
  onQualityChange?(data: { height: number }): void;
  onIntegrity?(data: { verdict: string; provider: string | null }): void;
  /** Every bridged event, including the ones above. */
  onEvent?(event: BridgeEvent): void;
}

export interface VaultstreamPlayerHandle {
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  setSpeed(rate: number): void;
  setQuality(height: number | 'auto'): void;
  reportIntegrity(verdict: { platform: IntegrityPlatform; token: string; appId?: string }): void;
}

function origin(url: string): string | null {
  const match = /^(https?:\/\/[^/?#]+)/i.exec(url);
  return match ? match[1]!.toLowerCase() : null;
}

export const VaultstreamPlayer = forwardRef<VaultstreamPlayerHandle, VaultstreamPlayerProps>(
  function VaultstreamPlayer(props, ref) {
    const { baseUrl, style, playerUrl = DEFAULT_PLAYER_URL } = props;
    // react-native-webview's class defaults its extra-props parameter to `undefined`, which
    // intersects every prop to `never`; `object` adds nothing.
    const webview = useRef<WebView<object>>(null);
    const html = useMemo(
      () =>
        playerHtml({
          otp: props.otp,
          playbackInfo: props.playbackInfo,
          playerUrl,
          player: props.player,
          primaryColor: props.primaryColor,
          autoplay: props.autoplay,
          controls: props.controls,
          startTime: props.startTime,
          speed: props.speed,
          ccLanguage: props.ccLanguage,
        }),
      [
        props.otp,
        props.playbackInfo,
        playerUrl,
        props.player,
        props.primaryColor,
        props.autoplay,
        props.controls,
        props.startTime,
        props.speed,
        props.ccLanguage,
      ],
    );

    const run = useCallback((command: PlayerCommand) => {
      webview.current?.injectJavaScript(commandScript(command));
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        play: () => run({ type: 'play' }),
        pause: () => run({ type: 'pause' }),
        seek: (time) => run({ type: 'seek', time }),
        setSpeed: (rate) => run({ type: 'setSpeed', rate }),
        setQuality: (height) => run({ type: 'setQuality', height }),
        reportIntegrity: (verdict) => run({ type: 'integrity', ...verdict }),
      }),
      [run],
    );

    // Keep the latest callbacks without rebuilding the message handler.
    const handlers = useRef(props);
    handlers.current = props;

    const onMessage = useCallback((event: WebViewMessageEvent) => {
      const message = parseBridgeMessage(event.nativeEvent.data);
      if (!message) return;
      const h = handlers.current;
      const data = message.data;
      h.onEvent?.(message);
      switch (message.event) {
        case 'ready':
          h.onReady?.({
            duration: Number(data.duration) || 0,
            qualities: Array.isArray(data.qualities) ? data.qualities.map(Number) : [],
          });
          return;
        case 'play':
          h.onPlay?.();
          return;
        case 'pause':
          h.onPause?.();
          return;
        case 'timeupdate':
          h.onTimeUpdate?.({
            currentTime: Number(data.currentTime) || 0,
            duration: Number(data.duration) || 0,
          });
          return;
        case 'ended':
          h.onEnded?.();
          return;
        case 'error':
          h.onError?.({ code: String(data.code ?? 'error'), message: String(data.message ?? '') });
          return;
        case 'qualitychange':
          h.onQualityChange?.({ height: Number(data.height) || 0 });
          return;
        case 'integrity':
          h.onIntegrity?.({
            verdict: String(data.verdict ?? 'error'),
            provider: typeof data.provider === 'string' ? data.provider : null,
          });
          return;
      }
    }, []);

    // Only the wrapper page, the player and its player.js may load in the WebView.
    const allowed = useMemo(
      () => new Set([origin(baseUrl), origin(playerUrl)].filter(Boolean) as string[]),
      [baseUrl, playerUrl],
    );
    const onShouldStartLoadWithRequest = useCallback(
      (request: { url: string }) =>
        request.url.startsWith('about:') ||
        request.url.startsWith('data:') ||
        allowed.has(origin(request.url) ?? ''),
      [allowed],
    );

    return (
      <WebView<object>
        ref={webview}
        style={style}
        source={{ html, baseUrl }}
        originWhitelist={['https://*', 'http://*', 'about:*']}
        onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
        onMessage={onMessage}
        javaScriptEnabled
        allowsInlineMediaPlayback
        allowsFullscreenVideo
        allowsAirPlayForMediaPlayback
        allowsPictureInPictureMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        setSupportMultipleWindows={false}
      />
    );
  },
);
