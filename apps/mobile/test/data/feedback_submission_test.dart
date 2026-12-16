import 'dart:convert';

import 'package:dolenae_mobile/src/core/network/api_client.dart';
import 'package:dolenae_mobile/src/features/settings/data/repositories/settings_repository_impl.dart';
import 'package:dolenae_mobile/src/features/settings/domain/entities/feedback.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  const draft = FeedbackDraft(
    category: FeedbackCategory.saran,
    subject: '  Peta offline  ',
    message: '  Mohon tambahkan peta offline.  ',
  );

  test(
    'masukan dikirim ke testimoni, tanpa email atau rating kosong',
    () async {
      final repository = SettingsRepositoryImpl(
        api: ApiClient(
          baseUrl: 'https://example.test/api',
          httpClient: MockClient((request) async {
            expect(request.method, 'POST');
            expect(request.url.path, '/api/testimonials');
            expect(jsonDecode(request.body), {
              'name': 'Pengguna Dolenae',
              'category': 'Saran',
              'message': 'Peta offline\n\nMohon tambahkan peta offline.',
            });
            return http.Response('{"success":true}', 201);
          }),
        ),
      );

      expect(
        (await repository.submitFeedback(
          draft,
          name: 'Pengguna Dolenae',
        )).isSuccess,
        isTrue,
      );
    },
  );

  test('penolakan server bukan sukses dan POST tidak diulang', () async {
    var requests = 0;
    final repository = SettingsRepositoryImpl(
      api: ApiClient(
        baseUrl: 'https://example.test/api',
        httpClient: MockClient((request) async {
          requests++;
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          expect(body['email'], 'user@example.test');
          expect(body['rating'], 4);
          return http.Response(
            '{"success":false,"error":{"message":"Coba lagi nanti."}}',
            503,
          );
        }),
      ),
    );

    final result = await repository.submitFeedback(
      draft.copyWith(rating: 4),
      name: 'Pengguna Dolenae',
      email: 'user@example.test',
    );
    expect(result.failureOrNull?.message, 'Coba lagi nanti.');
    expect(requests, 1);
  });
}
