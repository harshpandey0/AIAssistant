import type { Request, Response } from 'express';
import { requireAuthUser } from '../../common/middleware/auth.js';
import type { AuthService } from './auth.service.js';

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  register = async (req: Request, res: Response): Promise<void> => {
    const result = await this.authService.register(req.body);
    res.status(201).json({ success: true, data: result });
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const result = await this.authService.login(req.body);
    res.status(200).json({ success: true, data: result });
  };

  me = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    res.status(200).json({ success: true, data: user });
  };
}
