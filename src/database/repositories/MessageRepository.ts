import mongoose from 'mongoose';
import { MessageModel, type IMessage } from '../models/Message.js';
import type { MessageRole, ProviderName } from '../../config/constants.js';
import type { PaginatedResult, ToolCall } from '../../common/types/index.js';
import { buildPaginatedResult } from '../../common/utils/pagination.js';

export interface CreateMessageInput {
  conversationId: string;
  userId: string;
  role: MessageRole;
  content: string;
  provider?: ProviderName;
  model?: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  metadata?: Record<string, unknown>;
}

export class MessageRepository {
  async create(input: CreateMessageInput): Promise<IMessage> {
    const doc = new MessageModel(input);
    return doc.save();
  }

  async findAllByConversation(conversationId: string, userId: string, limit = 100): Promise<IMessage[]> {
    if (!mongoose.isValidObjectId(conversationId) || !mongoose.isValidObjectId(userId)) return [];
    const docs = await MessageModel.find({ conversationId, userId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .exec();
    return docs.reverse();
  }

  async listByConversation(
    conversationId: string,
    userId: string,
    page: number,
    limit: number,
  ): Promise<PaginatedResult<IMessage>> {
    if (!mongoose.isValidObjectId(conversationId) || !mongoose.isValidObjectId(userId)) {
      return buildPaginatedResult([], 0, page, limit);
    }
    const filter = { conversationId, userId };
    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      MessageModel.find(filter).sort({ createdAt: 1 }).skip(skip).limit(limit).exec(),
      MessageModel.countDocuments(filter).exec(),
    ]);
    return buildPaginatedResult(items, total, page, limit);
  }

  async deleteByConversation(conversationId: string, userId: string): Promise<number> {
    if (!mongoose.isValidObjectId(conversationId) || !mongoose.isValidObjectId(userId)) return 0;
    const res = await MessageModel.deleteMany({ conversationId, userId }).exec();
    return res.deletedCount ?? 0;
  }
}
