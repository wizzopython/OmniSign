import { apiRequest } from './api';
import { uploadValidationError } from './uploadPolicy';

export interface S3UploadResult {
  publicUrl: string;
  thumbnailUrl?: string;
}

export async function uploadFileToS3(file: File, folder: 'media' | 'tv-clips' = 'media'): Promise<S3UploadResult> {
  const error = uploadValidationError(file.type, file.size);
  if (error) throw new Error(error);

  const signed = await apiRequest<{ url: string; fields: Record<string, string>; publicUrl: string }>(
    'presign', { folder, type: file.type, size: file.size },
  );
  const form = new FormData();
  for (const [name, value] of Object.entries(signed.fields)) form.append(name, value);
  form.append('file', file);
  const response = await fetch(signed.url, {
    method: 'POST',
    body: form,
    credentials: 'omit',
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`Media storage rejected the upload (HTTP ${response.status}).`);
  return { publicUrl: signed.publicUrl };
}
