import 'package:dolenae_mobile/src/core/result/result.dart';
import 'package:dolenae_mobile/src/features/app_update/domain/entities/app_version_info.dart';

abstract class AppUpdateRepository {
  Future<InstalledAppVersion> getInstalledVersion();

  Future<Result<AppUpdateInfo>> checkForUpdate(InstalledAppVersion installed);

  Future<int?> getDismissedBuild();

  Future<void> setDismissedBuild(int buildNumber);

  Future<Result<void>> openDownloadUrl(String url);
}
