import 'dart:convert';

import 'brand.dart';

/// The events the page forwards from player.js to Dart.
const List<String> playerEvents = [
  'ready',
  'play',
  'pause',
  'timeupdate',
  'ended',
  'error',
  'qualitychange',
  'integrity',
];

/// The JavaScript channel the page posts to.
const String bridgeChannel = 'VaultstreamBridge';

/// What the WebView page needs: the same parameters a web embed's iframe URL takes.
class PlayerPageOptions {
  const PlayerPageOptions({
    required this.otp,
    required this.playbackInfo,
    this.playerUrl = defaultPlayerUrl,
    this.player,
    this.primaryColor,
    this.autoplay = false,
    this.controls,
    this.startTime,
    this.speed,
    this.ccLanguage,
  });

  final String otp;
  final String playbackInfo;
  final String playerUrl;

  /// Player profile id (Player studio): the same profile drives the web player and the SDKs.
  final String? player;
  final String? primaryColor;
  final bool autoplay;

  /// `on`, `off` or `native`.
  final String? controls;
  final double? startTime;
  final double? speed;
  final String? ccLanguage;

  String get _host => playerUrl.replaceAll(RegExp(r'/+$'), '');

  /// The iframe URL.
  Uri get src {
    final query = <String, String>{'otp': otp, 'playbackInfo': playbackInfo};
    if (player != null && player!.isNotEmpty) query['player'] = player!;
    if (primaryColor != null) query['primaryColor'] = primaryColor!;
    if (autoplay) query['autoplay'] = '1';
    if (controls != null) query['controls'] = controls!;
    if (startTime != null && startTime! > 0) query['t'] = _number(startTime!);
    if (speed != null && speed! > 0) query['speed'] = _number(speed!);
    if (ccLanguage != null) query['ccLanguage'] = ccLanguage!;
    return Uri.parse('$_host/v1/').replace(queryParameters: query);
  }

  Uri get sdkUrl => Uri.parse('$_host/v1/player.js');
}

String _number(double value) =>
    value == value.roundToDouble() ? value.toInt().toString() : value.toString();

const _htmlEscapes = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};

String escapeHtml(String value) =>
    value.replaceAllMapped(RegExp('[&<>"\']'), (m) => _htmlEscapes[m[0]]!);

/// JSON safe inside a <script> element.
String scriptJson(Object? value) => jsonEncode(value)
    .replaceAll('<', r'\u003c')
    .replaceAll('>', r'\u003e')
    .replaceAll('\u2028', r'\u2028')
    .replaceAll('\u2029', r'\u2029');

/// The page the WebView loads with `loadHtmlString(html, baseUrl: ...)`: the player iframe,
/// player.js, and a script forwarding every player event to [bridgeChannel].
String playerHtml(PlayerPageOptions options) {
  final src = escapeHtml(options.src.toString());
  final sdk = escapeHtml(options.sdkUrl.toString());
  return '''<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{border:0;width:100%;height:100%}</style>
</head>
<body>
<iframe id="player" src="$src" allow="encrypted-media; autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>
<script src="$sdk"></script>
<script>
(function () {
  function post(event, data) {
    if (window.$bridgeChannel) window.$bridgeChannel.postMessage(JSON.stringify({ source: 'vaultstream-sdk', event: event, data: data || {} }));
  }
  var global = window[${scriptJson(playerGlobal)}];
  if (!global) { post('error', { code: 'sdk_unavailable', message: 'player.js did not load.' }); return; }
  var player = global.getInstance(document.getElementById('player'));
  ${scriptJson(playerEvents)}.forEach(function (name) {
    player.on(name, function (data) { post(name, data); });
  });
  window.__vaultstream = player;
  post('bridge', {});
})();
</script>
</body>
</html>''';
}
