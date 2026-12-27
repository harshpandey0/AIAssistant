import { NotFoundError } from '../../common/errors/AppError.js';
import type { IUser } from '../../database/models/User.js';
import { UserRepository } from '../../database/repositories/UserRepository.js';

export class UserService {
  constructor(private readonly userRepo: UserRepository) {}

  async getById(id: string): Promise<IUser> {
    const user = await this.userRepo.findById(id);
    if (!user) {
      throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    }
    return user;
  }
}
