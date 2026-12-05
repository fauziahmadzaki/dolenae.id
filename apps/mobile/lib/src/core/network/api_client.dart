import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'package:dolenae_mobile/src/core/config/app_config.dart';
import 'package:dolenae_mobile/src/core/error/app_failure.dart';
import 'package:dolenae_mobile/src/core/network/http_client_factory_stub.dart'
    if (dart.library.io) 'package:dolenae_mobile/src/core/network/http_client_factory_io.dart'
    as http_factory;

/// API error with a message that is ready to show to the user.
class ApiException implements Exception {
  const ApiException(this.message, {this.statusCode, this.code});

  final String message;
  final int? statusCode;
  final String? code;

  bool get isUnauthorized => statusCode == 401;

  /// Converts the transport error into a domain failure.
  AppFailure toFailure() {
    if (isUnauthorized) return AuthFailure(message, code: code);
    return NetworkFailure(message, code: code);
  }

  @override
  String toString() => message;
}

class _ManagedHttpClient {
  _ManagedHttpClient(this.client, {required this.owned});

  final http.Client client;
  final bool owned;
  int inFlight = 0;
  bool retired = false;
  bool _closed = false;

  void retain() => inFlight++;

  void release() {
    if (inFlight > 0) inFlight--;
    _closeIfNeeded();
  }

  void retire() {
    if (retired) return;
    retired = true;
    _closeIfNeeded();
  }

  void _closeIfNeeded() {
    if (!_closed && retired && inFlight == 0 && owned) {
      _closed = true;
      client.close();
    }
  }
}

/// Klien HTTP tipis untuk API Dolenae (`/api`).
class ApiClient {
  ApiClient({
    http.Client? httpClient,
    http.Client Function()? clientFactory,
    String? baseUrl,
    Duration? transportAbortGrace,
    Duration? connectionTimeout,
  }) : _ownsHttpClient = httpClient == null,
       _clientFactory =
           clientFactory ??
           (() => http_factory.createDefaultHttpClient(
             connectionTimeout: connectionTimeout ?? _timeout,
           )),
       _managed = _ManagedHttpClient(
         httpClient ??
             (clientFactory?.call() ??
                 http_factory.createDefaultHttpClient(
                   connectionTimeout: connectionTimeout ?? _timeout,
                 )),
         owned: httpClient == null,
       ),
       baseUrl = baseUrl ?? AppConfig.apiBaseUrl,
       _transportAbortGrace =
           transportAbortGrace ?? const Duration(seconds: 15);

  static const _timeout = Duration(seconds: 15);

  final bool _ownsHttpClient;
  final http.Client Function() _clientFactory;
  _ManagedHttpClient _managed;
  final String baseUrl;
  final Duration _transportAbortGrace;

  String? _token;
  int _authEpoch = 0;

  /// Token Bearer untuk request terautentikasi.
  String? get token => _token;

  set token(String? value) {
    if (_token != value) {
      _token = value;
      _authEpoch++;
    }
  }

  /// Memutus sesi aktif secara eksplisit: mengosongkan token, menaikkan
  /// epoch autentikasi (termasuk dari sesi tamu), dan mereset pool koneksi.
  void invalidateSession() {
    _token = null;
    _authEpoch++;
    resetConnections();
  }

  /// Menukar pool koneksi HTTP internal secara atomik dan hanya menutup
  /// klien lama setelah seluruh request aktif pada klien tersebut selesai.
  void resetConnections() {
    if (!_ownsHttpClient) return;
    final previous = _managed;
    _managed = _ManagedHttpClient(_clientFactory(), owned: true);
    previous.retire();
  }

  Future<Map<String, dynamic>> get(
    String path, {
    Map<String, String>? query,
    Duration? timeout,
    String? bearerToken,
    bool? retryOnTransientFailure,
  }) {
    final headers = _headers(bearerToken: bearerToken);
    return _send(
      'GET',
      _uri(path, query),
      headers: headers,
      timeout: timeout,
      retryOnTransientFailure: retryOnTransientFailure ?? _ownsHttpClient,
    );
  }

  Future<Map<String, dynamic>> post(
    String path, {
    Object? body,
    Duration? timeout,
    String? bearerToken,
    bool retryOnTransientFailure = false,
  }) async {
    final res = await postWithStatus(
      path,
      body: body,
      timeout: timeout,
      bearerToken: bearerToken,
      retryOnTransientFailure: retryOnTransientFailure,
    );
    return res.body;
  }

  Future<({int statusCode, Map<String, dynamic> body})> postWithStatus(
    String path, {
    Object? body,
    Duration? timeout,
    String? bearerToken,
    bool retryOnTransientFailure = false,
  }) {
    final headers = _headers(bearerToken: bearerToken);
    return _sendWithStatus(
      'POST',
      _uri(path),
      headers: headers,
      body: body,
      timeout: timeout,
      retryOnTransientFailure: retryOnTransientFailure,
    );
  }

  Future<Map<String, dynamic>> put(
    String path, {
    Object? body,
    Duration? timeout,
    String? bearerToken,
  }) async {
    final res = await putWithStatus(
      path,
      body: body,
      timeout: timeout,
      bearerToken: bearerToken,
    );
    return res.body;
  }

