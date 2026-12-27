import mongoose, { Schema, type Document, type Model } from 'mongoose';
import {
  MCP_CONNECTION_STATUSES,
  MCP_TRANSPORTS,
  type MCPConnectionStatus,
  type MCPTransportType,
} from '../../config/constants.js';
import type { JSONSchemaObject } from '../../common/types/index.js';

export interface IDiscoveredMCPTool {
  name: string;
  registeredName: string;
  description: string;
  inputSchema: JSONSchemaObject;
}

export interface IMCPConnectionConfig {
  // For stdio transport
  command?: string;
  args?: string[];
  cwd?: string;
  encryptedEnv?: string;
  // For streamable-http transport
  url?: string;
  encryptedHeaders?: string;
  hasHeaders?: boolean;
  timeoutMs?: number;
}

export interface IMCPServer extends Document {
  _id: mongoose.Types.ObjectId;
  userId?: mongoose.Types.ObjectId;
  name: string;
  description?: string;
  transport: MCPTransportType;
  connectionConfiguration: IMCPConnectionConfig;
  enabled: boolean;
  connectionStatus: MCPConnectionStatus;
  discoveredTools: IDiscoveredMCPTool[];
  lastConnectedAt?: Date;
  lastError?: string;
  createdAt: Date;
  updatedAt: Date;
}

const discoveredToolSchema = new Schema<IDiscoveredMCPTool>(
  {
    name: { type: String, required: true },
    registeredName: { type: String, required: true },
    description: { type: String, default: '' },
    inputSchema: { type: Schema.Types.Mixed, default: { type: 'object', properties: {} } },
  },
  { _id: false },
);

const connectionConfigSchema = new Schema<IMCPConnectionConfig>(
  {
    command: { type: String, trim: true },
    args: { type: [String], default: undefined },
    cwd: { type: String, trim: true },
    encryptedEnv: { type: String, select: false },
    url: { type: String, trim: true },
    encryptedHeaders: { type: String, select: false },
    hasHeaders: { type: Boolean, default: false },
    timeoutMs: { type: Number },
  },
  { _id: false },
);

const mcpServerSchema = new Schema<IMCPServer>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      match: /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/,
      index: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    transport: {
      type: String,
      enum: MCP_TRANSPORTS,
      required: true,
    },
    connectionConfiguration: {
      type: connectionConfigSchema,
      required: true,
    },
    enabled: {
      type: Boolean,
      default: true,
      index: true,
    },
    connectionStatus: {
      type: String,
      enum: MCP_CONNECTION_STATUSES,
      default: 'disconnected',
      index: true,
    },
    discoveredTools: {
      type: [discoveredToolSchema],
      default: [],
    },
    lastConnectedAt: {
      type: Date,
    },
    lastError: {
      type: String,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        ret.id = String(ret._id);
        if (ret.userId) ret.userId = String(ret.userId);
        if (
          ret.connectionConfiguration &&
          typeof ret.connectionConfiguration === 'object'
        ) {
          const cfg = { ...(ret.connectionConfiguration as Record<string, unknown>) };
          delete cfg.encryptedHeaders;
          delete cfg.encryptedEnv;
          ret.connectionConfiguration = cfg;
        }
        delete ret._id;
        return ret;
      },
    },
  },
);

export const MCPServerModel: Model<IMCPServer> =
  (mongoose.models.MCPServer as Model<IMCPServer>) ||
  mongoose.model<IMCPServer>('MCPServer', mcpServerSchema);
