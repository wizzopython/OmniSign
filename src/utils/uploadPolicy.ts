export const maxMediaBytes = 50_000_000;
export const mediaExtensions: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
};
export const mediaAccept = Object.keys(mediaExtensions).join(',');

export function uploadValidationError(type: string, size: number) {
  if (!Object.prototype.hasOwnProperty.call(mediaExtensions, type)) return 'Choose a JPG, PNG, WebP, or MP4 file.';
  if (!Number.isInteger(size) || size < 1 || size > maxMediaBytes) return 'Choose a file between 1 byte and 50 MB.';
  return null;
}
