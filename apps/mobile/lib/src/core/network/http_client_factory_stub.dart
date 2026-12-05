import 'package:http/http.dart' as http;

/// Membuat klien HTTP default untuk platform non-IO (web/stub).
http.Client createDefaultHttpClient({required Duration connectionTimeout}) =>
    http.Client();
