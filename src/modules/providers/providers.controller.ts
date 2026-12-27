import type { Request, Response } from 'express';
import { requireAuthUser } from '../../common/middleware/auth.js';
import type { ProviderName } from '../../config/constants.js';
import type { ProviderRegistry } from './services/ProviderRegistry.js';
import type { ProviderConfigService } from './services/ProviderConfigService.js';

export class ProvidersController {
  constructor(
    private readonly registry: ProviderRegistry,
    private readonly configService: ProviderConfigService,
  ) {}

  listProviders = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({
      success: true,
      data: this.registry.list(),
    });
  };

  configure = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    const saved = await this.configService.configure(user.id, req.body);
    res.status(200).json({
      success: true,
      data: saved,
    });
  };

  listConfigurations = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    const configs = await this.configService.listConfigurations(user.id);
    res.status(200).json({
      success: true,
      data: configs,
    });
  };

  removeConfiguration = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    const provider = (req.validatedParams?.provider ?? req.params.provider) as ProviderName;
    await this.configService.removeConfiguration(user.id, provider);
    res.status(200).json({
      success: true,
      data: { deleted: true, provider },
    });
  };
}
