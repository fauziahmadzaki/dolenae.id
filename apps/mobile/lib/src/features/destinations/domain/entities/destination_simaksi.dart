import 'package:dolenae_mobile/src/core/utils/public_https_url.dart' as url_security;

/// Informasi resmi SIMAKSI / izin masuk destinasi alam (pure Dart).
class DestinationSimaksi {
  const DestinationSimaksi({
    this.required = false,
    this.url,
    this.provider,
    this.feeWeekday,
    this.feeWeekend,
    this.quotaInfo,
    this.requirements = const [],
    this.notes,
    this.verifiedAt,
  });

  final bool required;
  final String? url;
  final String? provider;
  final int? feeWeekday;
  final int? feeWeekend;
  final String? quotaInfo;
  final List<String> requirements;
  final String? notes;
  final String? verifiedAt;

  /// Validasi ketat URL HTTPS publik untuk redirect portal resmi SIMAKSI.
  static bool isSafePublicHttpsUrl(String? raw) =>
      url_security.isSafePublicHttpsUrl(raw);

  bool get hasInfo =>
      required ||
      (url != null && url!.trim().isNotEmpty) ||
      (provider != null && provider!.trim().isNotEmpty) ||
      feeWeekday != null ||
      feeWeekend != null ||
      (quotaInfo != null && quotaInfo!.trim().isNotEmpty) ||
      requirements.isNotEmpty ||
      (notes != null && notes!.trim().isNotEmpty);

  bool get hasSafeUrl => isSafePublicHttpsUrl(url);

  String? get safeHost => url_security.parseCanonicalPublicHttpsHost(url);

  int? get lowestFee {
    final w1 = feeWeekday;
    final w2 = feeWeekend;
    if (w1 == null) return w2;
    if (w2 == null) return w1;
    return w1 < w2 ? w1 : w2;
  }

  Map<String, dynamic> toJson() => {
    'required': required,
    'url': url,
    'provider': provider,
    'feeWeekday': feeWeekday,
    'feeWeekend': feeWeekend,
    'quotaInfo': quotaInfo,
    'requirements': requirements,
    'notes': notes,
    'verifiedAt': verifiedAt,
  };

  static DestinationSimaksi? fromJson(Object? raw) {
    if (raw is! Map) return null;

    String? cleanText(Object? value) {
      if (value is! String) return null;
      final trimmed = value.trim();
      return trimmed.isEmpty ? null : trimmed;
    }

    int? cleanFee(Object? value) {
      if (value is int) return value >= 0 ? value : null;
      if (value is num && value.isFinite && value >= 0) {
        return value.toInt();
      }
      return null;
    }

    final reqList = <String>[];
    final rawReqs = raw['requirements'];
    if (rawReqs is List) {
      for (final item in rawReqs) {
        if (item is String && item.trim().isNotEmpty) {
          reqList.add(item.trim());
        }
      }
    }

    return DestinationSimaksi(
      required: raw['required'] is bool ? raw['required'] as bool : false,
      url: cleanText(raw['url']),
      provider: cleanText(raw['provider']),
      feeWeekday: cleanFee(raw['feeWeekday']),
      feeWeekend: cleanFee(raw['feeWeekend']),
      quotaInfo: cleanText(raw['quotaInfo']),
      requirements: List.unmodifiable(reqList),
      notes: cleanText(raw['notes']),
      verifiedAt: cleanText(raw['verifiedAt']),
    );
  }
}
