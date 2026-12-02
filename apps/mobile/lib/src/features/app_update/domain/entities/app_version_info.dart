/// Versi aplikasi yang sedang terpasang di perangkat.
class InstalledAppVersion {
  const InstalledAppVersion({
    required this.version,
    required this.buildNumber,
  });

  final String version;
  final int buildNumber;

  String get displayLabel => '$version ($buildNumber)';
}

/// Metadata pembaruan aplikasi dari server (`GET /api/app-version`).
class AppUpdateInfo {
  const AppUpdateInfo({
    required this.platform,
    required this.installedVersion,
    required this.installedBuild,
    required this.latestVersion,
    required this.latestBuild,
    required this.minSupportedBuild,
    this.downloadUrl,
    this.releaseNotes,
    this.updateAvailable = false,
    this.forceUpdate = false,
  });

  final String platform;
  final String installedVersion;
  final int installedBuild;
  final String latestVersion;
  final int latestBuild;
  final int minSupportedBuild;
  final String? downloadUrl;
  final String? releaseNotes;
  final bool updateAvailable;
  final bool forceUpdate;

  bool get hasUpdate => latestBuild > installedBuild || updateAvailable;

  bool get hasValidDownloadUrl => isValidHttpsUrl(downloadUrl);

  bool get isBelowMinimum => installedBuild < minSupportedBuild || forceUpdate;

  /// Guard anti soft-brick: pembaruan wajib hanya aktif bila tautan HTTPS valid tersedia.
  bool get isForced => isBelowMinimum && hasValidDownloadUrl;

  static bool isValidHttpsUrl(String? raw) {
    if (raw == null) return false;
    final trimmed = raw.trim();
    if (trimmed.isEmpty || trimmed != raw) return false;
    if (RegExp(r'[\s\x00-\x1f\x7f\\]').hasMatch(raw)) return false;
    final authorityMatch = RegExp(
      r'^https://([^/?#]+)',
      caseSensitive: false,
    ).firstMatch(raw);
    if (authorityMatch == null) return false;
    final authority = authorityMatch.group(1)!;
    if (authority.contains('@')) return false;
    final portMatch = RegExp(
      r'^(?:\[[^\]]+\]|[^:]+):(.*)$',
    ).firstMatch(authority);
    if (portMatch != null) {
      final portStr = portMatch.group(1)!;
      if (!RegExp(r'^[1-9]\d{0,4}$').hasMatch(portStr)) return false;
      final portNum = int.tryParse(portStr);
      if (portNum == null || portNum < 1 || portNum > 65535) return false;
    }
    final uri = Uri.tryParse(raw);
    if (uri == null || uri.scheme.toLowerCase() != 'https') return false;
    if (!uri.hasAuthority || uri.host.isEmpty || uri.userInfo.isNotEmpty) {
      return false;
    }
    if (uri.hasPort && (uri.port < 1 || uri.port > 65535)) {
      return false;
    }
    return true;
  }
}
