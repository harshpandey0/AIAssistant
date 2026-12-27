import type { Request, Response } from 'express';
import { requireAuthUser } from '../../common/middleware/auth.js';
import type { ToolType } from '../../config/constants.js';
import { toToolDefinition } from './interfaces/Tool.js';
import type { ToolService } from './services/ToolService.js';

export class ToolsController {
  constructor(private readonly service: ToolService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    const query = req.validatedQuery ?? {};
    const tools = await this.service.listTools(user, {
      type: query.type as ToolType | undefined,
      enabled: query.enabled as boolean | undefined,
    });
    res.status(200).json({ success: true, data: tools });
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const id = req.validatedParams?.id ?? String(req.params.id);
    const tool = await this.service.getToolById(id);
    res.status(200).json({
      success: true,
      data: {
        ...toToolDefinition(tool),
        createdAt: tool.createdAt,
        updatedAt: tool.updatedAt,
      },
    });
  };

  register = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    const tool = await this.service.registerTool(user.id, req.body);
    res.status(201).json({ success: true, data: tool });
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const id = req.validatedParams?.id ?? String(req.params.id);
    const tool = await this.service.updateTool(id, req.body);
    res.status(200).json({ success: true, data: tool });
  };

  toggle = async (req: Request, res: Response): Promise<void> => {
    const id = req.validatedParams?.id ?? String(req.params.id);
    const tool = await this.service.toggleTool(id, req.body?.enabled);
    res.status(200).json({ success: true, data: tool });
  };

  unregister = async (req: Request, res: Response): Promise<void> => {
    const id = req.validatedParams?.id ?? String(req.params.id);
    await this.service.unregisterTool(id);
    res.status(200).json({ success: true, data: { deleted: true, id } });
  };
}
