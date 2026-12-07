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

/**
 * True when the service may have saved the record anyway: a timeout (504) or a transport-level
 * Error such as a dropped socket. Errors the service sent back (HTTP status or its own error object) are definite.
 */
function outcomeUnknown(err: unknown): boolean {
  if (err instanceof HttpException) return err.getStatus() === 504;
  if (err instanceof RpcException) {
    const error = err.getError();
    return isRpcError(error) && error.statusCode === 504;
  }
  return err instanceof Error;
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
        if (req.file && !outcomeUnknown(err))
          await rm(req.file.path, { force: true });
        throw err;
      }),
    );
  }
}
