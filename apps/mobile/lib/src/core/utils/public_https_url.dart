final RegExp _controlWhitespaceOrBackslash = RegExp(
  r'[\s\u0000-\u001f\u007f\\]',
);
final RegExp _ipv4Literal = RegExp(r'^\d{1,3}(?:\.\d{1,3}){3}$');
final RegExp _numericOrHexPart = RegExp(
  r'^(?:\d+|0x[0-9a-f]+)$',
  caseSensitive: false,
);
final RegExp _strictPort = RegExp(r'^[1-9]\d{0,4}$');
final RegExp _rawAsciiHost = RegExp(r'^[A-Za-z0-9.-]+$');
final RegExp _asciiLdhLabel = RegExp(
  r'^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$',
);
final RegExp _googlePlaceIdPattern = RegExp(r'^[A-Za-z0-9_-]{10,255}$');

/// Mengembalikan host ASCII kanonik jika [raw] adalah URL `https://` publik
/// yang sah (tanpa userinfo, localhost, IP privat/loopback/link-local, atau IPv6).
String? parseCanonicalPublicHttpsHost(String? raw) {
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

/// Validasi ketat URL `https://` publik tanpa SSRF/phishing vector.
bool isSafePublicHttpsUrl(String? raw) =>
    parseCanonicalPublicHttpsHost(raw) != null;

/// Mengembalikan [Uri] hanya jika [raw] (setelah trim) lolos [isSafePublicHttpsUrl].
Uri? tryParsePublicHttpsUri(String? raw) {
  if (raw == null) return null;
  final trimmed = raw.trim();
  if (!isSafePublicHttpsUrl(trimmed)) return null;
  return Uri.tryParse(trimmed);
}

/// Menurunkan URL redirect resmi Google Maps dari [googlePlaceId] saat runtime.
Uri? buildGoogleMapsPlaceUri(String? googlePlaceId) {
  if (googlePlaceId == null) return null;
  final trimmed = googlePlaceId.trim();
  if (!_googlePlaceIdPattern.hasMatch(trimmed)) return null;
  return Uri.parse(
    'https://www.google.com/maps/place/?q=place_id:${Uri.encodeComponent(trimmed)}',
  );
}
