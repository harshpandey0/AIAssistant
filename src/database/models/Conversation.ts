import mongoose, { Schema, type Document, type Model } from 'mongoose';
import { SUPPORTED_PROVIDERS, type ProviderName } from '../../config/constants.js';
import type { ModelParameters } from '../../common/types/index.js';

export interface IConversation extends Omit<Document, 'model'> {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  title: string;
  provider: ProviderName;
  model: string;
  systemPrompt: string;
  enabledTools: string[];
  modelParameters: ModelParameters;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const conversationSchema = new Schema<IConversation>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
      default: 'New Conversation',
    },
    provider: {
      type: String,
      enum: SUPPORTED_PROVIDERS,
      required: true,
    },
    model: {
      type: String,
      required: true,
      trim: true,
    },
    systemPrompt: {
      type: String,
      default: 'You are a helpful AI assistant.',
      maxlength: 16000,
    },
    enabledTools: {
      type: [String],
      default: [],
    },
    modelParameters: {
      type: Schema.Types.Mixed,
      default: {},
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
        ret.userId = String(ret.userId);
        delete ret._id;
        return ret;
      },
    },
  },
);

conversationSchema.index({ userId: 1, updatedAt: -1 });

export const ConversationModel: Model<IConversation> =
  (mongoose.models.Conversation as Model<IConversation>) ||
  mongoose.model<IConversation>('Conversation', conversationSchema);
