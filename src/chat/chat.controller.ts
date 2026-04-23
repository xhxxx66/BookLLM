/**
 * 对话控制器
 *
 * 路由：
 *   GET    /api/chat/stream              — SSE 流式对话（主要入口）
 *   POST   /api/chat/message             — 非流式对话（一次性返回完整回答）
 *   GET    /api/chat/session/:sessionId  — 获取会话历史
 *   DELETE /api/chat/session/:sessionId  — 清除会话
 */
import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  Sse,
  Param,
  Delete,
  Req,
  BadRequestException,
} from '@nestjs/common';
import { from, of, Observable, concat } from 'rxjs';
import { map } from 'rxjs/operators';
import { Request } from 'express';
import { AgentService } from './agent.service';

@Controller('api/chat')
export class ChatController {
  constructor(private readonly agentService: AgentService) {}

  /**
   * SSE 流式对话接口
   * 将 Agent 的 AsyncGenerator 转为 RxJS Observable → SSE 事件流
   * 客户端断开连接时通过 AbortController 通知 Agent 停止生成
   */
  @Sse('stream')
  chatStream(
    @Query('query') query: string,
    @Query('sessionId') sessionId?: string,
    @Query('bookId') bookId?: string,
    @Req() req?: Request,
  ): Observable<MessageEvent> {
    if (!query || query.trim().length === 0) {
      throw new BadRequestException('query 参数不能为空');
    }
    const sid = sessionId || 'default';
    const abortController = new AbortController();

    // 监听客户端断开，中止 Agent 生成（避免浪费 LLM 调用）
    req?.on('close', () => abortController.abort());

    const stream = this.agentService.chat(sid, query.trim(), bookId, abortController.signal);
    return concat(
      // 将 AsyncGenerator 的每个 chunk 转为 SSE data 事件
      from(stream).pipe(map((chunk) => ({ data: chunk }) as MessageEvent)),
      // 流结束标记，前端据此关闭 EventSource
      of({ data: '[DONE]' } as MessageEvent),
    );
  }

  /** 非流式对话：收集所有 chunk 后一次性返回完整回答 */
  @Post('message')
  async chatPost(
    @Body() body: { query: string; sessionId?: string; bookId?: string },
  ) {
    if (!body.query || body.query.trim().length === 0) {
      throw new BadRequestException('query 不能为空');
    }
    const sid = body.sessionId || 'default';
    const chunks: string[] = [];
    for await (const chunk of this.agentService.chat(sid, body.query.trim(), body.bookId)) {
      chunks.push(chunk);
    }
    return { answer: chunks.join('') };
  }

  /** 获取会话历史和摘要 */
  @Get('session/:sessionId')
  getSession(@Param('sessionId') sessionId: string) {
    const data = this.agentService.getSessionData(sessionId);
    if (!data) {
      return { messages: [], summary: null };
    }
    return {
      messages: data.messages,
      summary: data.summary || null,
    };
  }

  /** 清除会话（内存 + 磁盘） */
  @Delete('session/:sessionId')
  clearSession(@Param('sessionId') sessionId: string) {
    this.agentService.clearSession(sessionId);
    return { success: true };
  }
}
