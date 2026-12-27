import type { Request, Response } from 'express';
import { requireAuthUser } from '../../common/middleware/auth.js';
import type { ChatService } from './chat.service.js';

export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  chat = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    const controller = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    const result = await this.chatService.chat(user, req.body, {
      requestId: typeof req.id === 'string' ? req.id : undefined,
      signal: controller.signal,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  };

  stream = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthUser(req);
    const abortController = new AbortController();

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    req.on('close', onClose);

    try {
      for await (const event of this.chatService.streamChat(user, req.body, {
        requestId: typeof req.id === 'string' ? req.id : undefined,
        signal: abortController.signal,
      })) {
        if (res.writableEnded) break;
        res.write(`event: ${event.type}\n`);
        res.write(`data: ${JSON.stringify(event.data)}\n\n`);
      }
    } finally {
      req.off('close', onClose);
      if (!res.writableEnded) {
        res.end();
      }
    }
  };
}
