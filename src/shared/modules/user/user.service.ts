import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { injectable } from 'inversify';
import { CreateUserDto } from './create-user.dto.js';
import { UserModel, UserType } from './user.entity.js';
import { email as validEmail, oneOf, text, validate } from '../../libs/validation/validate.js';

@injectable()
export class UserService {
  public async create(dto: CreateUserDto) {
    validate(dto, { name: text(1, 15), email: validEmail, password: text(6, 12), type: oneOf(Object.values(UserType)),
      avatar: (value) => value === undefined || (typeof value === 'string' && /\.(jpg|png)$/i.test(value)),
    });
    const salt = randomBytes(16).toString('hex');
    const passwordHash = `${salt}:${scryptSync(dto.password, salt, 64).toString('hex')}`;
    const user = await UserModel.create({
      name: dto.name, email: dto.email, avatar: dto.avatar, type: dto.type, passwordHash,
    });
    return this.findById(user.id);
  }

  public async findById(id: string) {
    return UserModel.findById(id).exec();
  }

  public async findByEmail(email: string) {
    return UserModel.findOne({ email }).exec();
  }

  public async verifyCredentials(email: string, password: string) {
    if (typeof email !== 'string' || typeof password !== 'string') {
      return null;
    }
    const user = await UserModel.findOne({ email }).select('+passwordHash').exec();
    if (!user || typeof user.passwordHash !== 'string') {
      return null;
    }
    const [salt, hash] = user.passwordHash.split(':');
    if (!timingSafeEqual(Buffer.from(hash, 'hex'), scryptSync(password, salt, 64))) {
      return null;
    }
    return this.findById(user.id);
  }
}
