import 'errors.dart';

/// Options for the future native player (ExoPlayer/Media3 on Android, AVPlayer on iOS).
class NativePlayerOptions {
  const NativePlayerOptions({
    required this.otp,
    required this.playbackInfo,
    this.player,
    this.apiUrl,
    this.startTime,
    this.autoplay = false,
    this.offlineId,
  });

  final String otp;
  final String playbackInfo;

  /// Player profile id: the same profile as the web player.
  final String? player;
  final String? apiUrl;
  final double? startTime;
  final bool autoplay;

  /// Prefer a downloaded copy when one exists.
  final String? offlineId;
}

/// The player's state, as player.js reports it.
class PlayerState {
  const PlayerState({
    required this.currentTime,
    required this.duration,
    required this.paused,
    required this.ended,
    required this.playbackRate,
    required this.quality,
    required this.qualities,
    required this.ready,
  });

  final double currentTime;
  final double duration;
  final bool paused;
  final bool ended;
  final double playbackRate;
  final int quality;
  final List<int> qualities;
  final bool ready;
}

/// The typed surface of the future native player, mirroring [VaultstreamPlayerController].
abstract interface class NativePlayer {
  Future<void> play();
  Future<void> pause();
  Future<void> seek(double seconds);
  Future<void> setSpeed(double rate);
  Future<void> setQuality(int? height);
  Future<void> reportIntegrity({required String platform, required String token, String appId});
  Future<PlayerState> getState();
  Stream<Map<String, Object?>> events(String name);
  Future<void> release();
}

const String nativePlayerUnavailable =
    'The native player is on the roadmap. Use VaultstreamPlayer, which plays the web player in a '
    'WebView with the same profile and events.';

/// Always throws [NotImplementedYet] in this preview.
Future<NativePlayer> createNativePlayer(NativePlayerOptions options) async {
  throw NotImplementedYet('createNativePlayer()', nativePlayerUnavailable);
}
