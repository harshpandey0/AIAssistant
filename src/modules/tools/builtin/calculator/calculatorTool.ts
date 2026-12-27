import type { ToolModule } from '../../interfaces/Tool.js';
import { evaluateSafeMath } from './safeMathEvaluator.js';

export const calculatorTool: ToolModule = {
  name: 'calculator',
  description:
    'Safely evaluates basic arithmetic expressions supporting addition (+), subtraction (-), multiplication (*), division (/), modulo (%), exponentiation (^), and parentheses.',
  type: 'builtin',
  enabled: true,
  permissions: ['tools:use'],
  inputSchema: {
    type: 'object',
    properties: {
      expression: {
        type: 'string',
        description: 'The mathematical expression to evaluate, e.g. "(12 + 8) * 3 / 4".',
        minLength: 1,
        maxLength: 500,
      },
    },
    required: ['expression'],
    additionalProperties: false,
  },
  async execute(args) {
    const expression = String(args.expression ?? '');
    const result = evaluateSafeMath(expression);
    return {
      content: JSON.stringify({ expression, result }),
      data: { expression, result },
    };
  },
};
