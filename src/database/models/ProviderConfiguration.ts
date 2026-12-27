import mongoose, { Schema, type Document, type Model } from 'mongoose';
import { SUPPORTED_PROVIDERS, type ProviderName } from '../../config/constants.js';

export interface IProviderConfiguration extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  provider: ProviderName;
  encryptedApiKey: string;
  keyHint: string;
  defaultModel: string;
  enabled: boolean;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const providerConfigSchema = new Schema<IProviderConfiguration>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    provider: {
      type: String,
      enum: SUPPORTED_PROVIDERS,
      required: true,
    },
    encryptedApiKey: {
      type: String,
      required: true,
      select: false,
    },
    keyHint: {
      type: String,
      required: true,
    },
    defaultModel: {
      type: String,
      required: true,
      trim: true,
    },
    enabled: {
      type: Boolean,
      default: true,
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
        delete ret.encryptedApiKey;
        return ret;
      },
    },
  },
);

providerConfigSchema.index({ userId: 1, provider: 1 }, { unique: true });

export const ProviderConfigurationModel: Model<IProviderConfiguration> =
  (mongoose.models.ProviderConfiguration as Model<IProviderConfiguration>) ||
  mongoose.model<IProviderConfiguration>('ProviderConfiguration', providerConfigSchema);
