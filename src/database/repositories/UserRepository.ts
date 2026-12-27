import mongoose from 'mongoose';
import { UserModel, type IUser } from '../models/User.js';

export class UserRepository {
  async findById(id: string): Promise<IUser | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return UserModel.findById(id).exec();
  }

  async findByEmail(email: string, includePassword = false): Promise<IUser | null> {
    const query = UserModel.findOne({ email: email.toLowerCase().trim() });
    if (includePassword) {
      query.select('+passwordHash');
    }
    return query.exec();
  }

  async create(data: {
    name: string;
    email: string;
    passwordHash: string;
    role?: IUser['role'];
    permissions?: string[];
  }): Promise<IUser> {
    const user = new UserModel({
      name: data.name,
      email: data.email.toLowerCase().trim(),
      passwordHash: data.passwordHash,
      role: data.role ?? 'user',
      permissions: data.permissions ?? ['tools:use'],
    });
    return user.save();
  }

  async updateLastLogin(id: string): Promise<void> {
    if (!mongoose.isValidObjectId(id)) return;
    await UserModel.findByIdAndUpdate(id, { lastLoginAt: new Date() }).exec();
  }
}
