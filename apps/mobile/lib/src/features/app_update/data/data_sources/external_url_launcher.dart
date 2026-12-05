import 'package:url_launcher/url_launcher.dart';

import 'package:dolenae_mobile/src/features/app_update/domain/entities/app_version_info.dart';

abstract class ExternalUrlLauncher {
  Future<bool> launchHttpsUrl(String url);
}

class UrlLauncherExternalSource implements ExternalUrlLauncher {
  const UrlLauncherExternalSource();

  @override
  Future<bool> launchHttpsUrl(String url) async {
    if (!AppUpdateInfo.isValidHttpsUrl(url)) {
      return false;
    }
    final uri = Uri.parse(url);
    return launchUrl(uri, mode: LaunchMode.externalApplication);
  }
}
