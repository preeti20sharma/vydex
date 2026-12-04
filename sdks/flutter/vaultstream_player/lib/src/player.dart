import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';
import 'package:webview_flutter_wkwebview/webview_flutter_wkwebview.dart';

import 'brand.dart';
import 'bridge.dart';
import 'page.dart';

/// Commands for a [VaultstreamPlayer], mirroring player.js.
class VaultstreamPlayerController {
  WebViewController? _webView;

  bool get attached => _webView != null;

  Future<void> _run(String script) async {
    await _webView?.runJavaScript(script);
  }

  Future<void> play() => _run(playCommand());
  Future<void> pause() => _run(pauseCommand());
  Future<void> seek(double seconds) => _run(seekCommand(seconds));
  Future<void> setSpeed(double rate) => _run(speedCommand(rate));

  /// A height such as 720, or null for adaptive quality.
  Future<void> setQuality(int? height) => _run(qualityCommand(height));

  /// Send an app integrity verdict token with the player's session (see [IntegrityClient]).
  Future<void> reportIntegrity({
    required String platform,
    required String token,
    String appId = '',
  }) =>
      _run(integrityCommand(platform, token, appId: appId));
}

/// The preview player: the web player in a WebView, with the same OTP flow, player profile and
/// theme as a web embed, and the player.js events bridged to Dart.
class VaultstreamPlayer extends StatefulWidget {
  const VaultstreamPlayer({
    super.key,
    required this.otp,
    required this.playbackInfo,
    required this.baseUrl,
    this.playerUrl = defaultPlayerUrl,
    this.player,
    this.primaryColor,
    this.autoplay = false,
    this.controls,
    this.startTime,
    this.speed,
    this.ccLanguage,
    this.controller,
    this.onReady,
    this.onPlay,
    this.onPause,
    this.onTimeUpdate,
    this.onEnded,
    this.onError,
    this.onQualityChange,
    this.onIntegrity,
    this.onEvent,
  });

  final String otp;
  final String playbackInfo;

  /// The site the player treats as its embedding page, e.g. https://app.example.com. It must
  /// pass the OTP's and the account's domain whitelist.
  final String baseUrl;
  final String playerUrl;

  /// Player profile id from Player studio (the same profile as the web player).
  final String? player;
  final String? primaryColor;
  final bool autoplay;
  final String? controls;
  final double? startTime;
  final double? speed;
  final String? ccLanguage;
  final VaultstreamPlayerController? controller;

  final void Function(double duration, List<int> qualities)? onReady;
  final VoidCallback? onPlay;
  final VoidCallback? onPause;
  final void Function(double currentTime, double duration)? onTimeUpdate;
  final VoidCallback? onEnded;
  final void Function(String code, String message)? onError;
  final void Function(int height)? onQualityChange;
  final void Function(String verdict, String? provider)? onIntegrity;
  final void Function(BridgeEvent event)? onEvent;

  @override
  State<VaultstreamPlayer> createState() => _VaultstreamPlayerState();
}

class _VaultstreamPlayerState extends State<VaultstreamPlayer> {
  late final WebViewController _webView;

  PlayerPageOptions get _page => PlayerPageOptions(
        otp: widget.otp,
        playbackInfo: widget.playbackInfo,
        playerUrl: widget.playerUrl,
        player: widget.player,
        primaryColor: widget.primaryColor,
        autoplay: widget.autoplay,
        controls: widget.controls,
        startTime: widget.startTime,
        speed: widget.speed,
        ccLanguage: widget.ccLanguage,
      );

  @override
  void initState() {
    super.initState();
    _webView = WebViewController.fromPlatformCreationParams(_creationParams())
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..addJavaScriptChannel(bridgeChannel, onMessageReceived: _onMessage)
      ..setNavigationDelegate(NavigationDelegate(onNavigationRequest: _onNavigation));
    final platform = _webView.platform;
    if (platform is AndroidWebViewController) {
      platform.setMediaPlaybackRequiresUserGesture(false);
    }
    widget.controller?._webView = _webView;
    _load();
  }

  PlatformWebViewControllerCreationParams _creationParams() {
    if (WebViewPlatform.instance is WebKitWebViewPlatform) {
      return WebKitWebViewControllerCreationParams(
        allowsInlineMediaPlayback: true,
        mediaTypesRequiringUserAction: const <PlaybackMediaTypes>{},
      );
    }
    return const PlatformWebViewControllerCreationParams();
  }

  void _load() {
    _webView.loadHtmlString(playerHtml(_page), baseUrl: widget.baseUrl);
  }

  @override
  void didUpdateWidget(VaultstreamPlayer old) {
    super.didUpdateWidget(old);
    widget.controller?._webView = _webView;
    if (old.otp != widget.otp ||
        old.playbackInfo != widget.playbackInfo ||
        old.player != widget.player ||
        old.playerUrl != widget.playerUrl) {
      _load();
    }
  }

  @override
  void dispose() {
    if (widget.controller?._webView == _webView) widget.controller?._webView = null;
    super.dispose();
  }

  String? _origin(String url) {
    final uri = Uri.tryParse(url);
    if (uri == null || !uri.hasScheme || uri.host.isEmpty) return null;
    return uri.origin.toLowerCase();
  }

  /// Only the wrapper page, the player host and the base URL may load.
  NavigationDecision _onNavigation(NavigationRequest request) {
    final url = request.url;
    if (url.startsWith('about:') || url.startsWith('data:')) return NavigationDecision.navigate;
    final allowed = {_origin(widget.baseUrl), _origin(widget.playerUrl)};
    return allowed.contains(_origin(url))
        ? NavigationDecision.navigate
        : NavigationDecision.prevent;
  }

  double _num(Object? value) => value is num ? value.toDouble() : 0;

  void _onMessage(JavaScriptMessage message) {
    final event = parseBridgeMessage(message.message);
    if (event == null) return;
    final d = event.data;
    widget.onEvent?.call(event);
    switch (event.event) {
      case 'ready':
        final qualities = d['qualities'];
        widget.onReady?.call(
          _num(d['duration']),
          qualities is List ? qualities.whereType<num>().map((q) => q.toInt()).toList() : const [],
        );
      case 'play':
        widget.onPlay?.call();
      case 'pause':
        widget.onPause?.call();
      case 'timeupdate':
        widget.onTimeUpdate?.call(_num(d['currentTime']), _num(d['duration']));
      case 'ended':
        widget.onEnded?.call();
      case 'error':
        widget.onError?.call('${d['code'] ?? 'error'}', '${d['message'] ?? ''}');
      case 'qualitychange':
        widget.onQualityChange?.call(_num(d['height']).toInt());
      case 'integrity':
        final provider = d['provider'];
        widget.onIntegrity?.call('${d['verdict'] ?? 'error'}', provider is String ? provider : null);
    }
  }

  @override
  Widget build(BuildContext context) => WebViewWidget(controller: _webView);
}
