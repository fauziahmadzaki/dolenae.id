import 'dart:async';

import 'package:dolenae_mobile/src/core/network/api_client.dart';
import 'package:dolenae_mobile/src/core/result/result.dart';
import 'package:dolenae_mobile/src/features/app_update/data/data_sources/app_package_info_source.dart';
import 'package:dolenae_mobile/src/features/app_update/data/data_sources/external_url_launcher.dart';
import 'package:dolenae_mobile/src/features/app_update/data/repositories/app_update_repository_impl.dart';
import 'package:dolenae_mobile/src/features/app_update/domain/entities/app_version_info.dart';
import 'package:dolenae_mobile/src/features/app_update/domain/repositories/app_update_repository.dart';
import 'package:dolenae_mobile/src/features/app_update/presentation/controllers/app_update_controller.dart';
import 'package:dolenae_mobile/src/features/app_update/presentation/widgets/app_update_dialog.dart';
import 'package:dolenae_mobile/src/features/settings/presentation/screens/settings_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../helpers/test_harness.dart';

class _FakeApiClient extends ApiClient {
  _FakeApiClient(this.handler) : super(baseUrl: 'https://example.test/api');

  final Future<Map<String, dynamic>> Function(
    String path,
    Map<String, String>? query,
  )
  handler;

  @override
  Future<Map<String, dynamic>> get(
    String path, {
    Map<String, String>? query,
    Duration? timeout,
    String? bearerToken,
    bool? retryOnTransientFailure,
  }) {
    return handler(path, query);
  }
}

class _FakePackageInfoSource implements AppPackageInfoSource {
  const _FakePackageInfoSource(this.version);
  final InstalledAppVersion version;

  @override
  Future<InstalledAppVersion> getInstalledVersion() async => version;
}

class _FakeUrlLauncher implements ExternalUrlLauncher {
  _FakeUrlLauncher();
  final List<String> launchedUrls = [];

  @override
  Future<bool> launchHttpsUrl(String url) async {
    launchedUrls.add(url);
    return true;
  }
}

class _FakeAppUpdateRepository implements AppUpdateRepository {
  _FakeAppUpdateRepository({
    this.checkHandler,
    this.dismissedBuild,
    this.getDismissedHandler,
    this.throwOnGetInstalled = false,
    this.throwOnGetDismissed = false,
    this.throwOnSetDismissed = false,
  });

  final InstalledAppVersion installed = const InstalledAppVersion(
    version: '0.1.1',
    buildNumber: 2,
  );
  final Future<Result<AppUpdateInfo>> Function(InstalledAppVersion)?
  checkHandler;
  final Future<int?> Function()? getDismissedHandler;
  int? dismissedBuild;
  final bool throwOnGetInstalled;
  final bool throwOnGetDismissed;
  final bool throwOnSetDismissed;
  int checkCalls = 0;
  final List<String> openedUrls = [];

  @override
  Future<InstalledAppVersion> getInstalledVersion() async {
    if (throwOnGetInstalled) {
      throw StateError('package info unavailable');
    }
    return installed;
  }

  @override
  Future<Result<AppUpdateInfo>> checkForUpdate(
    InstalledAppVersion installed,
  ) async {
    checkCalls++;
    if (checkHandler != null) {
      return checkHandler!(installed);
    }
    return Success(
      AppUpdateInfo(
        platform: 'android',
        installedVersion: installed.version,
        installedBuild: installed.buildNumber,
        latestVersion: installed.version,
        latestBuild: installed.buildNumber,
        minSupportedBuild: 1,
      ),
    );
  }

  @override
  Future<int?> getDismissedBuild() async {
    if (throwOnGetDismissed) {
      throw StateError('prefs read failed');
    }
    if (getDismissedHandler != null) {
      return getDismissedHandler!();
    }
    return dismissedBuild;
  }

  @override
  Future<void> setDismissedBuild(int buildNumber) async {
    if (throwOnSetDismissed) {
      throw StateError('prefs write failed');
    }
    dismissedBuild = buildNumber;
  }

