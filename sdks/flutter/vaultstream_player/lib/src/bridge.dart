import 'dart:convert';

import 'page.dart';

/// One event from the page.
class BridgeEvent {
  const BridgeEvent(this.event, this.data);

  final String event;
  final Map<String, Object?> data;

  @override
  String toString() => 'BridgeEvent($event, $data)';
}

/// A message from the page, or null for anything that isn't ours.
BridgeEvent? parseBridgeMessage(String raw) {
  if (raw.length > 64 * 1024) return null;
  Object? decoded;
  try {
    decoded = jsonDecode(raw);
  } on FormatException {
    return null;
  }
  if (decoded is! Map<String, Object?>) return null;
  final event = decoded['event'];
  if (decoded['source'] != 'vaultstream-sdk' || event is! String) return null;
  if (event != 'bridge' && !playerEvents.contains(event)) return null;
  final data = decoded['data'];
  return BridgeEvent(event, data is Map<String, Object?> ? data : const {});
}

/// JavaScript that runs one player.js call on the page's player.
String commandScript(String call) =>
    '(function(){var p=window.__vaultstream;if(p){p.$call;}})();';

String playCommand() => commandScript('play()');
String pauseCommand() => commandScript('pause()');
String seekCommand(double seconds) => commandScript('seek(${seconds.isFinite ? seconds : 0})');
String speedCommand(double rate) => commandScript('setSpeed(${rate > 0 ? rate : 1})');
String qualityCommand(int? height) =>
    commandScript(height == null ? "setQuality('auto')" : 'setQuality($height)');
String integrityCommand(String platform, String token, {String appId = ''}) => commandScript(
    'reportIntegrity(${scriptJson({'platform': platform, 'token': token, 'appId': appId})})');
