import mongoose from 'mongoose';
import { ToolModel, type ITool } from '../models/Tool.js';
import type { ToolType } from '../../config/constants.js';
import type { JSONSchemaObject } from '../../common/types/index.js';

export interface UpsertToolInput {
  name: string;
  description: string;
  type: ToolType;
  inputSchema: JSONSchemaObject;
  enabled?: boolean;
  configuration?: Record<string, unknown>;
  permissions?: string[];
  mcpServerId?: string;
  sourceName?: string;
  ownerId?: string;
}

export class ToolRepository {
  async findById(id: string): Promise<ITool | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return ToolModel.findById(id).exec();
  }

  async findByName(name: string): Promise<ITool | null> {
    return ToolModel.findOne({ name }).exec();
  }

  async list(filter: { type?: ToolType; enabled?: boolean; mcpServerId?: string } = {}): Promise<ITool[]> {
    const query: Record<string, unknown> = {};
    if (filter.type) query.type = filter.type;
    if (typeof filter.enabled === 'boolean') query.enabled = filter.enabled;
    if (filter.mcpServerId && mongoose.isValidObjectId(filter.mcpServerId)) {
      query.mcpServerId = filter.mcpServerId;
    }
    return ToolModel.find(query).sort({ name: 1 }).exec();
  }

  async create(input: UpsertToolInput): Promise<ITool> {
    const doc = new ToolModel(input);
    return doc.save();
  }

  async upsertByName(input: UpsertToolInput): Promise<ITool> {
    return ToolModel.findOneAndUpdate(
      { name: input.name },
      {
        $set: {
          description: input.description,
          type: input.type,
          inputSchema: input.inputSchema,
          configuration: input.configuration ?? {},
          permissions: input.permissions ?? ['tools:use'],
          mcpServerId: input.mcpServerId,
          sourceName: input.sourceName,
        },
        $setOnInsert: {
          enabled: input.enabled ?? true,
          ownerId: input.ownerId,
        },
      },
      { new: true, upsert: true, runValidators: true },
    ).exec();
  }

  async updateById(
    id: string,
    updates: Partial<{
      description: string;
      inputSchema: JSONSchemaObject;
      enabled: boolean;
      configuration: Record<string, unknown>;
      permissions: string[];
    }>,
  ): Promise<ITool | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return ToolModel.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true, runValidators: true },
    ).exec();
  }

  async deleteById(id: string): Promise<ITool | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return ToolModel.findByIdAndDelete(id).exec();
  }

  async deleteByMCPServerId(mcpServerId: string): Promise<number> {
    if (!mongoose.isValidObjectId(mcpServerId)) return 0;
    const res = await ToolModel.deleteMany({ mcpServerId }).exec();
    return res.deletedCount ?? 0;
  }
}
