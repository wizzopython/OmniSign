import { randomUUID } from 'node:crypto';
import { S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { mediaExtensions, uploadValidationError } from '../src/utils/uploadPolicy.ts';
import { createService, HttpError, json, respond, type Environment, type Redis } from '../server/service.ts';

export function createUploadHandler(env: Environment, redis?: Redis) {
  const service = createService(env, redis);
  return (request: Request) => respond(async () => {
    const { folder, type, size } = await service.readJson<{ folder: string; type: string; size: number }>(request);
    await service.requireAdmin(request);
    const error = uploadValidationError(type, size);
    if (error) throw new HttpError(400, error);
    if (folder !== 'media' && folder !== 'tv-clips') throw new HttpError(400, 'Invalid upload folder.');

    const {
      OMNISIGN_S3_BUCKET: bucket, OMNISIGN_S3_REGION: region, OMNISIGN_S3_ENDPOINT: endpoint,
      OMNISIGN_MEDIA_BASE_URL: baseUrl, OMNISIGN_S3_ACCESS_KEY_ID: accessKeyId,
      OMNISIGN_S3_SECRET_ACCESS_KEY: secretAccessKey, OMNISIGN_S3_SESSION_TOKEN: sessionToken,
    } = env;
    if (!bucket || !region || !baseUrl || !accessKeyId || !secretAccessKey) {
      throw new HttpError(503, 'Media storage has not been configured.');
    }
    if (new URL(baseUrl).protocol !== 'https:' || (endpoint && new URL(endpoint).protocol !== 'https:')) {
      throw new HttpError(503, 'Media storage URLs must use HTTPS.');
    }
    const client = new S3Client({
      region, endpoint, forcePathStyle: env.OMNISIGN_S3_PATH_STYLE === 'true',
      credentials: { accessKeyId, secretAccessKey, sessionToken },
    });
    const workspace = env.OMNISIGN_WORKSPACE_KEY || 'main';
    if (!/^[\w-]+$/.test(workspace)) throw new HttpError(503, 'The workspace key has an invalid format.');
    const key = `omnisign/${workspace}/${folder}/${randomUUID()}.${mediaExtensions[type]}`;
    const upload = await createPresignedPost(client, {
      Bucket: bucket,
      Key: key,
      Expires: 300,
      Fields: { 'Content-Type': type },
      Conditions: [['eq', '$Content-Type', type], ['content-length-range', size, size]],
    });
    return json({ ...upload, publicUrl: `${baseUrl.replace(/\/+$/, '')}/${key}` });
  });
}

export default { fetch: createUploadHandler(process.env) };
