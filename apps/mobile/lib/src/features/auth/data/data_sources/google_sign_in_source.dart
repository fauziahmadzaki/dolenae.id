import 'dart:async';

import 'package:flutter/services.dart';
import 'package:google_sign_in/google_sign_in.dart';

import 'package:dolenae_mobile/src/core/config/app_config.dart';

/// Kegagalan proses masuk dengan Google pada lapisan data.
class GoogleSignInFailure implements Exception {
  const GoogleSignInFailure(this.message, {this.cancelled = false});

  final String message;

  /// `true` bila pengguna menutup pemilih akun sendiri (bukan error).
  final bool cancelled;

  @override
  String toString() => message;
}

/// Mengubah sesi Google native menjadi `idToken` untuk ditukar ke API.
///
/// Client ID diisi lewat `--dart-define`; tanpa Client ID fitur tetap aman
/// karena pemanggil menerima [GoogleSignInFailure] berpesan jelas.
class GoogleSignInSource {
  GoogleSignInSource({
    GoogleSignIn? client,
    String? serverClientId,
    String? clientId,
    Duration? initTimeout,
  }) : _client = client ?? GoogleSignIn.instance,
       _serverClientId = serverClientId ?? AppConfig.googleServerClientId,
       _clientId = clientId ?? AppConfig.googleIosClientId,
       _initTimeout = initTimeout ?? const Duration(seconds: 10);

  static const _unavailableMessage =
      'Masuk dengan Google sedang tidak tersedia saat ini. '
      'Coba lagi nanti atau masuk dengan email.';

  final GoogleSignIn _client;
  final String _serverClientId;
  final String _clientId;
  final Duration _initTimeout;

  Future<void>? _initFuture;
  Future<void>? _inFlightNativeSignOut;
  Future<GoogleSignInAccount>? _inFlightAuthenticate;
  int _authGeneration = 0;
  bool _needsCredentialClear = false;

  /// Fitur hanya aktif bila minimal satu Client ID tersedia.
  bool get isConfigured => _serverClientId.isNotEmpty || _clientId.isNotEmpty;

  Future<void> _ensureInitialized() {
    final existing = _initFuture;
    if (existing != null) return existing;

    late final Future<void> future;
    future = _client
        .initialize(
          serverClientId: _serverClientId.isEmpty ? null : _serverClientId,
          clientId: _clientId.isEmpty ? null : _clientId,
        )
        .timeout(_initTimeout)
        .catchError((Object error, StackTrace stackTrace) {
          if (identical(_initFuture, future)) {
            _initFuture = null;
          }
          Error.throwWithStackTrace(error, stackTrace);
        });
    _initFuture = future;
    return future;
  }

  Future<void> _startNativeSignOut() {
    final existing = _inFlightNativeSignOut;
    if (existing != null) return existing;

    late final Future<void> future;
    future = () async {
      await _ensureInitialized();
      await _client.signOut();
      _needsCredentialClear = false;
    }().whenComplete(() {
      if (identical(_inFlightNativeSignOut, future)) {
        _inFlightNativeSignOut = null;
      }
    });
    _inFlightNativeSignOut = future;
    return future;
  }

  /// Membersihkan state sesi Google/Credential Manager secara best-effort
  /// tanpa memblokir logout bila pemanggilan native lambat atau macet.
  Future<void> signOut({Duration timeout = const Duration(seconds: 2)}) async {
    _authGeneration++;
    if (!isConfigured) return;
    _needsCredentialClear = true;

    final cleanup = _startNativeSignOut();
    try {
      await cleanup.timeout(timeout);
    } catch (_) {
      // Best-effort: jangan gagalkan logout atau test tanpa channel native.
    }
  }

