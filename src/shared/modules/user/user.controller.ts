import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { StatusCodes } from 'http-status-codes';
import { Config } from '../../libs/config/config.interface.js';
import { HttpError } from '../../libs/rest/http-error.js';
import { Request, Response } from 'express';
import { plainToInstance } from 'class-transformer';
import { inject, injectable } from 'inversify';
import { Component } from '../../container/component.js';
import { Controller } from '../../libs/rest/controller.js';
import { HttpMethod } from '../../libs/rest/route.interface.js';
import { toResponse } from '../../libs/rest/response.js';
import { getUserId, requireAnonymous, requireAuth } from '../auth/auth.middleware.js';
import { ValidateDataMiddleware } from '../../libs/rest/validate-data.middleware.js';
import { CreateUserDto } from './create-user.dto.js';
import { UserService } from './user.service.js';
import { UserRdo } from './rdo/user.rdo.js';

@injectable()
export class UserController extends Controller {
  constructor(
    @inject(Component.UserService) private readonly users: UserService,
    @inject(Component.Config) private readonly config: Config,
  ) {
    super();
    this.addRoute({ path: '/avatar', method: HttpMethod.Post, handler: this.uploadAvatar, middleware: [
      requireAuth, multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } }).single('avatar'),
    ] });
    this.addRoute({ path: '/', method: HttpMethod.Post, handler: this.create, middleware: [requireAnonymous, new ValidateDataMiddleware(CreateUserDto)] });
  }

  private async uploadAvatar(request: Request, response: Response): Promise<void> {
    const user = await this.users.findById(getUserId(response));
    if (!user) {
      throw new HttpError(StatusCodes.UNAUTHORIZED, 'User not found');
    }
    const file = request.file;
    const png = file?.buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
    const jpg = file?.buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
    if (!file || !(png || jpg) || file.mimetype !== (png ? 'image/png' : 'image/jpeg')) {
      throw new HttpError(StatusCodes.BAD_REQUEST, 'Upload a JPEG or PNG avatar');
    }
    const directory = this.config.get('UPLOAD_DIRECTORY');
    await mkdir(directory, { recursive: true });
    const filename = `${randomUUID()}.${png ? 'png' : 'jpg'}`;
    const path = join(directory, filename);
    await writeFile(path, file.buffer);
    const previous = user.avatar;
    try {
      user.avatar = `/uploads/${filename}`;
      await user.save();
    } catch (error) {
      await unlink(path);
      throw error;
    }
    if (previous.startsWith('/uploads/')) {
      await unlink(join(directory, basename(previous))).catch(() => undefined);
    }
    this.ok(response, toResponse(UserRdo, user));
  }

  private async create(request: Request<Record<string, string>, unknown, CreateUserDto>, response: Response): Promise<void> {
    const dto = plainToInstance(CreateUserDto, request.body);
    const user = await this.users.create(dto);
    this.created(response, toResponse(UserRdo, user));
  }
}
