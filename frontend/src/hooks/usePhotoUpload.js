/**
 * =============================================================================
 * usePhotoUpload Hook
 * =============================================================================
 * 
 * Provides robust, accessible client-side photo processing for medical triage:
 * 1. MIME type validation (image/jpeg, image/png, image/webp)
 * 2. Size boundary check (max 5 MB)
 * 3. Client-side EXIF & GPS stripping via HTML5 Canvas drawImage
 * 4. Automatic scale down to max 1600px preserving natural aspect ratio
 * 5. Memory-safe object URL management & cleanup
 * =============================================================================
 */

import { useState, useCallback, useEffect } from 'react';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_DIMENSION_PX = 1600;

export function usePhotoUpload() {
  const [photo, setPhoto] = useState(null); // { file, previewUrl, name, sizeFormatted, dimensions }
  const [error, setError] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);

  // Clean up object URLs on change or unmount
  useEffect(() => {
    return () => {
      if (photo?.previewUrl) {
        URL.revokeObjectURL(photo.previewUrl);
      }
    };
  }, [photo?.previewUrl]);

  const stripExifAndCompress = useCallback((rawFile) => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(rawFile);

      img.onload = () => {
        URL.revokeObjectURL(objectUrl);

        let { width, height } = img;

        // Calculate scaling preserving aspect ratio
        if (width > MAX_DIMENSION_PX || height > MAX_DIMENSION_PX) {
          if (width > height) {
            height = Math.round((height * MAX_DIMENSION_PX) / width);
            width = MAX_DIMENSION_PX;
          } else {
            width = Math.round((width * MAX_DIMENSION_PX) / height);
            height = MAX_DIMENSION_PX;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        // Drawing into canvas completely drops all EXIF and GPS tags
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('Could not process the image on your device. Please try another photo.'));
              return;
            }

            const cleanFile = new File([blob], rawFile.name.replace(/\.[^/.]+$/, '.jpg'), {
              type: 'image/jpeg',
              lastModified: Date.now()
            });

            const previewUrl = URL.createObjectURL(cleanFile);
            const sizeInKb = (cleanFile.size / 1024).toFixed(0);
            const sizeFormatted = sizeInKb > 1024 ? `${(sizeInKb / 1024).toFixed(1)} MB` : `${sizeInKb} KB`;

            resolve({
              file: cleanFile,
              previewUrl,
              name: rawFile.name,
              sizeFormatted,
              width,
              height,
              aspectRatio: (width / height).toFixed(2)
            });
          },
          'image/jpeg',
          0.88
        );
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Unable to read this image file. Please ensure it is a valid photo.'));
      };

      img.src = objectUrl;
    });
  }, []);

  const handleSelectFile = useCallback(async (file) => {
    setError(null);
    if (!file) return;

    // Validate MIME type
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('Please upload a standard image file (JPG, PNG, or WEBP). Other formats are not supported.');
      return;
    }

    // Validate size limit (5 MB)
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setError(`Photo size is ${(file.size / (1024 * 1024)).toFixed(1)} MB. Please choose a photo smaller than 5 MB.`);
      return;
    }

    setIsProcessing(true);
    try {
      if (photo?.previewUrl) {
        URL.revokeObjectURL(photo.previewUrl);
      }
      const processed = await stripExifAndCompress(file);
      setPhoto(processed);
      setError(null);
    } catch (err) {
      setError(err.message || 'Error preparing image for analysis. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  }, [photo, stripExifAndCompress]);

  const removePhoto = useCallback(() => {
    if (photo?.previewUrl) {
      URL.revokeObjectURL(photo.previewUrl);
    }
    setPhoto(null);
    setError(null);
  }, [photo]);

  return {
    photo,
    error,
    isProcessing,
    handleSelectFile,
    removePhoto,
    setError
  };
}
