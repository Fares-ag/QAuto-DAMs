import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_cache_manager/flutter_cache_manager.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../services/firebase_services.dart';
import '../services/image_upload_service.dart';
import '../theme/app_theme.dart';

// Shared cache manager for images
final _imageCacheManager = CacheManager(
  Config(
    'item_images',
    stalePeriod: const Duration(days: 7),
    maxNrOfCacheObjects: 200,
  ),
);

class ImageUploadWidget extends StatefulWidget {
  const ImageUploadWidget({
    super.key,
    required this.itemId,
    this.currentImageUrl,
    this.onImageUploaded,
    this.readOnly = false,
  });

  final String itemId;
  final String? currentImageUrl;
  final ValueChanged<String>? onImageUploaded;

  /// Shows the photo without the upload buttons, for accounts that may not
  /// change the item.
  final bool readOnly;

  @override
  State<ImageUploadWidget> createState() => _ImageUploadWidgetState();
}

class _ImageUploadWidgetState extends State<ImageUploadWidget> {
  final ImagePicker _picker = ImagePicker();
  bool _isUploading = false;

  Future<void> _pickAndUploadImage({bool fromCamera = false}) async {
    try {
      final XFile? image = await _picker.pickImage(
        source: fromCamera ? ImageSource.camera : ImageSource.gallery,
        maxWidth: 1024,
        maxHeight: 1024,
        imageQuality: 85,
      );

      if (image == null) return;

      if (!mounted) return;
      setState(() => _isUploading = true);

      // Read bytes instead of a dart:io File so this also works on web.
      final bytes = await image.readAsBytes();
      final uploadService = ImageUploadService();
      final downloadUrl = await uploadService.uploadItemImage(
        widget.itemId,
        bytes,
        contentType: ImageUploadService.contentTypeFor(
          mimeType: image.mimeType,
          fileName: image.name,
        ),
      );

      if (!mounted) return;
      if (widget.itemId != 'temp') {
        final catalog = context.read<CatalogService>();
        await catalog.updateItem(widget.itemId, {
          'thumbnailUrl': downloadUrl,
        });
      }

      if (widget.onImageUploaded != null) {
        widget.onImageUploaded!(downloadUrl);
      }

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Image uploaded successfully')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error uploading image: $e')),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _isUploading = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final url = widget.currentImageUrl;
    final hasImage = url != null && url.isNotEmpty;
    return Column(
      children: [
        ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 320),
          child: AspectRatio(
            aspectRatio: 4 / 3,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(22),
              child: ColoredBox(
                color: AppTheme.secondaryContainer,
                child: hasImage
                    ? CachedNetworkImage(
                        imageUrl: url,
                        fit: BoxFit.cover,
                        cacheManager: _imageCacheManager,
                        httpHeaders: const {
                          'Cache-Control': 'max-age=86400',
                        },
                        placeholder: (context, url) => const Center(
                          child: SizedBox(
                            width: 22,
                            height: 22,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          ),
                        ),
                        errorWidget: (context, url, error) => const Icon(
                          Icons.broken_image_outlined,
                          size: 40,
                          color: AppTheme.lightTextTertiary,
                        ),
                        fadeInDuration: const Duration(milliseconds: 200),
                        fadeOutDuration: const Duration(milliseconds: 100),
                      )
                    : const Icon(
                        Icons.image_outlined,
                        size: 48,
                        color: AppTheme.lightTextTertiary,
                      ),
              ),
            ),
          ),
        ),
        if (!widget.readOnly) const SizedBox(height: 16),
        if (!widget.readOnly)
          Wrap(
          alignment: WrapAlignment.center,
          spacing: 10,
          runSpacing: 10,
          children: [
            OutlinedButton.icon(
              onPressed: _isUploading
                  ? null
                  : () => _pickAndUploadImage(fromCamera: false),
              icon: const Icon(Icons.photo_library_outlined, size: 18),
              label: const Text('Gallery'),
            ),
            OutlinedButton.icon(
              onPressed: _isUploading
                  ? null
                  : () => _pickAndUploadImage(fromCamera: true),
              icon: const Icon(Icons.camera_alt_outlined, size: 18),
              label: const Text('Camera'),
            ),
          ],
        ),
        if (_isUploading) ...[
          const SizedBox(height: 14),
          ClipRRect(
            borderRadius: BorderRadius.circular(3),
            child: const LinearProgressIndicator(minHeight: 4),
          ),
          const SizedBox(height: 8),
          const Text(
            'Uploading image...',
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w600,
              color: AppTheme.lightTextSecondary,
            ),
          ),
        ],
      ],
    );
  }
}
