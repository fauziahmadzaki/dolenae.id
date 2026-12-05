import 'package:shared_preferences/shared_preferences.dart';

import 'package:dolenae_mobile/src/core/error/app_failure.dart';
import 'package:dolenae_mobile/src/core/network/api_client.dart';
import 'package:dolenae_mobile/src/core/result/result.dart';
import 'package:dolenae_mobile/src/features/app_update/data/data_sources/app_package_info_source.dart';
import 'package:dolenae_mobile/src/features/app_update/data/data_sources/external_url_launcher.dart';
import 'package:dolenae_mobile/src/features/app_update/domain/entities/app_version_info.dart';
import 'package:dolenae_mobile/src/features/app_update/domain/repositories/app_update_repository.dart';

class AppUpdateRepositoryImpl implements AppUpdateRepository {
  AppUpdateRepositoryImpl({
    required ApiClient apiClient,
    required SharedPreferences preferences,
    AppPackageInfoSource? packageInfoSource,
    ExternalUrlLauncher? urlLauncher,
  }) : this._(
         apiClient,
         preferences,
         packageInfoSource ?? const PackageInfoPlusSource(),
         urlLauncher ?? const UrlLauncherExternalSource(),
       );

  AppUpdateRepositoryImpl._(
    this._apiClient,
    this._preferences,
    this._packageInfoSource,
    this._urlLauncher,
  );

  static const dismissedBuildKey = 'dolenae_dismissed_update_build';

  final ApiClient _apiClient;
  final SharedPreferences _preferences;
  final AppPackageInfoSource _packageInfoSource;
  final ExternalUrlLauncher _urlLauncher;

  @override
  Future<InstalledAppVersion> getInstalledVersion() {
    return _packageInfoSource.getInstalledVersion();
  }

  @override
  Future<Result<AppUpdateInfo>> checkForUpdate(
    InstalledAppVersion installed,
  ) async {
    try {
      final body = await _apiClient.get(
        '/app-version',
        query: {
          'platform': 'android',
          'currentBuild': installed.buildNumber.toString(),
          'currentVersion': installed.version,
        },
        timeout: const Duration(seconds: 8),
        retryOnTransientFailure: false,
      );
      final data = body['data'];
      if (data is! Map<String, dynamic>) {
        return const Failure(
          NetworkFailure('Format respons pembaruan tidak valid.'),
        );
      }

      final latestBuild = _parsePositiveInt(data['latestBuild']);
      if (latestBuild == null) {
        return const Failure(
          NetworkFailure('Nomor build terbaru tidak valid.'),
        );
      }

      final latestVersionRaw = data['latestVersion'];
      final latestVersion =
          latestVersionRaw is String && latestVersionRaw.trim().isNotEmpty
          ? latestVersionRaw.trim()
          : installed.version;

      final minSupportedBuild =
          _parsePositiveInt(data['minSupportedBuild']) ?? 1;

      final rawDownloadUrl = data['downloadUrl'];
      final downloadUrl =
          rawDownloadUrl is String &&
              AppUpdateInfo.isValidHttpsUrl(rawDownloadUrl)
          ? rawDownloadUrl
          : null;

      final rawNotes = data['releaseNotes'];
      String? releaseNotes;
      if (rawNotes is String) {
        final trimmed = rawNotes.trim();
        if (trimmed.isNotEmpty) {
          releaseNotes = trimmed.length > 500
              ? trimmed.substring(0, 500)
              : trimmed;
        }
      }

      final platformRaw = data['platform'];
      final platform = platformRaw is String && platformRaw.trim().isNotEmpty
          ? platformRaw.trim()
          : 'android';

      final updateAvailable = data['updateAvailable'] == true;
      final forceUpdate = data['forceUpdate'] == true;

      return Success(
        AppUpdateInfo(
          platform: platform,
          installedVersion: installed.version,
          installedBuild: installed.buildNumber,
          latestVersion: latestVersion,
          latestBuild: latestBuild,
          minSupportedBuild: minSupportedBuild,
          downloadUrl: downloadUrl,
          releaseNotes: releaseNotes,
          updateAvailable: updateAvailable,
          forceUpdate: forceUpdate,
        ),
      );
    } on ApiException catch (error) {
      return Failure(error.toFailure());
    } on Object {
      return const Failure(
        NetworkFailure('Gagal memeriksa pembaruan aplikasi.'),
      );
    }
  }

  @override
  Future<int?> getDismissedBuild() async {
    return _preferences.getInt(dismissedBuildKey);
  }

  @override
  Future<void> setDismissedBuild(int buildNumber) async {
    await _preferences.setInt(dismissedBuildKey, buildNumber);
  }

  @override
  Future<Result<void>> openDownloadUrl(String url) async {
    if (!AppUpdateInfo.isValidHttpsUrl(url)) {
      return const Failure(
        ValidationFailure('Tautan unduhan pembaruan tidak valid.'),
      );
    }
    try {
      final launched = await _urlLauncher.launchHttpsUrl(url);
      if (!launched) {
        return const Failure(
          NetworkFailure('Tidak dapat membuka tautan unduhan di browser.'),
        );
      }
      return const Success(null);
    } on Object {
      return const Failure(
        NetworkFailure('Tidak dapat membuka tautan unduhan di browser.'),
      );
    }
  }

  int? _parsePositiveInt(Object? raw) {
    if (raw is int && raw > 0) return raw;
    if (raw is num && raw > 0 && raw == raw.toInt()) return raw.toInt();
    return null;
  }
}
