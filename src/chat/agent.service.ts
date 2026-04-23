/**
 * Agent 服务 — 核心对话引擎
 *
 * 基于 LangChain bindTools 实现自定义 Agent 循环：
 *   1. 构建消息上下文（System Prompt + 摘要 + 历史 + 用户问题）
 *   2. 调用 LLM 流式生成
 *   3. 如果 LLM 返回 tool_calls → 执行工具 → 将结果注入消息 → 回到第 2 步
 *   4. 如果 LLM 返回纯文本（无 tool_calls）→ 对话结束
 *   5. 最多循环 MAX_ITERATIONS 次，防止无限工具调用
 *
 * 注册的工具：rag_retrieval（知识检索）、save_file（文件保存）、send_mail（邮件发送）
 */
import { Injectable, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChatOpenAI } from '@langchain/openai';
import { MailerService } from '@nestjs-modules/mailer';
import {
  BaseMessage,
  SystemMessage,
  HumanMessage,
  AIMessageChunk,
  ToolMessage,
  AIMessage,
} from '@langchain/core/messages';
import { Runnable } from '@langchain/core/runnables';
import { join } from 'path';

import { VectorService } from '../vector/vector.service';
import { BookService } from '../book/book.service';
import { SessionService, SessionData, SerializedMsg } from './session.service';
import { createRagRetrievalTool } from './tools/rag-retrieval.tool';
import { createSaveFileTool } from './tools/save-file.tool';
import { createSendMailTool } from './tools/send-mail.tool';

/** Agent 单次对话最大工具调用轮次，防止无限循环 */
const MAX_ITERATIONS = 10;
/** 触发会话摘要压缩的消息条数阈值 */
const MAX_HISTORY_MESSAGES = 20;
const SUMMARIZE_THRESHOLD = MAX_HISTORY_MESSAGES;
/** Agent save_file 工具的输出目录 */
const OUTPUT_DIR = join(process.cwd(), 'output');

@Injectable()
export class AgentService {
  private readonly model: ChatOpenAI;
  private readonly tools: any[];
  /** 工具名 → 工具实例的映射，用于 Agent 循环中按名字查找工具 */
  private readonly toolMap: Map<string, any>;
  /** 内存中的会话历史，key = sessionId */
  private readonly sessions = new Map<string, BaseMessage[]>();
  /** 会话元信息（关联的 bookId、压缩后的摘要） */
  private readonly sessionMeta = new Map<string, { bookId?: string; summary?: string }>();

  constructor(
    private readonly configService: ConfigService,
    private readonly vectorService: VectorService,
    private readonly bookService: BookService,
    private readonly sessionService: SessionService,
    @Inject('MAILER_SERVICE') private readonly mailerService: MailerService,
  ) {
    // 初始化 LLM（OpenAI 兼容接口）
    this.model = new ChatOpenAI({
      model: configService.get<string>('MODEL_NAME'),
      apiKey: configService.get<string>('OPENAI_API_KEY'),
      configuration: {
        baseURL: configService.get<string>('OPENAI_BASE_URL'),
      },
    });

    // 创建三个 Agent 工具
    const ragTool = createRagRetrievalTool(this.vectorService, this.bookService);
    const saveTool = createSaveFileTool(OUTPUT_DIR);
    const mailTool = createSendMailTool(
      this.mailerService,
      configService.get<string>('MAIL_FROM') || '',
      OUTPUT_DIR,
    );

    this.tools = [ragTool, saveTool, mailTool];
    this.toolMap = new Map();
    for (const t of this.tools) {
      this.toolMap.set(t.name, t);
    }

  }

