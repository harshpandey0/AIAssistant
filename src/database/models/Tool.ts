import mongoose, { Schema, type Document, type Model } from 'mongoose';
import { TOOL_TYPES, type ToolType } from '../../config/constants.js';
import type { JSONSchemaObject } from '../../common/types/index.js';

export interface ITool extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  description: string;
  type: ToolType;
  inputSchema: JSONSchemaObject;
  enabled: boolean;
  configuration: Record<string, unknown>;
  permissions: string[];
  mcpServerId?: mongoose.Types.ObjectId;
  sourceName?: string;
  ownerId?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const toolSchema = new Schema<ITool>(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      match: /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,63}$/,
      index: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    type: {
      type: String,
      enum: TOOL_TYPES,
      required: true,
      index: true,
    },
    inputSchema: {
      type: Schema.Types.Mixed,
      required: true,
      default: { type: 'object', properties: {} },
    },
    enabled: {
      type: Boolean,
      default: true,
      index: true,
    },
    configuration: {
      type: Schema.Types.Mixed,
      default: {},
    },
    permissions: {
      type: [String],
      default: ['tools:use'],
    },
    mcpServerId: {
      type: Schema.Types.ObjectId,
      ref: 'MCPServer',
      index: true,
    },
    sourceName: {
      type: String,
      trim: true,
    },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        ret.id = String(ret._id);
        if (ret.mcpServerId) ret.mcpServerId = String(ret.mcpServerId);
        if (ret.ownerId) ret.ownerId = String(ret.ownerId);
        delete ret._id;
        return ret;
      },
    },
  },
);

export const ToolModel: Model<ITool> =
  (mongoose.models.Tool as Model<ITool>) || mongoose.model<ITool>('Tool', toolSchema);
