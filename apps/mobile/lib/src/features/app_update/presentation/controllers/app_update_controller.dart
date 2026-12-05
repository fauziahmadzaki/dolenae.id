import 'package:flutter/foundation.dart';

import 'package:dolenae_mobile/src/core/error/app_failure.dart';
import 'package:dolenae_mobile/src/core/result/result.dart';
import 'package:dolenae_mobile/src/features/app_update/domain/entities/app_version_info.dart';
import 'package:dolenae_mobile/src/features/app_update/domain/repositories/app_update_repository.dart';

class AppUpdateController extends ChangeNotifier {
  AppUpdateController(this._repository);

  final AppUpdateRepository _repository;

  InstalledAppVersion? _installedVersion;
  AppUpdateInfo? _latestInfo;
  AppUpdateInfo? _pendingPrompt;
  bool _isChecking = false;
  bool _isOpeningDownload = false;
  bool _pendingManualPrompt = false;
  String? _errorMessage;
  bool _disposed = false;
  int _promptRevision = 0;
  Future<Result<AppUpdateInfo>>? _inFlightCheck;

  InstalledAppVersion? get installedVersion => _installedVersion;
  AppUpdateInfo? get latestInfo => _latestInfo;
  AppUpdateInfo? get pendingPrompt => _pendingPrompt;
  int get promptRevision => _promptRevision;
  bool get isChecking => _isChecking;
  bool get isOpeningDownload => _isOpeningDownload;
  String? get errorMessage => _errorMessage;
  bool get hasAvailableUpdate => _latestInfo?.hasUpdate ?? false;

  String get versionCaption {
    final installed = _installedVersion;
    if (installed == null) return 'Dolenae.id';
    return 'Dolenae.id · versi ${installed.displayLabel}';
  }

  Future<void> initialize() async {
    try {
      final version = await _repository.getInstalledVersion();
      if (_disposed) return;
      _installedVersion = version;
      _notify();
      await checkForUpdate(manual: false);
    } on Object {
      // Abaikan kegagalan inisialisasi versi pada startup.
    }
  }

  Future<Result<AppUpdateInfo>> checkForUpdate({bool manual = false}) {
    final existing = _inFlightCheck;
    if (existing != null) {
      if (manual) {
        _pendingManualPrompt = true;
      }
      return existing;
    }

    _pendingManualPrompt = manual;
    late final Future<Result<AppUpdateInfo>> future;
    future = _runCheck(manual: manual).whenComplete(() {
      if (identical(_inFlightCheck, future)) {
        _inFlightCheck = null;
      }
    });
    _inFlightCheck = future;
    return future;
  }

  Future<Result<AppUpdateInfo>> _runCheck({required bool manual}) async {
    _isChecking = true;
    _errorMessage = null;
    _notify();

    try {
      final installed =
          _installedVersion ?? await _repository.getInstalledVersion();
      if (_disposed) {
        return const Failure(NetworkFailure('Controller sudah ditutup.'));
      }
      _installedVersion = installed;

      final result = await _repository.checkForUpdate(installed);
      if (_disposed) {
        return result;
      }

      switch (result) {
        case Success<AppUpdateInfo>(:final value):
          _latestInfo = value;
          if (value.hasUpdate) {
            if (value.isForced || manual || _pendingManualPrompt) {
              _pendingPrompt = value;
              _promptRevision++;
            } else {
              int? dismissed;
              try {
                dismissed = await _repository.getDismissedBuild();
              } on Object {
                dismissed = null;
              }
              if (_disposed) return result;
              final becameManual = manual || _pendingManualPrompt;
              if (becameManual || dismissed != value.latestBuild) {
                _pendingPrompt = value;
                _promptRevision++;
              } else {
                _pendingPrompt = null;
              }
            }
          } else {
            _pendingPrompt = null;
          }
        case Failure<AppUpdateInfo>(:final failure):
          _errorMessage = failure.message;
      }

      return result;
    } on Object {
      _errorMessage = 'Gagal memeriksa pembaruan aplikasi.';
      return const Failure(
        NetworkFailure('Gagal memeriksa pembaruan aplikasi.'),
      );
    } finally {
      _isChecking = false;
      _pendingManualPrompt = false;
      _notify();
    }
  }

  Future<void> dismissPrompt({int? buildNumber}) async {
    final current = _pendingPrompt;
    if (current?.isForced ?? false) {
      return;
    }
    final targetBuild = buildNumber ?? current?.latestBuild;
    _pendingPrompt = null;
    _notify();
    if (targetBuild != null) {
      try {
        await _repository.setDismissedBuild(targetBuild);
      } on Object {
        // Abaikan kegagalan simpan preferensi penundaan.
      }
    }
  }

  void clearPendingPrompt({int? expectedRevision}) {
    final current = _pendingPrompt;
    if (current == null || current.isForced) return;
    if (expectedRevision != null && _promptRevision != expectedRevision) {
      return;
    }
    _pendingPrompt = null;
    _notify();
  }

  Future<Result<void>> openDownload([AppUpdateInfo? overrideInfo]) async {
    if (_isOpeningDownload) {
      return const Success(null);
    }
    final info = overrideInfo ?? _pendingPrompt ?? _latestInfo;
    final url = info?.downloadUrl;
    if (url == null || !AppUpdateInfo.isValidHttpsUrl(url)) {
      return const Failure(
        ValidationFailure('Tautan unduhan pembaruan belum tersedia.'),
      );
    }

    _isOpeningDownload = true;
    _notify();
    try {
      return await _repository.openDownloadUrl(url);
    } finally {
      _isOpeningDownload = false;
      _notify();
    }
  }

  void _notify() {
    if (!_disposed) {
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
