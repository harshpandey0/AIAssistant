import bcrypt from 'bcryptjs';
import { ConflictError, UnauthorizedError } from '../../common/errors/AppError.js';
import { signAccessToken } from '../../common/middleware/auth.js';
import type { AuthenticatedUser } from '../../common/types/index.js';
import { UserRepository } from '../../database/repositories/UserRepository.js';

export interface AuthResult {
  token: string;
  user: AuthenticatedUser;
}

export class AuthService {
  constructor(private readonly userRepo: UserRepository) {}

  async register(input: { name: string; email: string; password: string }): Promise<AuthResult> {
    const existing = await this.userRepo.findByEmail(input.email);
    if (existing) {
      throw new ConflictError('An account with this email already exists', 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(input.password, 12);
    const created = await this.userRepo.create({
      name: input.name,
      email: input.email,
      passwordHash,
      role: 'user',
      permissions: ['tools:use'],
    });

    const user: AuthenticatedUser = {
      id: created._id.toString(),
      email: created.email,
      name: created.name,
      role: created.role,
      permissions: created.permissions,
    };

    return { token: signAccessToken(user), user };
  }

  async login(input: { email: string; password: string }): Promise<AuthResult> {
    const existing = await this.userRepo.findByEmail(input.email, true);
    if (!existing || !existing.active) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const matches = await bcrypt.compare(input.password, existing.passwordHash);
    if (!matches) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    await this.userRepo.updateLastLogin(existing._id.toString());

    const user: AuthenticatedUser = {
      id: existing._id.toString(),
      email: existing.email,
      name: existing.name,
      role: existing.role,
      permissions: existing.permissions,
    };

    return { token: signAccessToken(user), user };
  }
}
