import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dolenae_mobile/src/core/config/app_config.dart';
import 'package:dolenae_mobile/src/core/network/api_client.dart';
import 'package:dolenae_mobile/src/core/network/http_client_factory_io.dart'
    as http_factory_io;
import 'package:dolenae_mobile/src/features/auth/data/data_sources/auth_local_data_source.dart';
import 'package:dolenae_mobile/src/features/auth/data/data_sources/auth_remote_data_source.dart';
import 'package:dolenae_mobile/src/features/auth/data/data_sources/google_sign_in_source.dart';
import 'package:dolenae_mobile/src/features/auth/data/repositories/auth_repository_impl.dart';
import 'package:dolenae_mobile/src/features/auth/domain/entities/auth_session.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _baseUrl = 'http://test.local/api';

void main() {
  group('GoogleSignInSource', () {
    test('single-flight initialize, signOut pra-authenticate, dan reset saat gagal', () async {
      final client = _FakeGoogleSignIn();
      var initAttempts = 0;
      client.onInitialize = () async {
        initAttempts++;
        if (initAttempts == 1) {
          throw StateError('init sementara gagal');
        }
      };
      client.nextIdToken = 'google-token-1';

      final source = GoogleSignInSource(
        client: client,
        serverClientId: 'server-client-id',
      );

      await expectLater(source.idToken(), throwsA(isA<GoogleSignInFailure>()));
      expect(initAttempts, 1);

      final token1 = await source.idToken();
      final token2 = await source.idToken();
      expect(token1, 'google-token-1');
      expect(token2, 'google-token-1');
      expect(initAttempts, 2);
      expect(client.calls, [
        'initialize',
        'initialize',
        'signOut',
        'authenticate',
        'signOut',
        'authenticate',
      ]);
    });

    test('(1) initialize() hang timeout dan pulih pada percobaan berikutnya', () async {
      final client = _FakeGoogleSignIn();
      var initAttempts = 0;
      client.onInitialize = () async {
        initAttempts++;
        if (initAttempts == 1) {
          await Completer<void>().future;
        }
      };
      client.nextIdToken = 'recovered-token';

      final source = GoogleSignInSource(
        client: client,
        serverClientId: 'server-client-id',
        initTimeout: const Duration(milliseconds: 30),
      );

      await expectLater(source.idToken(), throwsA(isA<GoogleSignInFailure>()));
      expect(initAttempts, 1);

      final recovered = await source.idToken();
      expect(recovered, 'recovered-token');
      expect(initAttempts, 2);
    });

    test('(2) authenticate() hang diputus logout(), idToken() berikutnya menolak saat masih hang lalu sukses setelah selesai', () async {
      final client = _FakeGoogleSignIn();
      final authStarted = Completer<void>();
      final authRelease = Completer<void>();
      var authCalls = 0;
      client.onAuthenticate = () async {
        authCalls++;
        if (authCalls == 1) {
          if (!authStarted.isCompleted) authStarted.complete();
          await authRelease.future;
        }
      };
      client.nextIdToken = 'fresh-after-picker';

      final source = GoogleSignInSource(
        client: client,
        serverClientId: 'server-client-id',
      );

      final pendingAuth = source.idToken();
      await authStarted.future;

      // signOut dari logout tidak terblokir oleh authenticate() yang hang.
      await source.signOut(timeout: const Duration(milliseconds: 30));

      // Pemilih akun lama masih hang -> idToken() berikutnya wajib menolak tanpa authenticate() paralel.
      await expectLater(
        source.idToken(signOutTimeout: const Duration(milliseconds: 25)),
        throwsA(isA<GoogleSignInFailure>()),
      );
      expect(authCalls, 1);

      // Lepaskan authenticate() generasi lama -> harus ditolak sebagai cancelled, dan login baru sukses.
      authRelease.complete();
      await expectLater(
        pendingAuth,
        throwsA(
          isA<GoogleSignInFailure>().having((e) => e.cancelled, 'cancelled', isTrue),
        ),
      );
      expect(await source.idToken(), 'fresh-after-picker');
      expect(authCalls, 2);
    });

    test('(3) native signOut() hang tidak memblokir logout dan mencegah authenticate paralel', () async {
      final client = _FakeGoogleSignIn()..signOutCompleter = Completer<void>();
      final source = GoogleSignInSource(
        client: client,
        serverClientId: 'server-client-id',
      );

      // logout tetap selesai cepat dalam batas timeout.
      await source.signOut(timeout: const Duration(milliseconds: 25));

      // idToken berikutnya gagal bersih tanpa memanggil authenticate() paralel.
      await expectLater(
        source.idToken(signOutTimeout: const Duration(milliseconds: 25)),
        throwsA(isA<GoogleSignInFailure>()),
      );
      expect(client.calls.contains('authenticate'), isFalse);

      // Setelah pembersihan native selesai, login berikutnya berhasil.
      client.signOutCompleter!.complete();
      client.signOutCompleter = null;
      client.nextIdToken = 'token-after-cleanup';
      expect(await source.idToken(), 'token-after-cleanup');
    });

    test('(8) pemetaan error GoogleSignInException dan presedensi reauth di atas network', () async {
      final client = _FakeGoogleSignIn();
      final source = GoogleSignInSource(
        client: client,
        serverClientId: 'server-client-id',
      );

      Future<GoogleSignInFailure> capture(GoogleSignInException ex) async {
        client.authenticateError = ex;
        try {
          await source.idToken();
          fail('Harusnya melempar GoogleSignInFailure');
        } on GoogleSignInFailure catch (failure) {
          return failure;
        }
      }

      final canceled = await capture(
        const GoogleSignInException(
          code: GoogleSignInExceptionCode.canceled,
          description: 'User canceled',
        ),
      );
      expect(canceled.cancelled, isTrue);

      const expectedUnavailable =
          'Masuk dengan Google sedang tidak tersedia saat ini. '
          'Coba lagi nanti atau masuk dengan email.';

      final clientCfg = await capture(
        const GoogleSignInException(
          code: GoogleSignInExceptionCode.clientConfigurationError,
          description: 'config error',
        ),
      );
      expect(clientCfg.message, expectedUnavailable);

      final providerCfg = await capture(
        const GoogleSignInException(
          code: GoogleSignInExceptionCode.providerConfigurationError,
          description: 'provider config error',
        ),
      );
      expect(providerCfg.message, expectedUnavailable);

      final uiUnavailable = await capture(
        const GoogleSignInException(
          code: GoogleSignInExceptionCode.uiUnavailable,
          description: 'no activity',
        ),
      );
      expect(uiUnavailable.message, contains('Layar masuk Google belum siap'));

      final mismatch = await capture(
        const GoogleSignInException(
          code: GoogleSignInExceptionCode.userMismatch,
          description: 'mismatch',
        ),
      );
      expect(mismatch.message, contains('tidak cocok'));

      final netErr = await capture(
        const GoogleSignInException(
          code: GoogleSignInExceptionCode.unknownError,
          description: 'Network timeout while contacting Google',
        ),
      );
      expect(netErr.message, contains('Periksa koneksi internet'));

      final noCred = await capture(
        const GoogleSignInException(
          code: GoogleSignInExceptionCode.unknownError,
          description: 'NoCredentialException: no credentials available',
        ),
      );
      expect(
        noCred.message,
        'Google belum menyediakan kredensial untuk masuk. Coba pilih akun lagi.',
      );

      final dev28444 = await capture(
        const GoogleSignInException(
          code: GoogleSignInExceptionCode.unknownError,
          description: 'Developer console 28444 is not set up correctly',
        ),
      );
      expect(dev28444.message, expectedUnavailable);

      final unconfiguredSource = GoogleSignInSource(
        client: client,
        serverClientId: '',
        clientId: '',
      );
      late GoogleSignInFailure unconfiguredErr;
      try {
        await unconfiguredSource.idToken();
        fail('Harusnya melempar GoogleSignInFailure');
      } on GoogleSignInFailure catch (failure) {
        unconfiguredErr = failure;
      }
      expect(unconfiguredErr.message, expectedUnavailable);

      for (final msg in [
        clientCfg.message,
        providerCfg.message,
        dev28444.message,
        unconfiguredErr.message,
      ]) {
        final lower = msg.toLowerCase();
        expect(lower, isNot(contains('sha-1')));
        expect(lower, isNot(contains('google cloud')));
        expect(lower, isNot(contains('web client id')));
        expect(lower, isNot(contains('package')));
      }

      // Gabungan reauth + network harus diklasifikasikan sebagai reauth, bukan network.
      final combinedReauthNetwork = await capture(
        const GoogleSignInException(
          code: GoogleSignInExceptionCode.unknownError,
          description: '[16] Account reauth failed due to network timeout',
        ),
      );
      expect(
        combinedReauthNetwork.message,
        contains('Sesi Google perlu dimuat ulang'),
      );
    });

    test('AppConfig.googleServerClientId default memakai proyek dolenae (644010143576) dan diteruskan ke initialize()', () async {
      const expectedWebClientId =
          '644010143576-ela5f8ksudcfm8f25oejv18thc7cu2pl.apps.googleusercontent.com';
      expect(AppConfig.googleServerClientId, expectedWebClientId);

      final client = _FakeGoogleSignIn()..nextIdToken = 'tok-default';
      final source = GoogleSignInSource(client: client);
      final token = await source.idToken();

      expect(token, 'tok-default');
      expect(client.lastServerClientId, expectedWebClientId);
    });
  });

  group('Google login -> logout -> re-login & ApiClient ref-counted reset', () {
    test('alur lengkap Google sign-in, logout, lalu sign-in ulang berhasil', () async {
      final googleClient = _FakeGoogleSignIn()..nextIdToken = 'id-token-1';
      final local = _MemoryAuthLocal();
      final apiClient = _SpyApiClient(
        httpClient: MockClient((req) async {
          expect(req.url.path, '/api/auth/google');
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          return _jsonResponse({
            'success': true,
            'data': {
              'token': 'jwt-${body['idToken']}',
              'user': {
                'id': 'user-g1',
                'name': 'Google User',
                'email': 'guser@dolenae.id',
                'role': 'wisatawan',
              },
            },
          });
        }),
        baseUrl: _baseUrl,
      );
      final repo = AuthRepositoryImpl(
        AuthRemoteDataSource(apiClient),
        local,
        apiClient,
        GoogleSignInSource(
          client: googleClient,
          serverClientId: 'server-client-id',
        ),
      );

      final first = await repo.googleSignIn();
      expect(first.isSuccess, isTrue);
      expect(apiClient.token, 'jwt-id-token-1');

      final logout = await repo.logout();
      expect(logout.isSuccess, isTrue);
      expect(apiClient.resetCalls, 1);
      expect(apiClient.token, isNull);
      expect(local.session, isNull);
      expect(googleClient.signOutCount, greaterThanOrEqualTo(2));

      googleClient.nextIdToken = 'id-token-2';
      final second = await repo.googleSignIn();
      expect(second.isSuccess, isTrue);
      expect(apiClient.token, 'jwt-id-token-2');
      expect(local.session?.token, 'jwt-id-token-2');
    });

    for (final status in [401, 403, 404]) {
      test('(4) verify() $status paralel vs login baru yang dimulai saat _local.clear() tertahan tidak menghapus sesi baru', () async {
        final clearStarted = Completer<void>();
        final clearGate = Completer<void>();
        final googleClient = _FakeGoogleSignIn()..nextIdToken = 'id-token-fresh';
        final local = _MemoryAuthLocal(
          session: const AuthSession(
            token: 'jwt-expired',
            user: AuthUser(
              id: 'u1',
              name: 'Old',
              email: 'u1@dolenae.id',
              role: 'wisatawan',
            ),
          ),
          onClear: () async {
            if (!clearStarted.isCompleted) clearStarted.complete();
            await clearGate.future;
          },
        );
        final apiClient = ApiClient(
          httpClient: MockClient((req) async {
            if (req.url.path == '/api/auth/me') {
              return _jsonResponse(
                {
                  'success': false,
                  'error': {'code': 'UNAUTHORIZED', 'message': 'Invalid'},
                },
                status: status,
              );
            }
            return _jsonResponse({
              'success': true,
              'data': {
                'token': 'jwt-fresh',
                'user': {
                  'id': 'u2',
                  'name': 'Fresh',
                  'email': 'u2@dolenae.id',
                  'role': 'wisatawan',
                },
              },
            });
          }),
          baseUrl: _baseUrl,
        )..token = 'jwt-expired';

        final repo = AuthRepositoryImpl(
          AuthRemoteDataSource(apiClient),
          local,
          apiClient,
          GoogleSignInSource(
            client: googleClient,
            serverClientId: 'server-client-id',
          ),
        );

        final pendingVerify = repo.verify();
        await clearStarted.future;

        // Login baru dimulai saat _local.clear() pada verify() masih tertahan.
        final pendingLogin = repo.googleSignIn();
        await Future<void>.delayed(Duration.zero);

        clearGate.complete();
        final verifyRes = await pendingVerify;
        final loginRes = await pendingLogin;
        expect(verifyRes.isFailure, isTrue);
        expect(loginRes.isSuccess, isTrue);
        expect(local.session?.token, 'jwt-fresh');
        expect(apiClient.token, 'jwt-fresh');
      });
    }

    test('(5) ClientException ganda berturut-turut melempar ApiException koneksi', () async {
      var calls = 0;
      final client = _SpyApiClient(
        httpClient: MockClient((_) async {
          calls++;
          throw http.ClientException('Socket closed twice');
        }),
        baseUrl: _baseUrl,
      );
      final remote = AuthRemoteDataSource(client);

      await expectLater(
        remote.googleLogin(idToken: 'tok-double-fail'),
        throwsA(
          isA<ApiException>().having(
            (e) => e.message,
            'message',
            'Tidak dapat terhubung ke server. Periksa koneksi internet.',
          ),
        ),
      );
      expect(calls, 2);
      expect(client.resetCalls, 1);
    });

    test('(6) GET retry saat PATCH paralel memakai clientFactory tidak menutup client aktif sebelum PATCH selesai', () async {
      final createdClients = <_TrackingMockClient>[];
      final patchStarted = Completer<void>();
      final patchRelease = Completer<void>();
      var getAttempt = 0;

      final client = ApiClient(
        clientFactory: () {
          late final _TrackingMockClient tracked;
          tracked = _TrackingMockClient((req) async {
            if (req.method == 'PATCH') {
              if (!patchStarted.isCompleted) patchStarted.complete();
              await patchRelease.future;
              return _jsonResponse({'success': true, 'data': {'ok': true}});
            }
            getAttempt++;
            if (getAttempt == 1) {
              throw http.ClientException('Stale socket on first GET');
            }
            return _jsonResponse({
              'success': true,
              'data': {'items': []},
            });
          });
          createdClients.add(tracked);
          return tracked;
        },
        baseUrl: _baseUrl,
      );

      final pendingPatch = client.patch('/auth/me', body: {'name': 'Budi'});
      await patchStarted.future;

      final getRes = await client.get('/destinations');
      expect(getRes['success'], isTrue);
      expect(getAttempt, 2);
      expect(createdClients, hasLength(2));
      // Klien lama belum boleh ditutup selama PATCH masih in-flight.
      expect(createdClients[0].closed, isFalse);

      patchRelease.complete();
      final patchRes = await pendingPatch;
      expect(patchRes['success'], isTrue);
      expect(createdClients[0].closed, isTrue);
      expect(createdClients[1].closed, isFalse);
    });

    test('(7) logout() dari sesi tamu (token == null) melalui AuthRepositoryImpl di dalam jeda retry 100ms membatalkan retry POST /api/auth/google', () async {
      var googleCalls = 0;
      late final AuthRepositoryImpl repo;
      final local = _MemoryAuthLocal();
      final googleClient = _FakeGoogleSignIn()..nextIdToken = 'tok-guest';
      final client = ApiClient(
        clientFactory: () => _TrackingMockClient((req) async {
          googleCalls++;
          if (googleCalls == 1) {
            unawaited(
              Future<void>.delayed(
                const Duration(milliseconds: 20),
                () => repo.logout(),
              ),
            );
          }
          throw http.ClientException('Connection reset');
        }),
        baseUrl: _baseUrl,
      );
      repo = AuthRepositoryImpl(
        AuthRemoteDataSource(client),
        local,
        client,
        GoogleSignInSource(
          client: googleClient,
          serverClientId: 'server-client-id',
        ),
      );
      expect(client.token, isNull);

      final result = await repo.googleSignIn();
      expect(result.isFailure, isTrue);
      expect(googleCalls, 1);
      expect(local.session, isNull);
    });

    test('(9a) transport abortable macet selamanya + sibling sehat pada klien pensiun: hanya request macet dibatalkan dan klien ditutup tepat sekali setelah sibling selesai', () async {
      var abortedCount = 0;
      var closeCount = 0;
      final healthyStarted = Completer<void>();
      final healthyRelease = Completer<void>();
      late final _StreamingCloseClient firstClient;

      firstClient = _StreamingCloseClient(
        (request, _) async {
          if (request.url.path == '/api/slow') {
            final slowCompleter = Completer<http.StreamedResponse>();
            if (request is http.Abortable) {
              unawaited(
                request.abortTrigger?.then((_) {
                  abortedCount++;
                  if (!slowCompleter.isCompleted) {
                    slowCompleter.completeError(
                      http.RequestAbortedException(request.url),
                    );
                  }
                }),
              );
            }
            return slowCompleter.future;
          }
          if (!healthyStarted.isCompleted) healthyStarted.complete();
          await healthyRelease.future;
          final bytes = utf8.encode(
            jsonEncode({
              'success': true,
              'data': {'items': []},
            }),
          );
          return http.StreamedResponse(Stream.value(bytes), 200);
        },
        onClose: () => closeCount++,
      );

      var created = 0;
      final client = ApiClient(
        clientFactory: () {
          created++;
          if (created == 1) return firstClient;
          return _TrackingMockClient((_) async => _jsonResponse({'success': true, 'data': {}}));
        },
        baseUrl: _baseUrl,
        transportAbortGrace: const Duration(milliseconds: 50),
      );

      final slowFuture = client.get(
        '/slow',
        timeout: const Duration(milliseconds: 20),
        retryOnTransientFailure: false,
      );
      final healthyFuture = client.get('/healthy');
      await healthyStarted.future;

      await expectLater(slowFuture, throwsA(isA<ApiException>()));
      client.resetConnections();
      expect(closeCount, 0);

      // Tunggu melewati grace 50ms -> hanya /slow yang dibatalkan, sibling sehat tetap hidup.
      await Future<void>.delayed(const Duration(milliseconds: 80));
      expect(abortedCount, 1);
      expect(closeCount, 0);

      healthyRelease.complete();
      final healthyRes = await healthyFuture;
      expect(healthyRes['success'], isTrue);
      expect(closeCount, 1);
    });

    test('(9b) transport tunggal non-abortable macet selamanya pada klien pensiun menutup klien tepat sekali sesudah timeout + grace', () async {
      var closeCount = 0;
      final hungClient = _StreamingCloseClient(
        (_, _) => Completer<http.StreamedResponse>().future,
        onClose: () => closeCount++,
      );

      var created = 0;
      final client = ApiClient(
        clientFactory: () {
          created++;
          if (created == 1) return hungClient;
          return _TrackingMockClient((_) async => _jsonResponse({'success': true, 'data': {}}));
        },
        baseUrl: _baseUrl,
        transportAbortGrace: const Duration(milliseconds: 50),
      );

      await expectLater(
        client.get(
          '/hung-non-abortable',
          timeout: const Duration(milliseconds: 20),
          retryOnTransientFailure: false,
        ),
        throwsA(isA<ApiException>()),
      );
      client.resetConnections();
      expect(closeCount, 0);

      await Future<void>.delayed(const Duration(milliseconds: 80));
      expect(closeCount, 1);
    });

    test('(10) http_client_factory_io menyetel connectionTimeout dan ApiClient nyata menangani openUrl stall sambil tetap meluluskan sibling sehat', () async {
      final configured = http_factory_io.createConfiguredHttpClient(
        connectionTimeout: const Duration(milliseconds: 100),
      );
      expect(
        configured.connectionTimeout,
        const Duration(milliseconds: 100),
      );
      configured.close(force: true);

      final stallServer = await ServerSocket.bind(
        InternetAddress.loopbackIPv4,
        0,
      );
      final acceptedSockets = <Socket>[];
      final stallSub = stallServer.listen((socket) {
        // Terima TCP lalu tahan tanpa mengirim respons TLS handshake.
        acceptedSockets.add(socket);
      });

      final okServer = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      okServer.listen((HttpRequest req) async {
        req.response.statusCode = 200;
        req.response.headers.contentType = ContentType.json;
        req.response.write(
          jsonEncode({
            'success': true,
            'data': {'ok': true},
          }),
        );
        await req.response.close();
      });

      final client = ApiClient(
        baseUrl: '',
        connectionTimeout: const Duration(milliseconds: 100),
        transportAbortGrace: const Duration(milliseconds: 100),
      );

      try {
        final stallFuture = client.get(
          'https://127.0.0.1:${stallServer.port}/stall',
          timeout: const Duration(milliseconds: 150),
          retryOnTransientFailure: false,
        );
        final okFuture = client.get('http://127.0.0.1:${okServer.port}/ok');

        await expectLater(stallFuture, throwsA(isA<ApiException>()));
        final okRes = await okFuture;
        expect(okRes['success'], isTrue);
        expect((okRes['data'] as Map)['ok'], isTrue);

        // Pastikan pool tetap sehat untuk request berikutnya setelah stall.
        final afterStall = await client.get(
          'http://127.0.0.1:${okServer.port}/ok',
        );
        expect(afterStall['success'], isTrue);
      } finally {
        client.invalidateSession();
        await stallSub.cancel();
        for (final s in acceptedSockets) {
          s.destroy();
        }
        await stallServer.close();
        await okServer.close(force: true);
      }
    });

    test('(8) PATCH mengalami Dart timeout setelah resetConnections() tidak menutup client sebelum transport selesai', () async {
      final createdClients = <_TrackingMockClient>[];
      final patchTransportCompleter = Completer<http.Response>();

      final client = ApiClient(
        clientFactory: () {
          late final _TrackingMockClient tracked;
          tracked = _TrackingMockClient((req) {
            if (req.method == 'PATCH') {
              return patchTransportCompleter.future;
            }
            return Future.value(_jsonResponse({'success': true, 'data': {}}));
          });
          createdClients.add(tracked);
          return tracked;
        },
        baseUrl: _baseUrl,
      );

      final pendingPatch = client.patch(
        '/auth/me',
        body: {'name': 'Budi'},
        timeout: const Duration(milliseconds: 20),
      );

      await expectLater(pendingPatch, throwsA(isA<ApiException>()));

      // Pensiunkan klien lama saat transport PATCH masih menggantung.
      client.resetConnections();
      expect(createdClients, hasLength(2));
      expect(createdClients[0].closed, isFalse);

      // Setelah transport PATCH mentah benar-benar selesai, barulah klien lama ditutup.
      patchTransportCompleter.complete(
        _jsonResponse({'success': true, 'data': {'user': {}}}),
      );
      await Future<void>.delayed(Duration.zero);
      expect(createdClients[0].closed, isTrue);
      expect(createdClients[1].closed, isFalse);
    });
  });
}

