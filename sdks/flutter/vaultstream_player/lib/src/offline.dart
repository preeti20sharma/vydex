import 'errors.dart';

/// Where a download is.
enum DownloadStatus { queued, downloading, completed, failed, expired }

class OfflineDownload {
  const OfflineDownload({
    required this.id,
    required this.videoId,
    required this.title,
    required this.status,
    required this.progress,
    required this.bytes,
    this.rentalExpiresAt,
  });

  final String id;
  final String videoId;
  final String title;
  final DownloadStatus status;

  /// 0 to 1.
  final double progress;
  final int bytes;

  /// When the rental ends; null until the persistent license is issued.
  final DateTime? rentalExpiresAt;
}

const String offlineUnavailable =
    'Offline downloads need the native player (DRM persistent licenses), which is on the '
    'roadmap. The OTP and license APIs already support it.';

/// Offline downloads: the API a native release will implement. Every call throws
/// [NotImplementedYet] in this preview.
///
/// Your server mints the OTP with `offline: {allowed: true, rentalSeconds}` (the deployment
/// needs a DRM provider with persistent licenses, and the plan offline downloads). The rental
/// clock starts at the first persistent license.
class VaultstreamOffline {
  const VaultstreamOffline();

  bool get available => false;

  Future<OfflineDownload> download(
    String otp,
    String playbackInfo, {
    int? quality,
    String? title,
  }) async =>
      throw NotImplementedYet('download()', offlineUnavailable);

  Future<List<OfflineDownload>> listDownloads() async =>
      throw NotImplementedYet('listDownloads()', offlineUnavailable);

  Future<void> deleteDownload(String id) async =>
      throw NotImplementedYet('deleteDownload()', offlineUnavailable);

  Future<DateTime?> rentalExpiry(String id) async =>
      throw NotImplementedYet('rentalExpiry()', offlineUnavailable);
}
