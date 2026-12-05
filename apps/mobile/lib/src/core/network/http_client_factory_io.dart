import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:http/io_client.dart';

/// Membuat `HttpClient` native dengan batas waktu pembukaan koneksi
/// (`connectionTimeout`) agar fase `openUrl()` tidak menggantung tanpa batas.
HttpClient createConfiguredHttpClient({required Duration connectionTimeout}) =>
    HttpClient()..connectionTimeout = connectionTimeout;

/// Membuat `IOClient` default yang membungkus `HttpClient` terkonfigurasi.
http.Client createDefaultHttpClient({required Duration connectionTimeout}) =>
    IOClient(createConfiguredHttpClient(connectionTimeout: connectionTimeout));