  @override
  Future<Result<void>> openDownloadUrl(String url) async {
    openedUrls.add(url);
    return const Success(null);
  }
}

void main() {
  setUpAll(useTestFonts);

  group('PackageInfoPlusSource split & universal APK logical build', () {
    test('uses logical build 2 for split APK (2002) and universal APK (2)', () async {
      final splitWithCompileDefine = PackageInfoPlusSource(
        compileTimeLogicalBuild: 2,
        packageInfoReader: () async => PackageInfo(
          appName: 'Dolenae',
          packageName: 'id.dolenae.dolenae_mobile',
          version: '0.1.1',
          buildNumber: '2002',
        ),
      );
      expect((await splitWithCompileDefine.getInstalledVersion()).buildNumber, 2);

      final splitWithNativeChannel = PackageInfoPlusSource(
        nativeLogicalBuildReader: () async => 2,
        packageInfoReader: () async => PackageInfo(
          appName: 'Dolenae',
          packageName: 'id.dolenae.dolenae_mobile',
          version: '0.1.1',
          buildNumber: '2002',
        ),
      );
      expect((await splitWithNativeChannel.getInstalledVersion()).buildNumber, 2);

      final universalApk = PackageInfoPlusSource(
        nativeLogicalBuildReader: () async => null,
        packageInfoReader: () async => PackageInfo(
          appName: 'Dolenae',
          packageName: 'id.dolenae.dolenae_mobile',
          version: '0.1.1',
          buildNumber: '2',
        ),
      );
      expect((await universalApk.getInstalledVersion()).buildNumber, 2);
    });
  });

  group('AppUpdateInfo entity & URL sanitization', () {
    test('validates strict HTTPS URLs and blocks unsafe/malformed schemes', () {
      expect(
        AppUpdateInfo.isValidHttpsUrl('https://dolenae.id/releases/app.apk'),
        isTrue,
      );
      expect(
        AppUpdateInfo.isValidHttpsUrl('https://example.com:8443/app.apk'),
        isTrue,
      );
      for (final bad in [
        null,
        '',
        'https:example.com/app.apk',
        ' https://example.com/app.apk ',
        'https://example.com\\app.apk',
        'https://user:pass@example.com/app.apk',
        'https://@example.com/app.apk',
        'https://example.com:0/app.apk',
        'https://example.com:65536/app.apk',
        'https://example.com:70000/app.apk',
        'https://example.com:/app.apk',
        'http://example.com/app.apk',
        'javascript:alert(1)',
        'file:///sdcard/app.apk',
        'intent://scan/#Intent;end',
        'https://dolenae.id/app name.apk',
      ]) {
        expect(AppUpdateInfo.isValidHttpsUrl(bad), isFalse, reason: '$bad');
      }
    });

    test('enforces soft-brick guard on isForced', () {
      const belowMinNoUrl = AppUpdateInfo(
        platform: 'android',
        installedVersion: '0.1.0',
        installedBuild: 1,
        latestVersion: '0.2.0',
        latestBuild: 3,
        minSupportedBuild: 2,
        downloadUrl: null,
        updateAvailable: true,
        forceUpdate: true,
      );
      expect(belowMinNoUrl.hasUpdate, isTrue);
      expect(belowMinNoUrl.isBelowMinimum, isTrue);
      expect(belowMinNoUrl.isForced, isFalse);

      const belowMinValidUrl = AppUpdateInfo(
        platform: 'android',
        installedVersion: '0.1.0',
        installedBuild: 1,
        latestVersion: '0.2.0',
        latestBuild: 3,
        minSupportedBuild: 2,
        downloadUrl: 'https://dolenae.id/releases/v0.2.0.apk',
        updateAvailable: true,
        forceUpdate: true,
      );
      expect(belowMinValidUrl.isForced, isTrue);
    });
  });

  group('AppUpdateRepositoryImpl', () {
    test('parses response, rejects padded/http URL without trim, caps notes, persists dismiss', () async {
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();
      final launcher = _FakeUrlLauncher();
      final longNotes = 'A' * 600;

      final repo = AppUpdateRepositoryImpl(
        apiClient: _FakeApiClient((path, query) async {
          expect(path, '/app-version');
          expect(query?['platform'], 'android');
          expect(query?['currentBuild'], '2');
          return {
            'success': true,
            'data': {
              'platform': 'android',
              'latestVersion': '0.1.2',
              'latestBuild': 3,
              'minSupportedBuild': 1,
              'downloadUrl': ' https://example.com/app.apk ',
              'releaseNotes': longNotes,
              'updateAvailable': true,
              'forceUpdate': false,
            },
          };
        }),
        preferences: prefs,
        packageInfoSource: const _FakePackageInfoSource(
          InstalledAppVersion(version: '0.1.1', buildNumber: 2),
        ),
        urlLauncher: launcher,
      );

      final installed = await repo.getInstalledVersion();
      expect(installed.displayLabel, '0.1.1 (2)');

      final result = await repo.checkForUpdate(installed);
      expect(result, isA<Success<AppUpdateInfo>>());
      final info = (result as Success<AppUpdateInfo>).value;
      expect(info.latestVersion, '0.1.2');
      expect(info.latestBuild, 3);
      expect(info.downloadUrl, isNull);
      expect(info.releaseNotes?.length, 500);

      expect(await repo.getDismissedBuild(), isNull);
      await repo.setDismissedBuild(3);
      expect(await repo.getDismissedBuild(), 3);

      final invalidOpen = await repo.openDownloadUrl('http://bad.example');
      expect(invalidOpen, isA<Failure<void>>());
      expect(launcher.launchedUrls, isEmpty);

      final validOpen = await repo.openDownloadUrl('https://dolenae.id/a.apk');
      expect(validOpen, isA<Success<void>>());
      expect(launcher.launchedUrls, ['https://dolenae.id/a.apk']);
    });
  });

  group('AppUpdateController', () {
    test('dedupes checks, promotes manual flag on in-flight join, guards exceptions', () async {
      final completer = Completer<Result<AppUpdateInfo>>();
      final repo = _FakeAppUpdateRepository(
        dismissedBuild: 3,
        checkHandler: (_) => completer.future,
      );
      final controller = AppUpdateController(repo);

      // Start automatic check, then join with manual: true
      final f1 = controller.checkForUpdate(manual: false);
      final f2 = controller.checkForUpdate(manual: true);
      await Future<void>.delayed(Duration.zero);
      expect(repo.checkCalls, 1);

      const optionalUpdate = AppUpdateInfo(
        platform: 'android',
        installedVersion: '0.1.1',
        installedBuild: 2,
        latestVersion: '0.1.2',
        latestBuild: 3,
        minSupportedBuild: 1,
        downloadUrl: 'https://dolenae.id/app.apk',
        updateAvailable: true,
        forceUpdate: false,
      );
      completer.complete(const Success(optionalUpdate));
      await Future.wait([f1, f2]);
      // Because manual: true joined the in-flight check, prompt is shown even though build 3 was dismissed.
      expect(controller.pendingPrompt?.latestBuild, 3);

      await controller.dismissPrompt(buildNumber: 3);
      expect(controller.pendingPrompt, isNull);
      expect(repo.dismissedBuild, 3);

      // Exceptions in getInstalledVersion / getDismissedBuild / setDismissedBuild never escape
      final throwingRepo = _FakeAppUpdateRepository(
        throwOnGetInstalled: true,
        throwOnGetDismissed: true,
        throwOnSetDismissed: true,
      );
      final safeController = AppUpdateController(throwingRepo);
      final failResult = await safeController.checkForUpdate(manual: true);
      expect(failResult, isA<Failure<AppUpdateInfo>>());
      expect(safeController.isChecking, isFalse);
      await safeController.dismissPrompt(buildNumber: 9);

      // Forced update cannot be dismissed
      const forcedUpdate = AppUpdateInfo(
        platform: 'android',
        installedVersion: '0.1.0',
        installedBuild: 1,
        latestVersion: '0.2.0',
        latestBuild: 4,
        minSupportedBuild: 2,
        downloadUrl: 'https://dolenae.id/v2.apk',
        updateAvailable: true,
        forceUpdate: true,
      );
      final forcedRepo = _FakeAppUpdateRepository(
        checkHandler: (_) async => const Success(forcedUpdate),
      );
      final forcedController = AppUpdateController(forcedRepo);
      await forcedController.checkForUpdate();
      expect(forcedController.pendingPrompt?.isForced, isTrue);
      await forcedController.dismissPrompt();
      expect(forcedController.pendingPrompt?.isForced, isTrue);
      expect(forcedRepo.dismissedBuild, isNull);

      controller.dispose();
      safeController.dispose();
      forcedController.dispose();
    });

    test('auto check clears stale forced prompt when build returns to dismissed optional', () async {
      var isForcedPolicy = true;
      final repo = _FakeAppUpdateRepository(
        dismissedBuild: 4,
        checkHandler: (installed) async => Success(
          AppUpdateInfo(
            platform: 'android',
            installedVersion: installed.version,
            installedBuild: installed.buildNumber,
            latestVersion: '0.2.0',
            latestBuild: 4,
            minSupportedBuild: isForcedPolicy ? 3 : 1,
            downloadUrl: 'https://dolenae.id/v2.apk',
            updateAvailable: true,
            forceUpdate: isForcedPolicy,
          ),
        ),
      );
      final controller = AppUpdateController(repo);
      await controller.checkForUpdate(manual: false);
      expect(controller.pendingPrompt?.isForced, isTrue);

      isForcedPolicy = false;
      await controller.checkForUpdate(manual: false);
      expect(controller.pendingPrompt, isNull);
      controller.dispose();
    });

    test('manual check joining during getDismissedBuild still shows dismissed prompt', () async {
      final dismissedCompleter = Completer<int?>();
      final repo = _FakeAppUpdateRepository(
        getDismissedHandler: () => dismissedCompleter.future,
        checkHandler: (installed) async => Success(
          AppUpdateInfo(
            platform: 'android',
            installedVersion: installed.version,
            installedBuild: installed.buildNumber,
            latestVersion: '0.2.0',
            latestBuild: 4,
            minSupportedBuild: 1,
            downloadUrl: 'https://dolenae.id/v2.apk',
            updateAvailable: true,
            forceUpdate: false,
          ),
        ),
      );
      final controller = AppUpdateController(repo);
      final autoFuture = controller.checkForUpdate(manual: false);
      await Future<void>.delayed(Duration.zero);

      final manualFuture = controller.checkForUpdate(manual: true);
      dismissedCompleter.complete(4);
      await Future.wait([autoFuture, manualFuture]);

      expect(controller.pendingPrompt?.latestBuild, 4);
      controller.dispose();
    });
  });

  group('AppUpdateDialog, AppUpdateGate & SettingsScreen widgets', () {
    testWidgets('AppUpdateDialog shows optional and forced states with Cek ulang', (
      tester,
    ) async {
      await usePhone(tester);
      var downloaded = 0;
      var later = 0;
      var rechecked = 0;

      const optional = AppUpdateInfo(
        platform: 'android',
        installedVersion: '0.1.1',
        installedBuild: 2,
        latestVersion: '0.1.2',
        latestBuild: 3,
        minSupportedBuild: 1,
        downloadUrl: 'https://dolenae.id/app.apk',
        releaseNotes: 'Perbaikan stabilitas.',
        updateAvailable: true,
        forceUpdate: false,
      );

      final optController = AppUpdateController(
        _FakeAppUpdateRepository(checkHandler: (_) async => const Success(optional)),
      );
      await optController.checkForUpdate();

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AppUpdateDialog(
              controller: optController,
              onDownload: (_) => downloaded++,
              onRecheck: () => rechecked++,
              onLater: (_) => later++,
            ),
          ),
        ),
      );

      expect(find.text('Pembaruan aplikasi tersedia'), findsOneWidget);
      expect(find.text('Perbaikan stabilitas.'), findsOneWidget);
      expect(find.text('Unduh Pembaruan'), findsOneWidget);
      expect(find.text('Nanti'), findsOneWidget);
      expect(find.text('Cek ulang'), findsNothing);

      await tester.tap(find.text('Unduh Pembaruan'));
      await tester.tap(find.text('Nanti'));
      expect(downloaded, 1);
      expect(later, 1);

      const forced = AppUpdateInfo(
        platform: 'android',
        installedVersion: '0.1.0',
        installedBuild: 1,
        latestVersion: '0.2.0',
        latestBuild: 4,
        minSupportedBuild: 2,
        downloadUrl: 'https://dolenae.id/v2.apk',
        updateAvailable: true,
        forceUpdate: true,
      );
      final forcedController = AppUpdateController(
        _FakeAppUpdateRepository(checkHandler: (_) async => const Success(forced)),
      );
      await forcedController.checkForUpdate();

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AppUpdateDialog(
              controller: forcedController,
              onDownload: (_) => downloaded++,
              onRecheck: () => rechecked++,
            ),
          ),
        ),
      );
      expect(find.text('Pembaruan wajib tersedia'), findsOneWidget);
      expect(find.text('Cek ulang'), findsOneWidget);
      expect(find.text('Nanti'), findsNothing);
      expect(find.text('Tutup'), findsNothing);

      await tester.tap(find.text('Cek ulang'));
      expect(rechecked, 1);

      optController.dispose();
      forcedController.dispose();
    });

    testWidgets('AppUpdateGate closes forced dialog automatically when server revokes policy', (
      tester,
    ) async {
      await usePhone(tester);
      var forcePolicyActive = true;
      final repo = _FakeAppUpdateRepository(
        checkHandler: (installed) async => Success(
          AppUpdateInfo(
            platform: 'android',
            installedVersion: installed.version,
            installedBuild: installed.buildNumber,
            latestVersion: forcePolicyActive ? '0.2.0' : installed.version,
            latestBuild: forcePolicyActive ? 4 : installed.buildNumber,
            minSupportedBuild: forcePolicyActive ? 3 : 1,
            downloadUrl: forcePolicyActive ? 'https://dolenae.id/v2.apk' : null,
            updateAvailable: forcePolicyActive,
            forceUpdate: forcePolicyActive,
          ),
        ),
      );
      final store = TestStores(appUpdateRepository: repo);

      await tester.pumpWidget(wrapScreen(const Scaffold(body: Text('Beranda')), store: store));
      await tester.pumpAndSettle();

      expect(find.text('Pembaruan wajib tersedia'), findsOneWidget);
      expect(find.text('Cek ulang'), findsOneWidget);

      forcePolicyActive = false;
      await tester.tap(find.text('Cek ulang'));
      await tester.pumpAndSettle();

      expect(find.text('Pembaruan wajib tersedia'), findsNothing);
      expect(find.text('Beranda'), findsOneWidget);
    });

    testWidgets('SettingsScreen manual check opens single gate dialog and Nanti persists dismiss', (
      tester,
    ) async {
      await usePhone(tester);
      final upToDateStore = TestStores();
      await tester.pumpWidget(
        wrapScreen(const SettingsScreen(), store: upToDateStore),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Cek pembaruan'));
      await tester.pumpAndSettle();
      expect(find.text('Aplikasi sudah versi terbaru (0.1.2).'), findsOneWidget);

      final updateRepo = _FakeAppUpdateRepository(
        dismissedBuild: 3,
        checkHandler: (installed) async => Success(
          AppUpdateInfo(
            platform: 'android',
            installedVersion: installed.version,
            installedBuild: installed.buildNumber,
            latestVersion: '0.1.2',
            latestBuild: 3,
            minSupportedBuild: 1,
            downloadUrl: 'https://dolenae.id/app.apk',
            updateAvailable: true,
          ),
        ),
      );
      final updateStore = TestStores(appUpdateRepository: updateRepo);
      await tester.pumpWidget(
        wrapScreen(const SettingsScreen(), store: updateStore),
      );
      await tester.pumpAndSettle();

      // Startup silent check skipped dismissed build 3
      expect(find.text('Pembaruan aplikasi tersedia'), findsNothing);

      // Manual check opens single dialog via AppUpdateGate
      await tester.tap(find.text('Cek pembaruan'));
      await tester.pumpAndSettle();
      expect(find.text('Pembaruan aplikasi tersedia'), findsOneWidget);

      await tester.tap(find.text('Nanti'));
      await tester.pumpAndSettle();
      expect(find.text('Pembaruan aplikasi tersedia'), findsNothing);
      expect(updateRepo.dismissedBuild, 3);
    });

    testWidgets('AppUpdateGate syncs barrier on forced<->optional transitions and dismisses via controller', (
      tester,
    ) async {
      await usePhone(tester);
      var isForcedPolicy = true;
      final repo = _FakeAppUpdateRepository(
        checkHandler: (installed) async => Success(
          AppUpdateInfo(
            platform: 'android',
            installedVersion: installed.version,
            installedBuild: installed.buildNumber,
            latestVersion: '0.2.0',
            latestBuild: 4,
            minSupportedBuild: isForcedPolicy ? 3 : 1,
            downloadUrl: 'https://dolenae.id/v2.apk',
            updateAvailable: true,
            forceUpdate: isForcedPolicy,
          ),
        ),
      );
      final store = TestStores(appUpdateRepository: repo);

      await tester.pumpWidget(
        wrapScreen(const Scaffold(body: Text('Beranda')), store: store),
      );
      await tester.pumpAndSettle();
      expect(find.text('Pembaruan wajib tersedia'), findsOneWidget);

      // Forced -> optional: barrier becomes dismissible and Nanti closes via controller state
      isForcedPolicy = false;
      await store.appUpdate.checkForUpdate(manual: true);
      await tester.pumpAndSettle();
      expect(find.text('Pembaruan aplikasi tersedia'), findsOneWidget);

      await tester.tapAt(const Offset(5, 5));
      await tester.pumpAndSettle();
      expect(find.text('Pembaruan aplikasi tersedia'), findsNothing);

      // Reopen optional, then transition optional -> forced: barrier blocks outside tap
      await store.appUpdate.checkForUpdate(manual: true);
      await tester.pumpAndSettle();
      expect(find.text('Pembaruan aplikasi tersedia'), findsOneWidget);

      isForcedPolicy = true;
      await store.appUpdate.checkForUpdate(manual: false);
      await tester.pumpAndSettle();
      expect(find.text('Pembaruan wajib tersedia'), findsOneWidget);

      await tester.tapAt(const Offset(5, 5));
      await tester.pumpAndSettle();
      expect(find.text('Pembaruan wajib tersedia'), findsOneWidget);

      // Calling dismissPrompt while forced does not close the dialog
      await store.appUpdate.dismissPrompt(buildNumber: 4);
      await tester.pumpAndSettle();
      expect(find.text('Pembaruan wajib tersedia'), findsOneWidget);

      // Transition back to optional and tap Nanti -> closes via controller state
      isForcedPolicy = false;
      await store.appUpdate.checkForUpdate(manual: true);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Nanti'));
      await tester.pumpAndSettle();
      expect(find.text('Pembaruan aplikasi tersedia'), findsNothing);
      expect(repo.dismissedBuild, 4);
    });

    testWidgets('mid-exit-animation check with new optional update reopens after exit settles', (
      tester,
    ) async {
      await usePhone(tester);
      Completer<Result<AppUpdateInfo>>? pendingCheck;
      var callCount = 0;

      final repo = _FakeAppUpdateRepository(
        checkHandler: (installed) async {
          callCount++;
          if (callCount == 1) {
            return Success(
              AppUpdateInfo(
                platform: 'android',
                installedVersion: installed.version,
                installedBuild: installed.buildNumber,
                latestVersion: '0.1.2',
                latestBuild: 3,
                minSupportedBuild: 1,
                downloadUrl: 'https://dolenae.id/v3.apk',
                updateAvailable: true,
              ),
            );
          }
          return pendingCheck!.future;
        },
      );
      final store = TestStores(appUpdateRepository: repo);

      await tester.pumpWidget(
        wrapScreen(const Scaffold(body: Text('Beranda')), store: store),
      );
      await tester.pumpAndSettle();
      expect(find.text('Pembaruan aplikasi tersedia'), findsOneWidget);

      // Start second check, then tap barrier to begin exit animation
      pendingCheck = Completer<Result<AppUpdateInfo>>();
      unawaited(store.appUpdate.checkForUpdate(manual: false));
      await tester.tapAt(const Offset(5, 5));
      await tester.pump(const Duration(milliseconds: 50));

      // Resolve check mid-exit-animation with a new optional update (build 4)
      pendingCheck.complete(
        const Success(
          AppUpdateInfo(
            platform: 'android',
            installedVersion: '0.1.1',
            installedBuild: 2,
            latestVersion: '0.1.3',
            latestBuild: 4,
            minSupportedBuild: 1,
            downloadUrl: 'https://dolenae.id/v4.apk',
            updateAvailable: true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Pembaruan aplikasi tersedia'), findsOneWidget);
      expect(
        find.text('Versi terpasang 0.1.1 (2) → versi terbaru 0.1.3 (4).'),
        findsOneWidget,
      );
    });

    testWidgets('mid-exit-animation check with forced update opens forced dialog after exit settles', (
      tester,
    ) async {
      await usePhone(tester);
      Completer<Result<AppUpdateInfo>>? pendingCheck;
      var callCount = 0;

      final repo = _FakeAppUpdateRepository(
        checkHandler: (installed) async {
          callCount++;
          if (callCount == 1) {
            return Success(
              AppUpdateInfo(
                platform: 'android',
                installedVersion: installed.version,
                installedBuild: installed.buildNumber,
                latestVersion: '0.1.2',
                latestBuild: 3,
                minSupportedBuild: 1,
                downloadUrl: 'https://dolenae.id/v3.apk',
                updateAvailable: true,
              ),
            );
          }
          return pendingCheck!.future;
        },
      );
      final store = TestStores(appUpdateRepository: repo);

      await tester.pumpWidget(
        wrapScreen(const Scaffold(body: Text('Beranda')), store: store),
      );
      await tester.pumpAndSettle();
      expect(find.text('Pembaruan aplikasi tersedia'), findsOneWidget);

      // Start second check, then tap barrier to begin exit animation
      pendingCheck = Completer<Result<AppUpdateInfo>>();
      unawaited(store.appUpdate.checkForUpdate(manual: false));
      await tester.tapAt(const Offset(5, 5));
      await tester.pump(const Duration(milliseconds: 50));

      // Resolve check mid-exit-animation with a forced update
      pendingCheck.complete(
        const Success(
          AppUpdateInfo(
            platform: 'android',
            installedVersion: '0.1.1',
            installedBuild: 2,
            latestVersion: '0.2.0',
            latestBuild: 5,
            minSupportedBuild: 3,
            downloadUrl: 'https://dolenae.id/v5.apk',
            updateAvailable: true,
            forceUpdate: true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Pembaruan wajib tersedia'), findsOneWidget);
      await tester.tapAt(const Offset(5, 5));
      await tester.pumpAndSettle();
      expect(find.text('Pembaruan wajib tersedia'), findsOneWidget);
    });
  });
}
