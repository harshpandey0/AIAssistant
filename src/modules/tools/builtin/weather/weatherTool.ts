import { env } from '../../../../config/env.js';
import type { ToolModule } from '../../interfaces/Tool.js';

interface OpenWeatherResponse {
  name: string;
  sys?: { country?: string };
  main?: {
    temp?: number;
    feels_like?: number;
    humidity?: number;
    pressure?: number;
  };
  weather?: Array<{ main?: string; description?: string }>;
  wind?: { speed?: number };
}

export interface WeatherToolOptions {
  apiKey?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

export function createWeatherTool(options: WeatherToolOptions = {}): ToolModule {
  return {
    name: 'weather',
    description:
      'Fetches current weather conditions for a city using the OpenWeatherMap API. Requires OPENWEATHER_API_KEY to be configured.',
    type: 'builtin',
    enabled: true,
    permissions: ['tools:use'],
    configuration: {
      baseUrl: options.baseUrl ?? env.OPENWEATHER_BASE_URL,
      units: 'metric',
    },
    inputSchema: {
      type: 'object',
      properties: {
        location: {
          type: 'string',
          description: 'City name (optionally with country code), e.g. "London" or "San Francisco,US".',
          minLength: 1,
          maxLength: 120,
        },
        units: {
          type: 'string',
          enum: ['metric', 'imperial', 'standard'],
          description: 'Temperature unit system. Defaults to metric.',
        },
      },
      required: ['location'],
      additionalProperties: false,
    },
    async execute(args, context) {
      const apiKey = (options.apiKey ?? env.OPENWEATHER_API_KEY).trim();
      if (!apiKey) {
        throw new Error(
          'Weather tool is not configured: OPENWEATHER_API_KEY environment variable is missing.',
        );
      }

      const location = String(args.location ?? '').trim();
      const units =
        args.units === 'imperial' || args.units === 'standard' || args.units === 'metric'
          ? args.units
          : String(context.configuration?.units ?? 'metric');

      const baseUrl = String(
        options.baseUrl ?? context.configuration?.baseUrl ?? env.OPENWEATHER_BASE_URL,
      ).replace(/\/+$/, '');

      const url = new URL(`${baseUrl}/weather`);
      url.searchParams.set('q', location);
      url.searchParams.set('units', units);
      url.searchParams.set('appid', apiKey);

      const fetchImpl = options.fetchFn ?? fetch;
      const response = await fetchImpl(url.toString(), {
        method: 'GET',
        signal: context.signal,
        headers: { Accept: 'application/json' },
      });

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error('Weather API authentication failed: invalid OPENWEATHER_API_KEY.');
        }
        if (response.status === 404) {
          throw new Error(`Weather data not found for location "${location}".`);
        }
        if (response.status === 429) {
          throw new Error('Weather API rate limit exceeded.');
        }
        throw new Error(`Weather API request failed with status ${response.status}.`);
      }

      const payload = (await response.json()) as OpenWeatherResponse;
      const unitSymbol = units === 'imperial' ? '°F' : units === 'standard' ? 'K' : '°C';
      const summary = {
        location: payload.name || location,
        country: payload.sys?.country,
        temperature: payload.main?.temp,
        feelsLike: payload.main?.feels_like,
        unit: unitSymbol,
        humidity: payload.main?.humidity,
        pressure: payload.main?.pressure,
        windSpeed: payload.wind?.speed,
        condition: payload.weather?.[0]?.main,
        description: payload.weather?.[0]?.description,
      };

      return {
        content: JSON.stringify(summary),
        data: summary,
      };
    },
  };
}

export const weatherTool: ToolModule = createWeatherTool();
