import 'dart:convert';

import 'package:http/http.dart' as http;

import 'brand.dart';
import 'player.dart';

/// A verdict token from the platform: a Play Integrity token (`android`) or an App Attest
/// assertion (`ios`). Getting one needs platform code in your app.
class IntegrityVerdict {
  const IntegrityVerdict({required this.platform, required this.token, this.appId = ''});

  final String platform;
  final String token;

  /// Package name or bundle id.
  final String appId;
}

class IntegrityResult {
  const IntegrityResult({required this.verdict, this.provider, this.message});

  /// `unverified` until the server verifies verdicts; `error` when it could not be sent.
  final String verdict;
  final String? provider;
  final String? message;
}

typedef VerdictProvider = Future<IntegrityVerdict> Function();

/// Sends app integrity verdicts to `POST /v1/playback/integrity`.
///
/// The server records each one as an `app_integrity` security event. Until verification is set
/// up (your Google Cloud project for Play Integrity, your Apple team for App Attest: free
/// services, but your accounts) every verdict comes back `unverified`.
class IntegrityClient {
  IntegrityClient({this.apiUrl = defaultApiUrl, http.Client? client})
      : _client = client ?? http.Client();

  final String apiUrl;
  final http.Client _client;

  /// With a session token of your own (a future native player).
  Future<IntegrityResult> send(IntegrityVerdict verdict, {required String sessionToken}) async {
    final base = apiUrl.replaceAll(RegExp(r'/+$'), '');
    final response = await _client.post(
      Uri.parse('$base/v1/playback/integrity'),
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer $sessionToken',
      },
      body: jsonEncode({
        'platform': verdict.platform,
        'token': verdict.token,
        'appId': verdict.appId,
      }),
    );
    Object? body;
    try {
      body = jsonDecode(response.body);
    } on FormatException {
      body = null;
    }
    final map = body is Map<String, Object?> ? body : const <String, Object?>{};
    if (response.statusCode >= 400 || map['verdict'] is! String) {
      return IntegrityResult(
        verdict: 'error',
        message: map['message'] is String ? map['message'] as String : 'HTTP ${response.statusCode}',
      );
    }
    return IntegrityResult(
      verdict: map['verdict'] as String,
      provider: map['provider'] is String ? map['provider'] as String : null,
      message: map['message'] is String ? map['message'] as String : null,
    );
  }

  /// With the WebView player: the player adds its own session token, so the app never sees it.
  /// Call from `onReady`; the answer arrives in `onIntegrity`.
  static Future<void> viaPlayer(
    VaultstreamPlayerController controller,
    VerdictProvider getVerdict,
  ) async {
    final verdict = await getVerdict();
    await controller.reportIntegrity(
      platform: verdict.platform,
      token: verdict.token,
      appId: verdict.appId,
    );
  }
}