  /// Menampilkan pemilih akun Google lalu mengembalikan `idToken`.
  Future<String> idToken({
    Duration signOutTimeout = const Duration(seconds: 2),
  }) async {
    if (!isConfigured) {
      throw const GoogleSignInFailure(_unavailableMessage);
    }

    final generation = ++_authGeneration;

    try {
      final pendingAuth = _inFlightAuthenticate;
      if (pendingAuth != null) {
        try {
          await pendingAuth.timeout(signOutTimeout);
        } catch (_) {
          // Abaikan hasil atau error dari pemilih akun generasi lama.
        }
        if (_inFlightAuthenticate != null) {
          throw const GoogleSignInFailure(
            'Proses masuk Google sebelumnya belum selesai. Coba lagi sebentar.',
          );
        }
      }

      if (_authGeneration != generation) {
        throw const GoogleSignInFailure(
          'Masuk dengan Google dibatalkan.',
          cancelled: true,
        );
      }

      final pendingSignOut = _inFlightNativeSignOut;
      if (pendingSignOut != null) {
        try {
          await pendingSignOut.timeout(signOutTimeout);
        } catch (_) {
          // Ditangani oleh pengecekan _inFlightNativeSignOut di bawah.
        }
        if (_inFlightNativeSignOut != null) {
          throw const GoogleSignInFailure(
            'Pembersihan sesi Google sebelumnya belum selesai. Coba lagi sebentar.',
          );
        }
      }

      if (_authGeneration != generation) {
        throw const GoogleSignInFailure(
          'Masuk dengan Google dibatalkan.',
          cancelled: true,
        );
      }

      await _ensureInitialized();

      if (_authGeneration != generation) {
        throw const GoogleSignInFailure(
          'Masuk dengan Google dibatalkan.',
          cancelled: true,
        );
      }

      if (_needsCredentialClear || _inFlightNativeSignOut == null) {
        try {
          await _startNativeSignOut().timeout(signOutTimeout);
        } on TimeoutException {
          throw const GoogleSignInFailure(
            'Pembersihan sesi Google terlalu lama. Coba lagi beberapa saat lagi.',
          );
        } catch (_) {
          // Best-effort: abaikan error non-timeout (mis. MissingPluginException).
        }
      }

      if (_authGeneration != generation) {
        throw const GoogleSignInFailure(
          'Masuk dengan Google dibatalkan.',
          cancelled: true,
        );
      }

      late final Future<GoogleSignInAccount> authFuture;
      authFuture = _client.authenticate().whenComplete(() {
        if (identical(_inFlightAuthenticate, authFuture)) {
          _inFlightAuthenticate = null;
        }
      });
      _inFlightAuthenticate = authFuture;
      final account = await authFuture;
      if (_authGeneration != generation) {
        throw const GoogleSignInFailure(
          'Masuk dengan Google dibatalkan.',
          cancelled: true,
        );
      }

      final token = account.authentication.idToken;
      if (token == null || token.isEmpty) {
        throw const GoogleSignInFailure(
          'Google tidak mengirim token masuk. Coba lagi.',
        );
      }
      return token;
    } on GoogleSignInFailure {
      rethrow;
    } on GoogleSignInException catch (error) {
      throw _mapGoogleException(error);
    } on TimeoutException {
      throw const GoogleSignInFailure(
        'Proses masuk dengan Google terlalu lama. Coba lagi beberapa saat lagi.',
      );
    } on PlatformException {
      throw const GoogleSignInFailure(
        'Layanan masuk Google tidak tersedia saat ini. Coba lagi beberapa saat lagi.',
      );
    } catch (_) {
      throw const GoogleSignInFailure(
        'Gagal masuk dengan Google. Coba lagi beberapa saat lagi.',
      );
    }
  }

  GoogleSignInFailure _mapGoogleException(GoogleSignInException error) {
    switch (error.code) {
      case GoogleSignInExceptionCode.canceled:
        return const GoogleSignInFailure(
          'Masuk dengan Google dibatalkan.',
          cancelled: true,
        );
      case GoogleSignInExceptionCode.clientConfigurationError:
      case GoogleSignInExceptionCode.providerConfigurationError:
        return const GoogleSignInFailure(_unavailableMessage);
      case GoogleSignInExceptionCode.interrupted:
        return const GoogleSignInFailure(
          'Proses masuk dengan Google terputus. Coba lagi.',
        );
      case GoogleSignInExceptionCode.uiUnavailable:
        return const GoogleSignInFailure(
          'Layar masuk Google belum siap. Coba lagi sebentar.',
        );
      case GoogleSignInExceptionCode.userMismatch:
        return const GoogleSignInFailure(
          'Akun Google tidak cocok dengan sesi sebelumnya. Coba pilih akun lagi.',
        );
      case GoogleSignInExceptionCode.unknownError:
        final desc = (error.description ?? '').toLowerCase();
        if (desc.contains('28444') ||
            desc.contains('developer console') ||
            desc.contains('developer_error') ||
            desc.contains('misconfigured') ||
            desc.contains('sha-1') ||
            desc.contains('sha1')) {
          return const GoogleSignInFailure(_unavailableMessage);
        }
        if (desc.contains('no credential') || desc.contains('nocredential')) {
          return const GoogleSignInFailure(
            'Google belum menyediakan kredensial untuk masuk. Coba pilih akun lagi.',
          );
        }
        if (desc.contains('reauth') ||
            desc.contains('temporarily blocked') ||
            desc.contains('too many') ||
            desc.contains('cooldown') ||
            desc.contains('[16]')) {
          return const GoogleSignInFailure(
            'Sesi Google perlu dimuat ulang. Tunggu sebentar lalu coba masuk lagi.',
          );
        }
        if (desc.contains('network') ||
            desc.contains('internet') ||
            desc.contains('connection') ||
            desc.contains('timeout') ||
            desc.contains('offline') ||
            desc.contains('unable to resolve') ||
            desc.contains('socket')) {
          return const GoogleSignInFailure(
            'Gagal terhubung ke Google. Periksa koneksi internet lalu coba lagi.',
          );
        }
        return const GoogleSignInFailure(
          'Gagal masuk dengan Google. Coba lagi beberapa saat lagi.',
        );
    }
  }
}
