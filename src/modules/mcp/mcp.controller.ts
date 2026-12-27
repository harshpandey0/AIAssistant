import type { Request, Response } from 'express';
import { requireAuthUser } from '../../common/middleware/auth.js';
import type { MCPService } from './services/MCPService.js';

export class MCPController {
  constructor(private readonly service: MCPService) {}

  listServers = async (_req: Request, res: Response): Promise<void> => {
    const servers = await this.service.listServers();
    res.status(200).json({ success: true, data: servers });
  };

  registerServer = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    const server = await this.service.registerServer(user.id, req.body);
    res.status(201).json({ success: true, data: server });
  };

  connectServer = async (req: Request, res: Response): Promise<void> => {
    const id = req.validatedParams?.id ?? String(req.params.id);
    const server = await this.service.connectServer(id);
    res.status(200).json({ success: true, data: server });
  };

  disconnectServer = async (req: Request, res: Response): Promise<void> => {
    const id = req.validatedParams?.id ?? String(req.params.id);
    const server = await this.service.disconnectServer(id);
    res.status(200).json({ success: true, data: server });
  };

  getServerTools = async (req: Request, res: Response): Promise<void> => {
    const id = req.validatedParams?.id ?? String(req.params.id);
    const result = await this.service.getServerTools(id);
    res.status(200).json({ success: true, data: result });
  };

  toggleServer = async (req: Request, res: Response): Promise<void> => {
    const id = req.validatedParams?.id ?? String(req.params.id);
    const server = await this.service.toggleServer(id, req.body?.enabled);
    res.status(200).json({ success: true, data: server });
  };

  deleteServer = async (req: Request, res: Response): Promise<void> => {
    const id = req.validatedParams?.id ?? String(req.params.id);
    await this.service.deleteServer(id);
    res.status(200).json({ success: true, data: { deleted: true, id } });
  };
}