class _TrackingMockClient extends MockClient {
  _TrackingMockClient(super.fn);

  bool closed = false;

  @override
  void close() {
    closed = true;
    super.close();
  }
}

class _StreamingCloseClient extends MockClient {
  _StreamingCloseClient(super.fn, {required this.onClose}) : super.streaming();

  final void Function() onClose;

  @override
  void close() {
    onClose();
    super.close();
  }
}

class _SpyApiClient extends ApiClient {
  _SpyApiClient({super.httpClient, super.baseUrl});

  int resetCalls = 0;

  @override
  void resetConnections() {
    resetCalls++;
    super.resetConnections();
  }
}

class _FakeGoogleSignIn extends Fake implements GoogleSignIn {
  final List<String> calls = [];
  Future<void> Function()? onInitialize;
  Future<void> Function()? onAuthenticate;
  GoogleSignInException? authenticateError;
  Completer<void>? signOutCompleter;
  String nextIdToken = 'fake-id-token';
  String? lastServerClientId;
  int signOutCount = 0;

  @override
  Future<void> initialize({
    String? clientId,
    String? serverClientId,
    String? nonce,
    String? hostedDomain,
  }) async {
    calls.add('initialize');
    lastServerClientId = serverClientId;
    if (onInitialize != null) {
      await onInitialize!();
    }
  }

