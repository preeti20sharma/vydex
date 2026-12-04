/// Thrown by every API reserved for a future native release.
class NotImplementedYet implements Exception {
  NotImplementedYet(this.feature, this.detail);

  final String feature;
  final String detail;

  String get code => 'not_implemented';

  @override
  String toString() => '$feature is not available in this preview SDK. $detail';
}
