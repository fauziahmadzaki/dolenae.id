import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:package_info_plus/package_info_plus.dart';

import 'package:dolenae_mobile/src/features/app_update/domain/entities/app_version_info.dart';

abstract class AppPackageInfoSource {
  Future<InstalledAppVersion> getInstalledVersion();
}

class PackageInfoPlusSource implements AppPackageInfoSource {
  const PackageInfoPlusSource({
    this.compileTimeLogicalBuild,
    this.nativeLogicalBuildReader,
    this.packageInfoReader,
  });

  static const _channel = MethodChannel('id.dolenae.dolenae_mobile/app_build');
  static const _envLogicalBuild = String.fromEnvironment('APP_LOGICAL_BUILD');

  final int? compileTimeLogicalBuild;
  final Future<int?> Function()? nativeLogicalBuildReader;
  final Future<PackageInfo> Function()? packageInfoReader;

  @override
  Future<InstalledAppVersion> getInstalledVersion() async {
    final info = await (packageInfoReader?.call() ?? PackageInfo.fromPlatform());
    final version = info.version.trim().isEmpty ? '0.1.1' : info.version.trim();

    final envBuild = compileTimeLogicalBuild ?? int.tryParse(_envLogicalBuild);
    if (envBuild != null && envBuild > 0) {
      return InstalledAppVersion(version: version, buildNumber: envBuild);
    }

    final nativeBuild = await _readNativeLogicalBuild();
    if (nativeBuild != null && nativeBuild > 0) {
      return InstalledAppVersion(version: version, buildNumber: nativeBuild);
    }

    final parsedBuild = int.tryParse(info.buildNumber.trim());
    final buildNumber = parsedBuild != null && parsedBuild > 0 ? parsedBuild : 1;
    return InstalledAppVersion(version: version, buildNumber: buildNumber);
  }

  Future<int?> _readNativeLogicalBuild() async {
    if (nativeLogicalBuildReader != null) {
      try {
        return await nativeLogicalBuildReader!();
      } on Object {
        return null;
      }
    }
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) {
      return null;
    }
    try {
      return await _channel.invokeMethod<int>('getLogicalBuildNumber');
    } on Object {
      return null;
    }
  }
}