  /**
   * 构建 System Prompt
   * - 指定了 bookId：以书籍原文为主、结合自身知识补充回答；问题与书籍完全无关时拒绝回答
   * - 未指定 bookId：通用模式，列出所有可用书籍供 LLM 选择
   */
  private getSystemPrompt(bookId?: string): string {
    if (bookId) {
      const book = this.bookService.getBook(bookId);
      if (book && book.status === 'ready') {
        return (
          `你是 NotebookLLM 智能助手，围绕用户上传的书籍《${book.name}》提供深度问答服务。\n\n` +
          `你拥有以下能力：\n` +
          `1. **知识检索** (rag_retrieval): 从书籍中检索相关内容片段\n` +
          `2. **文件保存** (save_file): 将总结、笔记等内容保存为本地文件\n` +
          `3. **邮件发送** (send_mail): 通过邮件发送文本或文件给指定收件人\n\n` +
          `回答策略：\n` +
          `- 回答问题时，先使用 rag_retrieval 检索书籍内容（book_id 为 "${book.id}"）\n` +
          `- 以检索到的原文片段为核心依据，同时结合你自身的知识进行解释、补充和延伸，让回答更完整、更有深度\n` +
          `- 明确区分哪些是书中的内容（可引用原文），哪些是你的补充分析，保持信息来源透明\n` +
          `- 如果检索到了相关片段但信息不够完整，可以结合自身知识合理补充，但要注明"根据书中内容并结合相关知识"\n` +
          `- 如果问题与书籍主题完全无关（例如向一本编程书籍提问烹饪方法），简短回答："这个问题与《${book.name}》的内容无关，我无法基于本书为您解答。"，不做额外展开\n` +
          `- 回答要准确、有条理，使用中文回答`
        );
      }
    }

    const bookList = this.bookService
      .getAllBooks()
      .filter((b) => b.status === 'ready')
      .map((b) => `- ${b.name} (book_id: ${b.id})`)
      .join('\n');

    return (
      `你是 NotebookLLM 智能助手，帮助用户管理和分析已上传的书籍文档。\n\n` +
      `你拥有以下能力：\n` +
      `1. **知识检索** (rag_retrieval): 从用户上传的书籍中检索相关内容来回答问题\n` +
      `2. **文件保存** (save_file): 将总结、笔记等内容保存为本地文件\n` +
      `3. **邮件发送** (send_mail): 通过邮件发送文本或文件给指定收件人\n\n` +
      `当前已上传的书籍：\n${bookList || '（暂无书籍）'}\n\n` +
      `回答策略：\n` +
      `- 当用户提问关于书籍内容的问题时，先使用 rag_retrieval 检索相关内容，再基于检索结果回答\n` +
      `- 以检索到的原文为核心依据，同时结合你自身的知识进行解释、补充和延伸\n` +
      `- 明确区分书中原文和你的补充分析，保持信息来源透明\n` +
      `- 使用 rag_retrieval 时务必提供 book_id 参数\n` +
      `- 如果问题与所有已上传书籍的主题完全无关，简短告知用户该问题超出了书籍内容的范围\n` +
      `- 当用户要求保存内容时，使用 save_file 将内容保存到本地\n` +
      `- 当用户要求发送邮件时，使用 send_mail 工具\n` +
      `- 回答要准确、有条理，使用中文回答`
    );
  }

  // ═══════════════════ 会话序列化 / 反序列化 ═══════════════════

  /** JSON → LangChain BaseMessage（从磁盘恢复会话时使用） */
  private deserializeMessages(msgs: SerializedMsg[]): BaseMessage[] {
    return msgs.map((m) =>
      m.role === 'human' ? new HumanMessage(m.content) : new AIMessage(m.content),
    );
  }

  /** LangChain BaseMessage → JSON（持久化时使用，只保留 human/ai 消息，工具消息不持久化） */
  private serializeMessages(msgs: BaseMessage[]): SerializedMsg[] {
    const result: SerializedMsg[] = [];
    for (const m of msgs) {
      if (m instanceof HumanMessage) {
        result.push({ role: 'human', content: m.content as string });
      } else if (m instanceof AIMessage) {
        result.push({ role: 'ai', content: m.content as string });
      }
    }
    return result;
  }

  // ═══════════════════ 会话管理 ═══════════════════

  /** 获取或创建会话：优先从内存取，其次从磁盘恢复，最后新建空会话 */
  getOrCreateSession(sessionId: string, bookId?: string): BaseMessage[] {
    if (!this.sessions.has(sessionId)) {
      const persisted = this.sessionService.load(sessionId);
      if (persisted) {
        const msgs = this.deserializeMessages(persisted.messages);
        this.sessions.set(sessionId, msgs);
        this.sessionMeta.set(sessionId, {
          bookId: persisted.bookId,
          summary: persisted.summary,
        });
      } else {
        this.sessions.set(sessionId, []);
        this.sessionMeta.set(sessionId, { bookId });
      }
    }
    return this.sessions.get(sessionId)!;
  }

