/**
 * 书籍管理控制器（Multer 普通上传入口）
 *
 * 路由：
 *   POST   /api/books/upload  — 上传文件（Multer multipart）
 *   GET    /api/books         — 获取书籍列表
 *   GET    /api/books/:id     — 获取单本书籍状态
 *   DELETE /api/books/:id     — 删除书籍（含向量数据）
 */
import {
  Controller,
  Post,
  Get,
  Delete,
  Param,
  UploadedFile,
  UseInterceptors,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { v4 as uuidv4 } from 'uuid';
import { BookService } from './book.service';

/** 允许上传的文件扩展名白名单 */
const ALLOWED_EXTENSIONS = ['.epub', '.pdf', '.txt', '.md'];
/** 单文件大小上限：100MB */
const MAX_FILE_SIZE = 100 * 1024 * 1024;

@Controller('api/books')
export class BookController {
  constructor(private readonly bookService: BookService) {}

  /**
   * Multer 文件上传接口
   * 执行顺序：fileFilter（格式校验）→ limits（大小校验）→ diskStorage（uuid 重命名 + 落盘）→ 进入方法体
   * fileFilter 在文件写入磁盘前执行，不合法的文件不会落盘
   */
  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      // 存储策略：文件以 uuid 重命名后存入 uploads/，防止文件名冲突和路径穿越攻击
      storage: diskStorage({
        destination: join(process.cwd(), 'uploads'),
        filename: (_req, file, cb) => {
          const ext = extname(file.originalname).toLowerCase();
          cb(null, `${uuidv4()}${ext}`);
        },
      }),
      limits: { fileSize: MAX_FILE_SIZE },
      // 扩展名白名单校验，不在白名单内直接返回 400
      fileFilter: (_req, file, cb) => {
        const ext = extname(file.originalname).toLowerCase();
        if (!ALLOWED_EXTENSIONS.includes(ext)) {
          return cb(
            new BadRequestException(
              `不支持的文件格式: ${ext}。支持的格式: ${ALLOWED_EXTENSIONS.join(', ')}`,
            ),
            false,
          );
        }
        cb(null, true);
      },
    }),
  )
  async upload(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('请上传一个文件');
    }
    // 立即返回 processing 状态，后台异步执行解析 → 切分 → 向量化
    const meta = await this.bookService.processUpload(file.path, file.originalname);
    return { success: true, book: meta };
  }

  /** 获取所有书籍列表（按上传时间倒序） */
  @Get()
  listBooks() {
    return { books: this.bookService.getAllBooks() };
  }

  /** 获取单本书籍详情，前端轮询此接口检查处理状态（processing → ready / failed） */
  @Get(':id')
  getBook(@Param('id') id: string) {
    const book = this.bookService.getBook(id);
    if (!book) throw new NotFoundException('书籍未找到');
    return { book };
  }

  /** 删除书籍：先删 Milvus Collection，再删元数据 */
  @Delete(':id')
  async deleteBook(@Param('id') id: string) {
    const deleted = await this.bookService.deleteBook(id);
    if (!deleted) throw new NotFoundException('书籍未找到');
    return { success: true };
  }
}
