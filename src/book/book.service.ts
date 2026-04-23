/**
 * 书籍业务服务
 *
 * 核心职责：
 *   1. 管理书籍元数据（内存 Map + JSON 文件持久化）
 *   2. 编排异步处理流程：加载文档 → 切分 → 向量化入库
 *   3. 维护处理状态机：processing → ready / failed
 */
import { Injectable, OnModuleInit } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { VectorService, ChunkData } from '../vector/vector.service';
import { DocumentLoaderService } from './document-loader.service';
import * as path from 'path';
import * as fs from 'fs';

/** 书籍元数据持久化路径 */
const META_FILE = path.join(process.cwd(), 'data', 'books-meta.json');

export interface BookMeta {
  id: string;
  name: string;
  originalName: string;
  uploadTime: string;
  /** processing: 解析中 | ready: 可检索 | failed: 处理失败 */
  status: 'processing' | 'ready' | 'failed';
  chunkCount: number;
  errorMessage?: string;
}

@Injectable()
export class BookService implements OnModuleInit {
  /** 内存中的书籍元数据缓存，key = bookId */
  private readonly books = new Map<string, BookMeta>();

  constructor(
    private readonly vectorService: VectorService,
    private readonly documentLoader: DocumentLoaderService,
  ) {}

  /** 应用启动时从磁盘恢复元数据 */
  async onModuleInit() {
    this.loadFromDisk();
  }

  /** 从 JSON 文件恢复书籍元数据到内存 Map */
  private loadFromDisk() {
    try {
      if (fs.existsSync(META_FILE)) {
        const raw = fs.readFileSync(META_FILE, 'utf-8');
        const arr: BookMeta[] = JSON.parse(raw);
        for (const meta of arr) {
          this.books.set(meta.id, meta);
        }
      }
    } catch {
      // best-effort restore
    }
  }

  /** 将内存中的元数据持久化到 JSON 文件 */
  private saveToDisk() {
    try {
      const dir = path.dirname(META_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const arr = Array.from(this.books.values());
      fs.writeFileSync(META_FILE, JSON.stringify(arr, null, 2), 'utf-8');
    } catch {
      // best-effort persist
    }
  }

  /**
   * 上传入口（Multer 和 Tus 都调用此方法）
   * 先创建 processing 状态的元数据并立即返回，后台异步执行耗时的解析和向量化
   * 前端通过轮询 GET /api/books/:id 检查状态变化
   */
  async processUpload(filePath: string, originalName: string): Promise<BookMeta> {
    const bookId = uuidv4();
    const bookName = path.parse(originalName).name;

    const meta: BookMeta = {
      id: bookId,
      name: bookName,
      originalName,
      uploadTime: new Date().toISOString(),
      status: 'processing',
      chunkCount: 0,
    };
    this.books.set(bookId, meta);
    this.saveToDisk();

    // 异步处理：不阻塞 HTTP 响应，失败时更新状态为 failed
    this.processAsync(bookId, filePath, bookName).catch((err) => {
      const m = this.books.get(bookId);
      if (m) {
        m.status = 'failed';
        m.errorMessage = err.message;
        this.saveToDisk();
      }
      this.cleanupUploadedFile(filePath);
    });

    return meta;
  }

  /**
   * 异步处理管线：文档加载 → 文本切分 → 向量化写入 Milvus
   * 完成后状态更新为 ready，并清理上传的临时文件
   */
  private async processAsync(bookId: string, filePath: string, bookName: string) {
    // Step 1: 根据文件格式加载文档并切分为 chunks
    const documentChunks = await this.documentLoader.loadAndChunk(filePath);

    if (documentChunks.length === 0) {
      throw new Error('No text content could be extracted from the file');
    }

    const vectorChunks: ChunkData[] = documentChunks.map((chunk) => ({
      chapterNum: chunk.chapterNum,
      chunkIndex: chunk.chunkIndex,
      content: chunk.content,
    }));

    // Step 2: 批量 embedding + 写入 Milvus（含建表建索引）
    const insertedCount = await this.vectorService.insertChunks(bookId, vectorChunks);

    // Step 3: 更新状态为 ready
    const meta = this.books.get(bookId);
    if (meta) {
      meta.status = 'ready';
      meta.chunkCount = insertedCount;
      this.saveToDisk();
    }

    this.cleanupUploadedFile(filePath);
  }

  getBook(bookId: string): BookMeta | undefined {
    return this.books.get(bookId);
  }

  /** 按书名模糊查找（Agent 工具中通过 book_name 定位书籍时使用） */
  findBookByName(name: string): BookMeta | undefined {
    for (const meta of this.books.values()) {
      if (meta.name === name && meta.status === 'ready') return meta;
    }
    return undefined;
  }

  /** 获取所有书籍，按上传时间倒序 */
  getAllBooks(): BookMeta[] {
    return Array.from(this.books.values()).sort(
      (a, b) => new Date(b.uploadTime).getTime() - new Date(a.uploadTime).getTime(),
    );
  }

  /** 删除书籍：先 drop Milvus Collection，再删除内存和磁盘元数据 */
  async deleteBook(bookId: string): Promise<boolean> {
    const meta = this.books.get(bookId);
    if (!meta) return false;

    try {
      await this.vectorService.deleteByBookId(bookId);
    } catch {
      // vector deletion failed, removing metadata anyway
    }

    this.books.delete(bookId);
    this.saveToDisk();
    return true;
  }

  /** 尽力清理已上传的临时文件（处理完成或失败后调用） */
  cleanupUploadedFile(filePath: string) {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // best-effort cleanup
    }
  }
}