  /** 将内存中的会话持久化到 JSON 文件 */
  private persistSession(sessionId: string): void {
    const history = this.sessions.get(sessionId);
    const meta = this.sessionMeta.get(sessionId);
    if (!history) return;

    const existing = this.sessionService.load(sessionId);
    const data: SessionData = {
      sessionId,
      bookId: meta?.bookId,
      summary: meta?.summary,
      messages: this.serializeMessages(history),
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.sessionService.save(data);
  }

  /** 获取会话数据（供 API 返回） */
  getSessionData(sessionId: string): SessionData | null {
    if (this.sessions.has(sessionId)) {
      const history = this.sessions.get(sessionId)!;
      const meta = this.sessionMeta.get(sessionId);
      const existing = this.sessionService.load(sessionId);
      return {
        sessionId,
        bookId: meta?.bookId,
        summary: meta?.summary,
        messages: this.serializeMessages(history),
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }
    return this.sessionService.load(sessionId);
  }

  /** 清除会话：内存 + 磁盘 */
  clearSession(sessionId: string) {
    this.sessions.delete(sessionId);
    this.sessionMeta.delete(sessionId);
    this.sessionService.delete(sessionId);
  }

  // ═══════════════════ 会话历史压缩 ═══════════════════

  /**
   * 调用 LLM 将较旧的对话历史压缩为一段摘要
   * 如果已有之前的摘要，会合并到新摘要中
   */
  private async summarizeOlderMessages(
    olderMessages: BaseMessage[],
    existingSummary?: string,
  ): Promise<string> {
    let conversationText = '';
    if (existingSummary) {
      conversationText += `[之前的对话摘要]: ${existingSummary}\n\n`;
    }
    for (const msg of olderMessages) {
      const role = msg instanceof HumanMessage ? '用户' : 'AI';
      conversationText += `${role}: ${msg.content}\n`;
    }

    const summaryPrompt = new SystemMessage(
      '你是一个对话摘要助手。请将以下对话历史压缩为一段简洁的中文摘要，保留关键问题、结论和重要细节。' +
        '摘要应当足够详细以便后续对话能理解上下文，但要尽可能精简。直接输出摘要内容，不要加任何前缀。',
    );
    const userMsg = new HumanMessage(conversationText);

    try {
      const result = await this.model.invoke([summaryPrompt, userMsg]);
      const summary = result.content as string;
      return summary;
    } catch {
      return existingSummary || '';
    }
  }

  /**
   * 会话历史超过阈值（20条）时自动压缩
   * 策略：将前半段消息用 LLM 摘要，只保留后半段 + 摘要
   * 目的：控制上下文 Token 长度，降低 LLM 调用成本
   */
  private async compressIfNeeded(sessionId: string): Promise<void> {
    const history = this.sessions.get(sessionId);
    const meta = this.sessionMeta.get(sessionId);
    if (!history || history.length <= SUMMARIZE_THRESHOLD) return;

    const splitIndex = Math.floor(history.length / 2);
    const olderHalf = history.slice(0, splitIndex);
    const newerHalf = history.slice(splitIndex);

    const summary = await this.summarizeOlderMessages(olderHalf, meta?.summary);

    this.sessions.set(sessionId, newerHalf);
    if (meta) {
      meta.summary = summary;
    } else {
      this.sessionMeta.set(sessionId, { summary });
    }

  }

  // ═══════════════════ Agent 核心对话循环 ═══════════════════

  /**
   * Agent 对话主方法（AsyncGenerator，支持流式输出）
   *
   * 循环流程：
   *   1. 将 System Prompt + 历史摘要 + 对话历史 + 当前问题组装为消息列表
   *   2. 调用 LLM.stream() 流式生成
   *   3. 如果输出包含 tool_calls → 执行工具 → 将 ToolMessage 追加到消息 → 继续循环
   *   4. 如果输出为纯文本 → 流式 yield 每个 chunk → 持久化 → 结束
   *   5. 最多 MAX_ITERATIONS 次循环（防止 LLM 无限调用工具）
   *
   * @param sessionId  会话 ID
   * @param query      用户问题
   * @param bookId     可选，指定书籍 ID（严格模式）
   * @param signal     AbortSignal，客户端断开时中止生成
   */
  async *chat(
    sessionId: string,
    query: string,
    bookId?: string,
    signal?: AbortSignal,
  ): AsyncIterable<string> {
    const history = this.getOrCreateSession(sessionId, bookId);
    const meta = this.sessionMeta.get(sessionId);

    // bindTools：将工具的 Zod Schema 传给 LLM，使其能通过 Function Calling 调用工具
    const modelWithTools: Runnable<BaseMessage[], AIMessage> = this.model.bindTools(this.tools);

    // 组装完整消息上下文
    const messages: BaseMessage[] = [
      new SystemMessage(this.getSystemPrompt(bookId)),
    ];

    // 如果有历史摘要，作为额外的 System Message 注入
    if (meta?.summary) {
      messages.push(
        new SystemMessage(`以下是之前对话的摘要，请参考：\n${meta.summary}`),
      );
    }

    messages.push(...history, new HumanMessage(query));

    history.push(new HumanMessage(query));
    let collectedContent = '';

    // ─── Agent 循环：LLM 生成 → 检查 tool_calls → 执行工具 → 重新生成 ───
    let iterations = 0;
    while (iterations < MAX_ITERATIONS) {
      if (signal?.aborted) {
        break;
      }
      iterations++;

      // 流式调用 LLM
      const stream = await modelWithTools.stream(messages);
      let fullAIMessage: AIMessageChunk | null = null;

      // 逐 chunk 读取流式输出
      for await (const chunk of stream as AsyncIterable<AIMessageChunk>) {
        if (signal?.aborted) break;
        fullAIMessage = fullAIMessage ? fullAIMessage.concat(chunk) : chunk;
        // 只有非 tool_call 的内容才流式输出给前端
        const hasToolCallChunk =
          !!fullAIMessage.tool_call_chunks && fullAIMessage.tool_call_chunks.length > 0;
        if (!hasToolCallChunk && chunk.content) {
          collectedContent += chunk.content as string;
          yield chunk.content as string;
        }
      }

      // 中止或空响应：保存已生成的内容后退出
      if (signal?.aborted || !fullAIMessage) {
        if (collectedContent) {
          history.push(new AIMessage(collectedContent));
          this.persistSession(sessionId);
        }
        return;
      }

      messages.push(fullAIMessage);

      // 无 tool_calls → 纯文本回答，对话结束
      const toolCalls = fullAIMessage.tool_calls ?? [];
      if (toolCalls.length === 0) {
        history.push(new AIMessage(fullAIMessage.content as string));
        await this.compressIfNeeded(sessionId);
        this.persistSession(sessionId);
        return;
      }

      // ─── 有 tool_calls → 逐个执行工具 ───
      const toolLabels: Record<string, string> = {
        rag_retrieval: '正在检索知识库...',
        save_file: '正在保存文件...',
        send_mail: '正在发送邮件...',
      };

      for (const toolCall of toolCalls) {
        if (signal?.aborted) break;
        const toolCallId = toolCall.id || '';
        const toolName = toolCall.name;
        // 向前端发送工具执行状态标记（前端据此显示 loading 提示）
        yield `\n\n[TOOL_STATUS]${toolLabels[toolName] || `正在执行 ${toolName}...`}[/TOOL_STATUS]`;

        const toolInstance = this.toolMap.get(toolName);
        if (!toolInstance) {
          messages.push(
            new ToolMessage({ content: `工具 ${toolName} 不存在`, name: toolName, tool_call_id: toolCallId }),
          );
          continue;
        }

        try {
          const result = await toolInstance.invoke(toolCall.args);
          // 将工具执行结果作为 ToolMessage 追加到消息列表，下一轮循环 LLM 会据此生成回答
          messages.push(
            new ToolMessage({ content: String(result), name: toolName, tool_call_id: toolCallId }),
          );
        } catch (err) {
          const errorMsg = `工具执行失败: ${err.message}`;
          messages.push(
            new ToolMessage({ content: errorMsg, name: toolName, tool_call_id: toolCallId }),
          );
        }
      }
      // 工具执行完毕，回到 while 循环顶部，LLM 根据工具结果继续生成
    }

    if (!signal?.aborted) {
      yield '\n\n[达到最大工具调用次数限制]';
    }
  }
}
