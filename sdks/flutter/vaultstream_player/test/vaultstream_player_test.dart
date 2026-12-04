import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:vaultstream_player/vaultstream_player.dart';

void main() {
  const page = PlayerPageOptions(
    otp: 'otp-123',
    playbackInfo: 'info.sig',
    playerUrl: 'https://player.example.com/',
    player: '7',
    primaryColor: '#FF0000',
    autoplay: true,
    startTime: 30,
  );

  group('player page', () {
    test('uses the same iframe URL as a web embed, with the profile and theme', () {
      final src = page.src;
      expect(src.origin, 'https://player.example.com');
      expect(src.path, '/v1/');
      expect(src.queryParameters, {
        'otp': 'otp-123',
        'playbackInfo': 'info.sig',
        'player': '7',
        'primaryColor': '#FF0000',
        'autoplay': '1',
        't': '30',
      });
    });

    test('loads player.js and forwards events to the bridge channel', () {
      final html = playerHtml(page);
      expect(html, contains('src="https://player.example.com/v1/player.js"'));
      expect(html, contains('window.$bridgeChannel.postMessage'));
      expect(html, contains('"ready","play","pause","timeupdate"'));
    });

    test('escapes what goes into the page', () {
      final html = playerHtml(const PlayerPageOptions(
        otp: '"><script>alert(1)</script>',
        playbackInfo: 'x',
      ));
      expect(html, isNot(contains('<script>alert(1)</script>')));
      expect(scriptJson('</script>'), r'"</script>"');
    });
  });

  group('bridge', () {
    test('accepts only our messages and known events', () {
      final ok = jsonEncode({
        'source': 'vaultstream-sdk',
        'event': 'ready',
        'data': {'duration': 9},
      });
      expect(parseBridgeMessage(ok)?.event, 'ready');
      expect(parseBridgeMessage(ok)?.data['duration'], 9);
      expect(parseBridgeMessage('not json'), isNull);
      expect(parseBridgeMessage(jsonEncode({'source': 'other', 'event': 'ready'})), isNull);
      expect(
        parseBridgeMessage(jsonEncode({'source': 'vaultstream-sdk', 'event': 'steal'})),
        isNull,
      );
    });

    test('commands call player.js', () {
      expect(playCommand(), contains('p.play()'));
      expect(seekCommand(12.5), contains('p.seek(12.5)'));
      expect(qualityCommand(null), contains("p.setQuality('auto')"));
      expect(qualityCommand(720), contains('p.setQuality(720)'));
      final integrity = integrityCommand('android', '</script>', appId: 'com.example');
      expect(integrity, contains('p.reportIntegrity({"platform":"android"'));
      expect(integrity, isNot(contains('</script>')));
    });
  });

  group('stubs', () {
    test('offline and native APIs throw a clear NotImplementedYet', () async {
      const offline = VaultstreamOffline();
      expect(offline.available, isFalse);
      await expectLater(offline.download('otp', 'info'), throwsA(isA<NotImplementedYet>()));
      await expectLater(offline.listDownloads(), throwsA(isA<NotImplementedYet>()));
      await expectLater(offline.deleteDownload('d1'), throwsA(isA<NotImplementedYet>()));
      await expectLater(offline.rentalExpiry('d1'), throwsA(isA<NotImplementedYet>()));
      await expectLater(
        createNativePlayer(const NativePlayerOptions(otp: 'o', playbackInfo: 'p')),
        throwsA(isA<NotImplementedYet>().having(
          (e) => e.toString(),
          'message',
          contains('not available in this preview SDK'),
        )),
      );
    });
  });

  group('integrity', () {
    test('sends the verdict with the session token', () async {
      late http.Request sent;
      final client = IntegrityClient(
        apiUrl: 'https://api.example.com/',
        client: MockClient((request) async {
          sent = request;
          return http.Response(
            jsonEncode({'verdict': 'unverified', 'provider': 'play_integrity'}),
            200,
          );
        }),
      );
      final result = await client.send(
        const IntegrityVerdict(platform: 'android', token: 'verdict', appId: 'com.example'),
        sessionToken: 'tok',
      );
      expect(result.verdict, 'unverified');
      expect(result.provider, 'play_integrity');
      expect(sent.url.toString(), 'https://api.example.com/v1/playback/integrity');
      expect(sent.headers['Authorization'], 'Bearer tok');
      expect(jsonDecode(sent.body), {
        'platform': 'android',
        'token': 'verdict',
        'appId': 'com.example',
      });
    });

    test('reports a refused verdict as an error', () async {
      final client = IntegrityClient(
        client: MockClient((_) async => http.Response(
              jsonEncode({'code': 'session_invalid', 'message': 'expired'}),
              401,
            )),
      );
      final result = await client.send(
        const IntegrityVerdict(platform: 'ios', token: 't'),
        sessionToken: 'tok',
      );
      expect(result.verdict, 'error');
      expect(result.message, 'expired');
    });
  });
}
