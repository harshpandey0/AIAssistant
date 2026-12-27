import { NotFoundError } from '../../common/errors/AppError.js';
import type { PaginatedResult } from '../../common/types/index.js';
import type { IConversation } from '../../database/models/Conversation.js';
import type { IMessage } from '../../database/models/Message.js';
import {
  ConversationRepository,
  type CreateConversationInput,
  type UpdateConversationInput,
} from '../../database/repositories/ConversationRepository.js';
import type { MessagesService } from '../messages/messages.service.js';

export class ConversationsService {
  constructor(
    private readonly conversationRepo: ConversationRepository,
    private readonly messagesService: MessagesService,
  ) {}

  async create(input: CreateConversationInput): Promise<IConversation> {
    return this.conversationRepo.create(input);
  }

  async getById(id: string, userId: string): Promise<IConversation> {
    const conversation = await this.conversationRepo.findByIdAndUser(id, userId);
    if (!conversation) {
      throw new NotFoundError('Conversation not found', 'CONVERSATION_NOT_FOUND');
    }
    return conversation;
  }

  async list(
    userId: string,
    page: number,
    limit: number,
  ): Promise<PaginatedResult<IConversation>> {
    return this.conversationRepo.listByUser(userId, page, limit);
  }

  async getMessages(
    conversationId: string,
    userId: string,
    page: number,
    limit: number,
  ): Promise<PaginatedResult<IMessage>> {
    // Ensure ownership / existence first
    await this.getById(conversationId, userId);
    return this.messagesService.listPaginated(conversationId, userId, page, limit);
  }

  async update(
    id: string,
    userId: string,
    updates: UpdateConversationInput,
  ): Promise<IConversation> {
    const updated = await this.conversationRepo.updateByIdAndUser(id, userId, updates);
    if (!updated) {
      throw new NotFoundError('Conversation not found', 'CONVERSATION_NOT_FOUND');
    }
    return updated;
  }

  async touch(id: string): Promise<void> {
    await this.conversationRepo.touch(id);
  }

  async remove(id: string, userId: string): Promise<void> {
    const deleted = await this.conversationRepo.deleteByIdAndUser(id, userId);
    if (!deleted) {
      throw new NotFoundError('Conversation not found', 'CONVERSATION_NOT_FOUND');
    }
    await this.messagesService.deleteByConversation(id, userId);
  }
}
