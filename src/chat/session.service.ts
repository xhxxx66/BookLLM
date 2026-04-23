/**
 * 会话持久化服务
 *
 * 将对话历史以 JSON 文件形式存储在 data/sessions/ 目录下
 * 每个会话一个文件，文件名为 sessionId（特殊字符替换为 _）
 */
import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

/** 序列化后的消息格式（只保留 human/ai，不存储 tool 消息） */
export interface SerializedMsg {
  role: 'human' | 'ai';
  content: string;
}

/** 持久化的会话数据结构 */
export interface SessionData {
  sessionId: string;
  bookId?: string;
  /** LLM 生成的历史摘要（会话压缩后产生） */
  summary?: string;
  messages: SerializedMsg[];
  createdAt: string;
  updatedAt: string;
}

const SESSIONS_DIR = path.join(process.cwd(), 'data', 'sessions');

@Injectable()
export class SessionService {
  constructor() {
    if (!fs.existsSync(SESSIONS_DIR)) {
      fs.mkdirSync(SESSIONS_DIR, { recursive: true });
    }
  }

  /** 将 sessionId 转为安全的文件路径（过滤特殊字符防止路径穿越） */
  private filePath(sessionId: string): string {
    const safe = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(SESSIONS_DIR, `${safe}.json`);
  }

  /** 从磁盘加载会话数据 */
  load(sessionId: string): SessionData | null {
    const fp = this.filePath(sessionId);
    try {
      if (fs.existsSync(fp)) {
        const raw = fs.readFileSync(fp, 'utf-8');
        return JSON.parse(raw) as SessionData;
      }
    } catch {
      // best-effort load
    }
    return null;
  }

  /** 将会话数据写入磁盘 */
  save(data: SessionData): void {
    const fp = this.filePath(data.sessionId);
    try {
      data.updatedAt = new Date().toISOString();
      fs.writeFileSync(fp, JSON.stringify(data, null, 2), 'utf-8');
    } catch {
      // best-effort save
    }
  }

  /** 删除会话文件 */
  delete(sessionId: string): void {
    const fp = this.filePath(sessionId);
    try {
      if (fs.existsSync(fp)) {
        fs.unlinkSync(fp);
      }
    } catch {
      // best-effort delete
    }
  }

  /** 创建空会话数据（工厂方法） */
  createEmpty(sessionId: string, bookId?: string): SessionData {
    return {
      sessionId,
      bookId,
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }
}
