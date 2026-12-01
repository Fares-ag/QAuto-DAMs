// lib/services/file_download.dart

// Conditional wrapper to select the platform implementation of [FileDownload].
// Web triggers a browser download; mobile/desktop opens the share sheet.
export 'file_download_web.dart' if (dart.library.io) 'file_download_io.dart';
