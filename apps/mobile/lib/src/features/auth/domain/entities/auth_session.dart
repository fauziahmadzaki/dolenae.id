/// Authenticated user, mirroring `AuthUser` from the API.
class AuthUser {
  const AuthUser({
    required this.id,
    required this.name,
    required this.email,
    required this.role,
    this.provider,
    this.avatarUrl,
    this.phone,
    this.city,
    this.bio,
    this.emailVerifiedAt,
    this.createdAt,
  });

  final String id;
  final String name;
  final String email;
  final String role;
  final String? provider;
  final String? avatarUrl;
  final String? phone;
  final String? city;
  final String? bio;

  /// Waktu email diverifikasi; `null` selama belum diverifikasi.
  final DateTime? emailVerifiedAt;

  /// Waktu akun dibuat di server.
  final DateTime? createdAt;

  bool get isEmailVerified => emailVerifiedAt != null;

  bool get isGoogleAccount => provider == 'google';

  String get authMethodLabel => switch (provider) {
    'google' => 'Google',
    'local' => 'Email & kata sandi',
    _ => 'Tidak diketahui',
  };

  String? get memberSinceLabel {
    final local = createdAt?.toLocal();
    if (local == null) return null;
    const months = <String>[
      'Januari',
      'Februari',
      'Maret',
      'April',
      'Mei',
      'Juni',
      'Juli',
      'Agustus',
      'September',
      'Oktober',
      'November',
      'Desember',
    ];
    return '${months[local.month - 1]} ${local.year}';
  }

  String get roleLabel {
    switch (role) {
      case 'admin':
        return 'Admin';
      case 'merchant':
        return 'Merchant';
      default:
        return 'Wisatawan';
    }
  }

  String get initials {
    final parts = name.trim().split(RegExp(r'\s+'));
    if (parts.isEmpty || parts.first.isEmpty) return 'D';
    final first = parts.first[0];
    final last = parts.length > 1 ? parts.last[0] : '';
    return '$first$last'.toUpperCase();
  }
}

/// Login session: access token plus user profile.
class AuthSession {
  const AuthSession({required this.token, required this.user});

  final String token;
  final AuthUser user;
}
