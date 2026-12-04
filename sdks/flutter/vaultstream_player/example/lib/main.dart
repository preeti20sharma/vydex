import 'package:flutter/material.dart';
import 'package:vaultstream_player/vaultstream_player.dart';

/// Plays one video. In a real app, fetch `otp` and `playbackInfo` from your own server, which
/// calls `POST /v1/videos/{id}/otp` with your API secret. Never ship the API secret in the app.
void main() => runApp(const ExampleApp());

class ExampleApp extends StatelessWidget {
  const ExampleApp({super.key});

  @override
  Widget build(BuildContext context) => const MaterialApp(home: LessonPage());
}

class LessonPage extends StatefulWidget {
  const LessonPage({super.key});

  @override
  State<LessonPage> createState() => _LessonPageState();
}

class _LessonPageState extends State<LessonPage> {
  final _controller = VaultstreamPlayerController();
  String _status = 'Loading…';
  String _integrity = '-';

  // Replace with values from your server.
  static const _otp = String.fromEnvironment('OTP');
  static const _playbackInfo = String.fromEnvironment('PLAYBACK_INFO');

  Future<IntegrityVerdict> _verdict() async {
    // Call Play Integrity (Android) or App Attest (iOS) from your platform code here.
    return const IntegrityVerdict(platform: 'android', token: 'demo-token', appId: 'com.example');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('$brandName player (preview)')),
      body: Column(
        children: [
          AspectRatio(
            aspectRatio: 16 / 9,
            child: VaultstreamPlayer(
              otp: _otp,
              playbackInfo: _playbackInfo,
              baseUrl: 'https://app.example.com',
              controller: _controller,
              onReady: (duration, qualities) {
                setState(() => _status = 'Ready: ${duration.toStringAsFixed(0)} s');
                IntegrityClient.viaPlayer(_controller, _verdict);
              },
              onTimeUpdate: (time, duration) =>
                  setState(() => _status = '${time.toStringAsFixed(0)} / ${duration.toStringAsFixed(0)} s'),
              onError: (code, message) => setState(() => _status = '$code: $message'),
              onIntegrity: (verdict, provider) =>
                  setState(() => _integrity = '$verdict (${provider ?? 'none'})'),
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(_status),
                Text('Integrity verdict: $_integrity'),
                const SizedBox(height: 12),
                Wrap(spacing: 8, children: [
                  FilledButton(onPressed: _controller.play, child: const Text('Play')),
                  OutlinedButton(onPressed: _controller.pause, child: const Text('Pause')),
                  OutlinedButton(
                    onPressed: () => _controller.seek(60),
                    child: const Text('Go to 1:00'),
                  ),
                ]),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
