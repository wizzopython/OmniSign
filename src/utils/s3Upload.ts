const WIZZO_STORAGE_API = 'https://storage-api.wizzo.in';
const WIZZO_API_KEY = 'wizzo_storage_api_key_xyz_1234';
const WIZZO_CUSTOMER = 'omnisign';

export interface S3UploadResult {
  publicUrl: string;
  fileId: string;
  thumbnailUrl?: string;
}

export async function uploadFileToS3(file: File, folder = 'media'): Promise<S3UploadResult> {
  const formData = new FormData();
  formData.append('customer', WIZZO_CUSTOMER);
  formData.append('folder', folder);
  formData.append('file', file);

  const res = await fetch(`${WIZZO_STORAGE_API}/upload`, {
    method: 'POST',
    headers: {
      'x-api-key': WIZZO_API_KEY
    },
    body: formData
  });

  if (!res.ok) {
    let errMsg = `Wizzo Storage upload failed (${res.status})`;
    try {
      const errData = await res.json();
      if (errData?.error || errData?.message) {
        errMsg = errData.error || errData.message;
      }
    } catch {
      // ignore non-JSON error
    }
    throw new Error(errMsg);
  }

  const data = await res.json();
  if (!data?.success || !data?.url) {
    throw new Error(data?.error || 'Upload did not return a valid file URL.');
  }

  const isImage = file.type.startsWith('image/');
  return {
    publicUrl: data.url,
    fileId: data.fileId,
    thumbnailUrl: isImage && data.fileId ? `${WIZZO_STORAGE_API}/thumbnail/${data.fileId}` : undefined
  };
}
