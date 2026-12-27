import mongoose from 'mongoose';
import {
  MCPServerModel,
  type IDiscoveredMCPTool,
  type IMCPConnectionConfig,
  type IMCPServer,
} from '../models/MCPServer.js';
import type { MCPConnectionStatus, MCPTransportType } from '../../config/constants.js';

export interface CreateMCPServerInput {
  userId?: string;
  name: string;
  description?: string;
  transport: MCPTransportType;
  connectionConfiguration: IMCPConnectionConfig;
  enabled?: boolean;
}

export class MCPServerRepository {
  async findById(id: string, includeSecrets = false): Promise<IMCPServer | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    const query = MCPServerModel.findById(id);
    if (includeSecrets) {
      query.select(
        '+connectionConfiguration.encryptedHeaders +connectionConfiguration.encryptedEnv',
      );
    }
    return query.exec();
  }

  async findByName(name: string): Promise<IMCPServer | null> {
    return MCPServerModel.findOne({ name }).exec();
  }

  async list(filter: { enabled?: boolean } = {}): Promise<IMCPServer[]> {
    const query: Record<string, unknown> = {};
    if (typeof filter.enabled === 'boolean') query.enabled = filter.enabled;
    return MCPServerModel.find(query).sort({ name: 1 }).exec();
  }

  async listWithSecrets(filter: { enabled?: boolean } = {}): Promise<IMCPServer[]> {
    const query: Record<string, unknown> = {};
    if (typeof filter.enabled === 'boolean') query.enabled = filter.enabled;
    return MCPServerModel.find(query)
      .select('+connectionConfiguration.encryptedHeaders +connectionConfiguration.encryptedEnv')
      .sort({ name: 1 })
      .exec();
  }

  async create(input: CreateMCPServerInput): Promise<IMCPServer> {
    const doc = new MCPServerModel({
      userId: input.userId,
      name: input.name,
      description: input.description,
      transport: input.transport,
      connectionConfiguration: input.connectionConfiguration,
      enabled: input.enabled ?? true,
      connectionStatus: 'disconnected',
      discoveredTools: [],
    });
    return doc.save();
  }

  async updateStatus(
    id: string,
    status: MCPConnectionStatus,
    extra: {
      lastError?: string;
      lastConnectedAt?: Date;
      discoveredTools?: IDiscoveredMCPTool[];
    } = {},
  ): Promise<IMCPServer | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    const update: Record<string, unknown> = { connectionStatus: status };
    if (extra.lastError !== undefined) update.lastError = extra.lastError;
    if (extra.lastConnectedAt !== undefined) update.lastConnectedAt = extra.lastConnectedAt;
    if (extra.discoveredTools !== undefined) update.discoveredTools = extra.discoveredTools;

    return MCPServerModel.findByIdAndUpdate(id, { $set: update }, { new: true }).exec();
  }

  async setEnabled(id: string, enabled: boolean): Promise<IMCPServer | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return MCPServerModel.findByIdAndUpdate(id, { $set: { enabled } }, { new: true }).exec();
  }

  async deleteById(id: string): Promise<IMCPServer | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return MCPServerModel.findByIdAndDelete(id).exec();
  }
}
