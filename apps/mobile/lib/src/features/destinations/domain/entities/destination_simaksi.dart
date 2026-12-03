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

  static final RegExp _controlWhitespaceOrBackslash = RegExp(
    r'[\s\u0000-\u001f\u007f\\]',
  );
  static final RegExp _ipv4Literal = RegExp(r'^\d{1,3}(?:\.\d{1,3}){3}$');
  static final RegExp _numericOrHexPart = RegExp(
    r'^(?:\d+|0x[0-9a-f]+)$',
    caseSensitive: false,
  );
  static final RegExp _strictPort = RegExp(r'^[1-9]\d{0,4}$');
  static final RegExp _rawAsciiHost = RegExp(r'^[A-Za-z0-9.-]+$');
  static final RegExp _asciiLdhLabel = RegExp(
    r'^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$',
  );

  static String? _parseCanonicalHost(String? raw) {
    if (raw == null || raw.isEmpty || raw.length > 500) return null;
    if (raw != raw.trim()) return null;
    if (!raw.startsWith('https://')) return null;
    if (_controlWhitespaceOrBackslash.hasMatch(raw)) return null;

    final afterScheme = raw.substring('https://'.length);
    final delimIdx = afterScheme.indexOf(RegExp(r'[/?#]'));
    final authority = delimIdx == -1
        ? afterScheme
        : afterScheme.substring(0, delimIdx);
    if (authority.isEmpty || authority.contains('@')) return null;
    if (authority.startsWith('[') || authority.contains(']')) return null;

    final colonIdx = authority.indexOf(':');
    if (colonIdx != -1) {
      if (authority.indexOf(':', colonIdx + 1) != -1) return null;
      final portStr = authority.substring(colonIdx + 1);
      if (!_strictPort.hasMatch(portStr)) return null;
      final port = int.tryParse(portStr);
      if (port == null || port < 1 || port > 65535) return null;
    }

    final originalHost = (colonIdx == -1
            ? authority
            : authority.substring(0, colonIdx))
        .replaceFirst(RegExp(r'\.+$'), '');
    if (originalHost.isEmpty || !_rawAsciiHost.hasMatch(originalHost)) {
      return null;
    }

    final rawHost = originalHost.toLowerCase();
    if (rawHost.length > 253) return null;

    final rawParts = rawHost.split('.');
    if (rawParts.length < 2) return null;
    if (!rawParts.every((part) => _asciiLdhLabel.hasMatch(part))) return null;
    if (rawParts.every((part) => _numericOrHexPart.hasMatch(part))) return null;

    if (rawHost == 'localhost' ||
        rawHost.endsWith('.localhost') ||
        rawHost.endsWith('.local') ||
        rawHost.endsWith('.internal')) {
      return null;
    }
    if (_ipv4Literal.hasMatch(rawHost)) return null;

    final Uri? parsed = Uri.tryParse(raw);
    if (parsed == null || parsed.scheme != 'https') return null;
    if (parsed.userInfo.isNotEmpty) return null;

    final parsedHost = parsed.host
        .toLowerCase()
        .replaceFirst(RegExp(r'\.+$'), '');
    if (parsedHost != rawHost) return null;

    return rawHost;
  }

  /// Validasi ketat URL HTTPS publik untuk redirect portal resmi SIMAKSI.
  static bool isSafePublicHttpsUrl(String? raw) {
    return _parseCanonicalHost(raw) != null;
  }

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

  String? get safeHost => _parseCanonicalHost(url);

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
