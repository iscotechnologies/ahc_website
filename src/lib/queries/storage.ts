import { supabase } from '../supabaseClient';

/**
 * Compresses an image file in the browser before uploading to save storage & bandwidth.
 */
async function compressImage(file: File, maxWidth = 1200, quality = 0.8): Promise<Blob> {
  // Only compress standard image types
  if (!file.type.startsWith('image/') || file.type.includes('svg')) {
    return file;
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            resolve(blob || file);
          },
          'image/webp',
          quality
        );
      };
      img.onerror = () => resolve(file);
    };
    reader.onerror = () => resolve(file);
  });
}

/**
 * Uploads an image file to Cloudinary (preferred) or Supabase Storage and returns its public URL.
 * @param file The file to upload.
 * @param folder The folder inside the bucket/storage (e.g. 'doctors', 'hospitals', 'hero', 'blogs').
 */
export async function uploadPhoto(file: File, folder: string = 'doctors'): Promise<string> {
  const sanitizedFolderName = folder.replace(/[^a-zA-Z0-9/_-]/g, '');
  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;

  // 1. Try Cloudinary first if credentials exist
  if (cloudName && uploadPreset) {
    try {
      const compressedBlob = await compressImage(file);
      const formData = new FormData();
      formData.append('file', compressedBlob, file.name);
      formData.append('upload_preset', uploadPreset);
      if (sanitizedFolderName) {
        formData.append('folder', `ahc/${sanitizedFolderName}`);
      }

      const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
        method: 'POST',
        body: formData,
      });

      if (response.ok) {
        const data = await response.json();
        return data.secure_url;
      } else {
        const errText = await response.text();
        console.warn('Cloudinary upload warning:', errText);
      }
    } catch (cErr) {
      console.warn('Cloudinary upload failed, falling back to Supabase:', cErr);
    }
  }

  // 2. Fallback to Supabase Storage "photos" bucket
  const randomStr = Math.random().toString(36).substring(2, 10);
  const compressedBlob = await compressImage(file);
  const isWebp = compressedBlob.type === 'image/webp';
  const fileExt = isWebp ? 'webp' : (file.name.split('.').pop() || 'jpg');
  const fileName = `${sanitizedFolderName}/${randomStr}_${Date.now()}.${fileExt}`;

  const { error } = await supabase.storage
    .from('photos')
    .upload(fileName, compressedBlob, {
      cacheControl: '31536000',
      upsert: false,
      contentType: compressedBlob.type || 'image/jpeg',
    });

  if (error) {
    console.error('Error uploading photo to Supabase:', error);
    throw error;
  }

  const { data: { publicUrl } } = supabase.storage
    .from('photos')
    .getPublicUrl(fileName);

  return publicUrl;
}
