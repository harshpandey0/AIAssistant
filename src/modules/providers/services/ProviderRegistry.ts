import type { ProviderName } from '../../../config/constants.js';
import type { ProviderDescriptor } from '../../../common/types/index.js';
import { NotFoundError } from '../../../common/errors/AppError.js';
import type { AIProvider } from '../interfaces/AIProvider.js';
import { OpenAIProvider } from '../adapters/OpenAIProvider.js';
import { GeminiProvider } from '../adapters/GeminiProvider.js';
import { ClaudeProvider } from '../adapters/ClaudeProvider.js';

/**
 * Central registry for AI providers.
 * Adding a new provider only requires registering a new AIProvider implementation here
 * (no changes required to chat services or controllers).
 */
export class ProviderRegistry {
  private readonly providers = new Map<ProviderName, AIProvider>();

  register(provider: AIProvider): void {
    this.providers.set(provider.name, provider);
  }

  get(name: ProviderName): AIProvider {
    const provider = this.providers.get(name);
    if (!provider) {
      throw new NotFoundError(`AI provider "${name}" is not registered`, 'PROVIDER_NOT_FOUND');
    }
    return provider;
  }

  has(name: ProviderName): boolean {
    return this.providers.has(name);
  }

  list(): ProviderDescriptor[] {
    return Array.from(this.providers.values()).map((p) => p.getDescriptor());
  }
}

export function createDefaultProviderRegistry(): ProviderRegistry {
  const registry = new ProviderRegistry();
  registry.register(new OpenAIProvider());
  registry.register(new GeminiProvider());
  registry.register(new ClaudeProvider());
  return registry;
}
