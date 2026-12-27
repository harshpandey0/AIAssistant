import type { IMessage } from '../../database/models/Message.js';
import {
  MessageRepository,
  type CreateMessageInput,
} from '../../database/repositories/MessageRepository.js';
import type { PaginatedResult } from '../../common/types/index.js';

export class MessagesService {
  constructor(private readonly messageRepo: MessageRepository) {}

  async create(input: CreateMessageInput): Promise<IMessage> {
    return this.messageRepo.create(input);
  }

  async getRecentHistory(
    conversationId: string,
    userId: string,
    limit = 100,
  ): Promise<IMessage[]> {
    return this.messageRepo.findAllByConversation(conversationId, userId, limit);
  }

  async listPaginated(
    conversationId: string,
    userId: string,
    page: number,
    limit: number,
  ): Promise<PaginatedResult<IMessage>> {
    return this.messageRepo.listByConversation(conversationId, userId, page, limit);
  }

  async deleteByConversation(conversationId: string, userId: string): Promise<number> {
    return this.messageRepo.deleteByConversation(conversationId, userId);
  }
}
