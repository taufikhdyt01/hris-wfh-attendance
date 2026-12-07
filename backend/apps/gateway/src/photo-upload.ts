import { env, isRpcError } from '@app/common';
import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { RpcException } from '@nestjs/microservices';
import type { Request } from 'express';
import { diskStorage } from 'multer';
import { catchError } from 'rxjs';
import type { AuthedRequest } from './security';

export const UPLOAD_DIR = resolve(env('UPLOAD_DIR', 'uploads'));
mkdirSync(UPLOAD_DIR, { recursive: true });

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

/** `<employeeId>-<uuid>.<ext>`: the owner prefix lets the photo endpoint check access without a lookup. */
export const PHOTO_NAME = /^(\d+)-[0-9a-f-]{36}\.(jpg|png|webp)$/;

export const photoUpload: MulterOptions = {
  storage: diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) =>
      cb(
        null,
        `${(req as AuthedRequest).user!.sub}-${randomUUID()}${EXTENSIONS[file.mimetype]}`,
      ),
  }),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) =>
    file.mimetype in EXTENSIONS
      ? cb(null, true)
      : cb(
          new BadRequestException('photo must be a JPG, PNG or WEBP image'),
          false,
        ),
};

/** HTTP status of a request error, or undefined when the outcome is unknown (dropped connection). */
function errorStatus(err: unknown): number | undefined {
  if (err instanceof HttpException) return err.getStatus();
  const rpc = err instanceof RpcException ? err.getError() : null;
  return isRpcError(rpc) ? rpc.statusCode : undefined;
}

/**
 * Deletes the uploaded photo when the request is rejected, including body validation that runs
 * after the file is already on disk, so no orphan files are left. Register it after FileInterceptor.
 * After a timeout or a dropped connection the service may still have saved the record, so the photo stays.
 */
@Injectable()
export class RemovePhotoOnError implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler) {
    const req = ctx.switchToHttp().getRequest<Request>();
    return next.handle().pipe(
      catchError(async (err: unknown) => {
        const status = errorStatus(err);
        const rejected =
          status !== undefined && status !== 504 && status !== 500;
        if (req.file && rejected) await rm(req.file.path, { force: true });
        throw err;
      }),
    );
  }
}