  Future<({int statusCode, Map<String, dynamic> body})> putWithStatus(
    String path, {
    Object? body,
    Duration? timeout,
    String? bearerToken,
  }) {
    final headers = _headers(bearerToken: bearerToken);
    return _sendWithStatus(
      'PUT',
      _uri(path),
      headers: headers,
      body: body,
      timeout: timeout,
    );
  }

  Future<Map<String, dynamic>> patch(
    String path, {
    Object? body,
    Duration? timeout,
    String? bearerToken,
  }) {
    final headers = _headers(bearerToken: bearerToken);
    return _send(
      'PATCH',
      _uri(path),
      headers: headers,
      body: body,
      timeout: timeout,
    );
  }

  Future<Map<String, dynamic>> delete(
    String path, {
    Duration? timeout,
    String? bearerToken,
  }) {
    final headers = _headers(bearerToken: bearerToken);
    return _send(
      'DELETE',
      _uri(path),
      headers: headers,
      timeout: timeout,
    );
  }

  Map<String, String> _headers({String? bearerToken}) {
    final activeToken = bearerToken ?? token;
    return {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      if (activeToken != null && activeToken.isNotEmpty)
        'Authorization': 'Bearer $activeToken',
    };
  }

  Uri _uri(String path, [Map<String, String>? query]) {
    final uri = Uri.parse('$baseUrl$path');
    return query == null || query.isEmpty
        ? uri
        : uri.replace(queryParameters: query);
  }

  Future<Map<String, dynamic>> _send(
    String method,
    Uri uri, {
    required Map<String, String> headers,
    Object? body,
    Duration? timeout,
    bool retryOnTransientFailure = false,
  }) async {
    final res = await _sendWithStatus(
      method,
      uri,
      headers: headers,
      body: body,
      timeout: timeout,
      retryOnTransientFailure: retryOnTransientFailure,
    );
    return res.body;
  }

  Future<({int statusCode, Map<String, dynamic> body})> _sendWithStatus(
    String method,
    Uri uri, {
    required Map<String, String> headers,
    Object? body,
    Duration? timeout,
    bool retryOnTransientFailure = false,
  }) async {
    final expectedAuthEpoch = _authEpoch;
    final encodedBody = body == null ? null : jsonEncode(body);
    late http.Response response;
    var attempt = 0;
    while (true) {
      attempt++;
      final managed = _managed;
      managed.retain();
      final abortCompleter = Completer<void>();
      final req = http.AbortableRequest(
        method,
        uri,
        abortTrigger: abortCompleter.future,
      )..headers.addAll(headers);
      if (encodedBody != null) {
        req.body = encodedBody;
      }

      var leaseReleased = false;
      Timer? abortTimer;
      void releaseLeaseOnce() {
        if (leaseReleased) return;
        leaseReleased = true;
        managed.release();
      }

      void onTransportSettled() {
        abortTimer?.cancel();
        abortTimer = null;
        releaseLeaseOnce();
      }

      final Future<http.Response> transportFuture;
      try {
        transportFuture = managed.client
            .send(req)
            .then(http.Response.fromStream);
      } catch (_) {
        onTransportSettled();
        throw const ApiException(
          'Tidak dapat terhubung ke server. Periksa koneksi internet.',
        );
      }
      unawaited(
        transportFuture.then<void>(
          (_) => onTransportSettled(),
          onError: (_, _) => onTransportSettled(),
        ),
      );

      try {
        response = await transportFuture.timeout(timeout ?? _timeout);
        break;
      } on TimeoutException {
        if (!leaseReleased) {
          abortTimer = Timer(_transportAbortGrace, () {
            abortTimer = null;
            if (!abortCompleter.isCompleted) {
              abortCompleter.complete();
            }
            scheduleMicrotask(releaseLeaseOnce);
          });
        }
        throw const ApiException(
          'Koneksi ke server terlalu lama. Periksa jaringan lalu coba lagi.',
        );
      } on http.ClientException {
        if (retryOnTransientFailure &&
            attempt == 1 &&
            _authEpoch == expectedAuthEpoch) {
          resetConnections();
          await Future<void>.delayed(const Duration(milliseconds: 100));
          if (_authEpoch != expectedAuthEpoch) {
            throw const ApiException('Sesi telah berubah. Silakan coba lagi.');
          }
          continue;
        }
        throw const ApiException(
          'Tidak dapat terhubung ke server. Periksa koneksi internet.',
        );
      } catch (_) {
        throw const ApiException(
          'Tidak dapat terhubung ke server. Periksa koneksi internet.',
        );
      }
    }

    final decoded = _decode(response);
    final success = decoded['success'] == true;
    if (response.statusCode >= 200 && response.statusCode < 300 && success) {
      return (statusCode: response.statusCode, body: decoded);
    }

    final error = decoded['error'];
    final map = error is Map ? error.cast<String, dynamic>() : const {};
    throw ApiException(
      map['message'] as String? ?? 'Permintaan gagal (${response.statusCode}).',
      statusCode: response.statusCode,
      code: map['code'] as String?,
    );
  }

  Map<String, dynamic> _decode(http.Response response) {
    if (response.body.isEmpty) return const {};
    try {
      final decoded = jsonDecode(utf8.decode(response.bodyBytes));
      return decoded is Map ? decoded.cast<String, dynamic>() : const {};
    } catch (_) {
      return const {};
    }
  }
}
