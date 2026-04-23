/**
 * 文档加载与切分服务
 *
 * 支持格式：EPUB、PDF、TXT、Markdown
 * 核心流程：根据扩展名路由到对应 loader → 提取纯文本 → RecursiveCharacterTextSplitter 递归切分
 */
import { Injectable } from '@nestjs/common';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import { EPubLoader } from '@langchain/community/document_loaders/fs/epub';
import * as fs from 'fs';
import * as path from 'path';

/** 每个 chunk 的目标字符数 */
const CHUNK_SIZE = 500;
/** 相邻 chunk 的重叠字符数，避免语义在切分边界被截断 */
const CHUNK_OVERLAP = 100;

export interface DocumentChunk {
  chapterNum: number;
  chunkIndex: number;
  content: string;
}

@Injectable()
export class DocumentLoaderService {
  /**
   * 递归文本切分器
   * 按优先级尝试 \n\n → \n → 空格 → 单字符 分割，尽量在段落/句子边界切分
   * chunkOverlap 保证相邻片段有 100 字符重叠，减少语义断裂
   */
  private readonly splitter = new RecursiveCharacterTextSplitter({
    chunkSize: CHUNK_SIZE,
    chunkOverlap: CHUNK_OVERLAP,
  });

  /**
   * 统一入口：根据文件扩展名路由到对应的 loader
   * 加载前会检查文件是否存在和是否为空
   */
  async loadAndChunk(filePath: string): Promise<DocumentChunk[]> {
    if (!fs.existsSync(filePath)) {
      throw new Error('上传的文件不存在或已被删除，请重新上传');
    }

    const stat = fs.statSync(filePath);
    if (stat.size === 0) {
      throw new Error('上传的文件为空文件（0 字节），请检查文件内容');
    }

    const ext = path.extname(filePath).toLowerCase();
    switch (ext) {
      case '.epub':
        return this.loadEpub(filePath);
      case '.pdf':
        return this.loadPdf(filePath);
      case '.txt':
      case '.md':
        return this.loadText(filePath);
      default:
        throw new Error(`不支持的文件格式: ${ext}，支持的格式: .epub, .pdf, .txt, .md`);
    }
  }

  /**
   * 读取文本文件并处理 BOM（字节顺序标记）
   * 支持 UTF-16 LE / UTF-16 BE / UTF-8 BOM，防止文件开头出现隐藏乱码字符影响 embedding 质量
   */
  private readTextFileWithBOM(filePath: string): string {
    const buffer = fs.readFileSync(filePath);

    // UTF-16 LE: FF FE
    if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
      return buffer.slice(2).toString('utf16le');
    }
    // UTF-16 BE: FE FF → 需要手动字节交换转为 LE 才能用 Node 的 utf16le 解码
    if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
      const swapped = Buffer.alloc(buffer.length - 2);
      for (let i = 2; i < buffer.length - 1; i += 2) {
        swapped[i - 2] = buffer[i + 1];
        swapped[i - 1] = buffer[i];
      }
      return swapped.toString('utf16le');
    }
    // UTF-8 BOM: EF BB BF
    if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
      return buffer.slice(3).toString('utf-8');
    }

    return buffer.toString('utf-8');
  }

  /**
   * EPUB 加载：按章节拆分后逐章切分
   * splitChapters: true 让 EPubLoader 把每一章作为独立 Document 返回
   * 每个 chunk 记录 chapterNum，检索时可以告知用户内容来源章节
   */
  private async loadEpub(filePath: string): Promise<DocumentChunk[]> {
    try {
      const loader = new EPubLoader(filePath, { splitChapters: true });
      const documents = await loader.load();

      const allChunks: DocumentChunk[] = [];
      for (let chapterIndex = 0; chapterIndex < documents.length; chapterIndex++) {
        const chapter = documents[chapterIndex];
        if (!chapter.pageContent || chapter.pageContent.trim().length === 0) continue;
        const chunks = await this.splitter.splitText(chapter.pageContent);
        for (let i = 0; i < chunks.length; i++) {
          allChunks.push({ chapterNum: chapterIndex + 1, chunkIndex: i, content: chunks[i] });
        }
      }

      if (allChunks.length === 0) {
        throw new Error('EPUB 文件中没有可提取的文本内容，可能文件已损坏或为纯图片书籍');
      }

      return allChunks;
    } catch (err) {
      if (err.message?.includes('没有可提取')) throw err;
      throw new Error(`EPUB 解析失败: ${err.message}。请确认文件是有效的 EPUB 格式`);
    }
  }

  /**
   * PDF 加载：pdf-parse 提取全部文本后整体切分
   * PDF 没有天然章节结构，chapterNum 统一为 1
   */
  private async loadPdf(filePath: string): Promise<DocumentChunk[]> {
    try {
      const pdfParse = require('pdf-parse');
      const buffer = fs.readFileSync(filePath);
      const data = await pdfParse(buffer);
      const text: string = data.text;

      if (!text || text.trim().length === 0) {
        throw new Error('PDF 文件中没有可提取的文本，可能是扫描件或纯图片 PDF');
      }

      const chunks = await this.splitter.splitText(text);
      const allChunks: DocumentChunk[] = chunks.map((content, i) => ({
        chapterNum: 1,
        chunkIndex: i,
        content,
      }));
      return allChunks;
    } catch (err) {
      if (err.message?.includes('没有可提取')) throw err;
      throw new Error(`PDF 解析失败: ${err.message}。请确认文件是有效的 PDF 格式`);
    }
  }

  /**
   * TXT / Markdown 加载：处理 BOM 后整体切分
   * chapterNum 统一为 1
   */
  private async loadText(filePath: string): Promise<DocumentChunk[]> {
    try {
      const text = this.readTextFileWithBOM(filePath);

      if (!text || text.trim().length === 0) {
        throw new Error('文本文件内容为空');
      }

      const chunks = await this.splitter.splitText(text);
      const allChunks: DocumentChunk[] = chunks.map((content, i) => ({
        chapterNum: 1,
        chunkIndex: i,
        content,
      }));
      return allChunks;
    } catch (err) {
      if (err.message?.includes('内容为空')) throw err;
      throw new Error(`文本文件读取失败: ${err.message}`);
    }
  }
}
