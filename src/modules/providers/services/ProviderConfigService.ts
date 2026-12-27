import type { ProviderName } from '../../../config/constants.js';
import { env } from '../../../config/env.js';
import { BadRequestError, NotFoundError } from '../../../common/errors/AppError.js';
import { decryptSecret, encryptSecret, maskSecret } from '../../../common/utils/encryption.js';
import { ProviderConfigRepository } from '../../../database/repositories/ProviderConfigRepository.js';
import type { ProviderRegistry } from './ProviderRegistry.js';

export interface ConfigureProviderInput {
  provider: ProviderName;
  apiKey: string;
  defaultModel?: string;
  enabled?: boolean;
  metadata?: Record<string, unknown>;
}

export interface SafeProviderConfigDTO {
  id: string;
  provider: ProviderName;
  keyHint: string;
  defaultModel: string;
  enabled: boolean;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface ResolvedProviderCredentials {
  apiKey: string;
  defaultModel: string;
  source: 'user' | 'environment';
}

export class ProviderConfigService {
  constructor(
    private readonly repo: ProviderConfigRepository,
    private readonly registry: ProviderRegistry,
  ) {}

  private getEnvFallbackKey(provider: ProviderName): string {
    switch (provider) {
      case 'openai':
        return env.OPENAI_API_KEY;
      case 'gemini':
        return env.GEMINI_API_KEY;
      case 'claude':
        return env.ANTHROPIC_API_KEY;
      default:
        return '';
    }
  }

  async configure(userId: string, input: ConfigureProviderInput): Promise<SafeProviderConfigDTO> {
    const adapter = this.registry.get(input.provider);
    const trimmedKey = input.apiKey.trim();
    if (trimmedKey.length < 8) {
      throw new BadRequestError('API key appears invalid or too short', 'INVALID_API_KEY');
    }

    const encryptedApiKey = encryptSecret(trimmedKey);
    const keyHint = maskSecret(trimmedKey);
    const defaultModel = input.defaultModel?.trim() || adapter.defaultModel;

    const saved = await this.repo.upsert({
      userId,
      provider: input.provider,
      encryptedApiKey,
      keyHint,
      defaultModel,
      enabled: input.enabled ?? true,
      metadata: input.metadata,
    });

    return {
      id: saved._id.toString(),
      provider: saved.provider,
      keyHint: saved.keyHint,
      defaultModel: saved.defaultModel,
      enabled: saved.enabled,
      metadata: saved.metadata,
      createdAt: saved.createdAt,
      updatedAt: saved.updatedAt,
    };
  }

  async listConfigurations(userId: string): Promise<SafeProviderConfigDTO[]> {
    const docs = await this.repo.listByUser(userId);
    return docs.map((doc) => ({
      id: doc._id.toString(),
      provider: doc.provider,
      keyHint: doc.keyHint,
      defaultModel: doc.defaultModel,
      enabled: doc.enabled,
      metadata: doc.metadata,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    }));
  }

  async removeConfiguration(userId: string, provider: ProviderName): Promise<void> {
    const removed = await this.repo.deleteByUserAndProvider(userId, provider);
    if (!removed) {
      throw new NotFoundError(
        `No configuration found for provider "${provider}"`,
        'PROVIDER_CONFIG_NOT_FOUND',
      );
    }
  }

  /**
   * Resolves decrypted API key for runtime use only. Never log or return the result to clients.
   */
  async resolveCredentials(
    userId: string,
    provider: ProviderName,
    requestedModel?: string,
  ): Promise<ResolvedProviderCredentials> {
    const adapter = this.registry.get(provider);
    const config = await this.repo.findByUserAndProvider(userId, provider, true);

    if (config) {
      if (!config.enabled) {
        throw new BadRequestError(
          `Provider "${provider}" is disabled in your configuration`,
          'PROVIDER_DISABLED',
        );
      }
      const apiKey = decryptSecret(config.encryptedApiKey);
      return {
        apiKey,
        defaultModel: requestedModel?.trim() || config.defaultModel || adapter.defaultModel,
        source: 'user',
      };
    }

    const envKey = this.getEnvFallbackKey(provider);
    if (envKey) {
      return {
        apiKey: envKey,
        defaultModel: requestedModel?.trim() || adapter.defaultModel,
        source: 'environment',
      };
    }

    throw new BadRequestError(
      `No API key configured for provider "${provider}". Configure one via POST /api/v1/providers/configure or set the corresponding environment variable.`,
      'PROVIDER_KEY_MISSING',
    );
  }
}
