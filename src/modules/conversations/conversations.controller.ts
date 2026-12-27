import type { Request, Response } from 'express';
import { requireAuthUser } from '../../common/middleware/auth.js';
import { parsePagination } from '../../common/utils/pagination.js';
import type { ConversationsService } from './conversations.service.js';

export class ConversationsController {
  constructor(private readonly service: ConversationsService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    const { page, limit } = parsePagination(
      req.validatedQuery?.page ?? req.query.page,
      req.validatedQuery?.limit ?? req.query.limit,
    );
    const result = await this.service.list(user.id, page, limit);
    res.status(200).json({ success: true, data: result });
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    const id = req.validatedParams?.id ?? String(req.params.id);
    const conversation = await this.service.getById(id, user.id);
    res.status(200).json({ success: true, data: conversation });
  };

  getMessages = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    const id = req.validatedParams?.id ?? String(req.params.id);
    const { page, limit } = parsePagination(
      req.validatedQuery?.page ?? req.query.page,
      req.validatedQuery?.limit ?? req.query.limit,
    );
    const result = await this.service.getMessages(id, user.id, page, limit);
    res.status(200).json({ success: true, data: result });
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    const id = req.validatedParams?.id ?? String(req.params.id);
    const updated = await this.service.update(id, user.id, req.body);
    res.status(200).json({ success: true, data: updated });
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    const id = req.validatedParams?.id ?? String(req.params.id);
    await this.service.remove(id, user.id);
    res.status(200).json({ success: true, data: { deleted: true, id } });
  };
}
