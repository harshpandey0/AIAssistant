import mongoose from 'mongoose';
import { ConversationModel, type IConversation } from '../models/Conversation.js';
import type { ProviderName } from '../../config/constants.js';
import type { ModelParameters, PaginatedResult } from '../../common/types/index.js';
import { buildPaginatedResult } from '../../common/utils/pagination.js';

export interface CreateConversationInput {
  userId: string;
  title?: string;
  provider: ProviderName;
  model: string;
  systemPrompt?: string;
  enabledTools?: string[];
  modelParameters?: ModelParameters;
  metadata?: Record<string, unknown>;
}

export interface UpdateConversationInput {
  title?: string;
  provider?: ProviderName;
  model?: string;
  systemPrompt?: string;
  enabledTools?: string[];
  modelParameters?: ModelParameters;
  metadata?: Record<string, unknown>;
}

export class ConversationRepository {
  async create(input: CreateConversationInput): Promise<IConversation> {
    const doc = new ConversationModel({
      userId: input.userId,
      title: input.title ?? 'New Conversation',
      provider: input.provider,
      model: input.model,
      systemPrompt: input.systemPrompt ?? 'You are a helpful AI assistant.',
      enabledTools: input.enabledTools ?? [],
      modelParameters: input.modelParameters ?? {},
      metadata: input.metadata ?? {},
    });
    return doc.save();
  }

  async findByIdAndUser(id: string, userId: string): Promise<IConversation | null> {
    if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(userId)) return null;
    return ConversationModel.findOne({ _id: id, userId }).exec();
  }

  async listByUser(
    userId: string,
    page: number,
    limit: number,
  ): Promise<PaginatedResult<IConversation>> {
    if (!mongoose.isValidObjectId(userId)) {
      return buildPaginatedResult([], 0, page, limit);
    }
    const filter = { userId };
    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      ConversationModel.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).exec(),
      ConversationModel.countDocuments(filter).exec(),
    ]);
    return buildPaginatedResult(items, total, page, limit);
  }

  async updateByIdAndUser(
    id: string,
    userId: string,
    updates: UpdateConversationInput,
  ): Promise<IConversation | null> {
    if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(userId)) return null;
    return ConversationModel.findOneAndUpdate(
      { _id: id, userId },
      { $set: updates },
      { new: true, runValidators: true },
    ).exec();
  }

  async touch(id: string): Promise<void> {
    if (!mongoose.isValidObjectId(id)) return;
    await ConversationModel.findByIdAndUpdate(id, { $set: { updatedAt: new Date() } }).exec();
  }

  async deleteByIdAndUser(id: string, userId: string): Promise<boolean> {
    if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(userId)) return false;
    const deleted = await ConversationModel.findOneAndDelete({ _id: id, userId }).exec();
    return deleted !== null;
  }
}
