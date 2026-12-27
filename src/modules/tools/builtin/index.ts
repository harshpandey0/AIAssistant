import type { ToolModule } from '../interfaces/Tool.js';
import { calculatorTool } from './calculator/calculatorTool.js';
import { weatherTool } from './weather/weatherTool.js';

export const BUILTIN_TOOLS: ToolModule[] = [calculatorTool, weatherTool];

export { calculatorTool, weatherTool };
