import mongoose from 'mongoose';
import {
  ProviderConfigurationModel,
  type IProviderConfiguration,
} from '../models/ProviderConfiguration.js';
import type { ProviderName } from '../../config/constants.js';

export class ProviderConfigRepository {
  async findByUserAndProvider(
    userId: string,
    provider: ProviderName,
    includeSecret = false,
  ): Promise<IProviderConfiguration | null> {
    if (!mongoose.isValidObjectId(userId)) return null;
    const query = ProviderConfigurationModel.findOne({ userId, provider });
    if (includeSecret) {
      query.select('+encryptedApiKey');
    }
    return query.exec();
  }

  async listByUser(userId: string): Promise<IProviderConfiguration[]> {
    if (!mongoose.isValidObjectId(userId)) return [];
    return ProviderConfigurationModel.find({ userId }).sort({ provider: 1 }).exec();
  }

  async upsert(data: {
    userId: string;
    provider: ProviderName;
    encryptedApiKey: string;
    keyHint: string;
    defaultModel: string;
    enabled: boolean;
    metadata?: Record<string, unknown>;
  }): Promise<IProviderConfiguration> {
    return ProviderConfigurationModel.findOneAndUpdate(
      { userId: data.userId, provider: data.provider },
      {
        $set: {
          encryptedApiKey: data.encryptedApiKey,
          keyHint: data.keyHint,
          defaultModel: data.defaultModel,
          enabled: data.enabled,
          metadata: data.metadata ?? {},
        },
      },
      { new: true, upsert: true, runValidators: true },
    ).exec();
  }

  async deleteByUserAndProvider(userId: string, provider: ProviderName): Promise<boolean> {
    if (!mongoose.isValidObjectId(userId)) return false;
    const res = await ProviderConfigurationModel.findOneAndDelete({ userId, provider }).exec();
    return res !== null;
  }
}
