import mongoose, { Schema, type Document, type Model } from 'mongoose';
import {
  MESSAGE_ROLES,
  SUPPORTED_PROVIDERS,
  type MessageRole,
  type ProviderName,
} from '../../config/constants.js';
import type { ToolCall } from '../../common/types/index.js';

export interface IMessage extends Omit<Document, 'model'> {
  _id: mongoose.Types.ObjectId;
  conversationId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  role: MessageRole;
  content: string;
  provider?: ProviderName;
  model?: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const toolCallSubSchema = new Schema<ToolCall>(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    arguments: { type: Schema.Types.Mixed, default: {} },
    rawArguments: { type: String },
  },
  { _id: false },
);

const messageSchema = new Schema<IMessage>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: MESSAGE_ROLES,
      required: true,
    },
    content: {
      type: String,
      default: '',
    },
    provider: {
      type: String,
      enum: SUPPORTED_PROVIDERS,
    },
    model: {
      type: String,
    },
    toolCalls: {
      type: [toolCallSubSchema],
      default: undefined,
    },
    toolCallId: {
      type: String,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        ret.id = String(ret._id);
        ret.conversationId = String(ret.conversationId);
        ret.userId = String(ret.userId);
        delete ret._id;
        return ret;
      },
    },
  },
);

messageSchema.index({ conversationId: 1, createdAt: 1 });

export const MessageModel: Model<IMessage> =
  (mongoose.models.Message as Model<IMessage>) ||
  mongoose.model<IMessage>('Message', messageSchema);
