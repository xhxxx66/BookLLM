/**
 * Tus 断点续传上传控制器
 *
 * Tus 协议流程：
 *   1. POST   /api/upload      — Creation: 客户端声明文件大小，服务端返回唯一上传 URL
 *   2. PATCH  /api/upload/:id  — Upload:   客户端分块发送数据，带 Upload-Offset 头
 *   3. HEAD   /api/upload/:id  — Resume:   断点恢复时查询已接收偏移量
 *
 * 上传完成后通过 POST_FINISH 事件触发 bookService.processUpload，与 Multer 入口汇合
 */
import { Controller, All, Req, Res } from '@nestjs/common';
import { Server, EVENTS } from '@tus/server';
import { FileStore } from '@tus/file-store';
import { Request, Response } from 'express';
import { join, extname } from 'path';
import * as fs from 'fs';
import { BookService } from './book.service';

const UPLOAD_DIR = join(process.cwd(), 'uploads');
const ALLOWED_EXTENSIONS = ['.epub', '.pdf', '.txt', '.md'];
const MAX_FILE_SIZE = 100 * 1024 * 1024;

@Controller()
export class UploadController {
  private readonly tusServer: Server;

  constructor(private readonly bookService: BookService) {
    this.tusServer = new Server({
      path: '/api/upload',
      datastore: new FileStore({ directory: UPLOAD_DIR }),
      maxSize: MAX_FILE_SIZE,
      // 创建上传时校验文件格式（在文件传输之前拦截）
      onUploadCreate: async (_req, upload) => {
        const filename = upload.metadata?.filename ?? '';
        const ext = extname(filename).toLowerCase();
        if (filename && !ALLOWED_EXTENSIONS.includes(ext)) {
          throw { status_code: 400, body: `Unsupported file format: ${ext}. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}` };
        }
        return { metadata: upload.metadata };
      },
    });

    // 上传完成回调：Tus 文件无扩展名，需要 rename 补上扩展名后交给 processUpload
    this.tusServer.on(EVENTS.POST_FINISH, async (_req, _res, upload) => {
      const filename = upload.metadata?.filename ?? 'unknown';
      const ext = extname(filename).toLowerCase();
      const tusPath = join(UPLOAD_DIR, upload.id);

      // Tus 存储的文件名是 upload.id（无扩展名），需要补上扩展名供后续 loader 识别格式
      const targetPath = tusPath + ext;
      try {
        fs.renameSync(tusPath, targetPath);
      } catch {
        // rename failed, use original path
      }
      const finalPath = fs.existsSync(targetPath) ? targetPath : tusPath;

      try {
        await this.bookService.processUpload(finalPath, filename);
      } catch {
        // best-effort processing
      }
    });
  }

  /** 处理 /api/upload 根路径（POST 创建上传） */
  @All('api/upload')
  handleUploadRoot(@Req() req: Request, @Res() res: Response) {
    return this.tusServer.handle(req, res);
  }

  /** 处理 /api/upload/:id 子路径（PATCH 续传 / HEAD 查询偏移量） */
  @All('api/upload/*path')
  handleUploadFile(@Req() req: Request, @Res() res: Response) {
    return this.tusServer.handle(req, res);
  }
}