  @override
  Future<void> signOut() async {
    calls.add('signOut');
    signOutCount++;
    if (signOutCompleter != null) {
      await signOutCompleter!.future;
    }
  }

  @override
  Future<GoogleSignInAccount> authenticate({
    List<String> scopeHint = const <String>[],
  }) async {
    calls.add('authenticate');
    if (onAuthenticate != null) {
      await onAuthenticate!();
    }
    final err = authenticateError;
    if (err != null) {
      authenticateError = null;
      throw err;
    }
    return _FakeGoogleAccount(nextIdToken);
  }
}

class _FakeGoogleAccount extends Fake implements GoogleSignInAccount {
  _FakeGoogleAccount(this._idToken);

  final String _idToken;

  @override
  GoogleSignInAuthentication get authentication =>
      GoogleSignInAuthentication(idToken: _idToken);
}

class _MemoryAuthLocal implements AuthLocalDataSource {
  _MemoryAuthLocal({this.session, this.onClear});

  AuthSession? session;
  final Future<void> Function()? onClear;

  @override
  Future<AuthSession?> read() async => session;

  @override
  Future<void> save(AuthSession value) async => session = value;

  @override
  Future<void> clear() async {
    if (onClear != null) await onClear!();
    session = null;
  }

  @override
  Future<String?> readRememberedEmail() async => null;

  @override
  Future<void> writeRememberedEmail(String? email) async {}

  @override
  Future<AvatarOverride> readAvatarOverride(String userId) async =>
      const AvatarOverride.followServer();

  @override
  Future<void> writeAvatarOverride(String userId, AvatarOverride override) async {}

  @override
  Future<void> clearAvatarOverride(String userId) async {}
}

http.Response _jsonResponse(Map<String, dynamic> body, {int status = 200}) {
  return http.Response.bytes(
    utf8.encode(jsonEncode(body)),
    status,
    headers: const {'content-type': 'application/json; charset=utf-8'},
  );
}
