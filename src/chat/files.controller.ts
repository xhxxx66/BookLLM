/**
 * 文件管理控制器
 *
 * 管理 Agent save_file 工具保存到 output/ 目录的文件
 *
 * 路由：
 *   GET    /api/files             — 列出所有已保存文件
 *   GET    /api/files/:filename   — 下载指定文件
 *   DELETE /api/files/:filename   — 删除指定文件
 */
import {
  Controller,
  Get,
  Delete,
  Param,
  Res,
  NotFoundException,
} from '@nestjs/common';
import { Response } from 'express';
import { join } from 'path';
import * as fs from 'fs';
import * as path from 'path';

const OUTPUT_DIR = join(process.cwd(), 'output');

@Controller('api/files')
export class FilesController {
  /** 列出 output/ 下所有文件，按创建时间倒序 */
  @Get()
  listFiles() {
    if (!fs.existsSync(OUTPUT_DIR)) {
      return { files: [] };
    }
    const entries = fs.readdirSync(OUTPUT_DIR);
    const files = entries
      .map((name) => {
        const filePath = join(OUTPUT_DIR, name);
        try {
          const stat = fs.statSync(filePath);
          if (!stat.isFile()) return null;
          return {
            filename: name,
            size: stat.size,
            createdAt: stat.birthtime.toISOString(),
          };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => new Date(b!.createdAt).getTime() - new Date(a!.createdAt).getTime());

    return { files };
  }

  /** 下载文件（path.basename 防止路径穿越） */
  @Get(':filename')
  downloadFile(@Param('filename') filename: string, @Res() res: Response) {
    const safeName = path.basename(filename);
    const filePath = join(OUTPUT_DIR, safeName);

    if (!fs.existsSync(filePath)) {
      throw new NotFoundException(`文件不存在: ${safeName}`);
    }

    res.download(filePath, safeName);
  }

  /** 删除文件 */
  @Delete(':filename')
  deleteFile(@Param('filename') filename: string) {
    const safeName = path.basename(filename);
    const filePath = join(OUTPUT_DIR, safeName);

    if (!fs.existsSync(filePath)) {
      throw new NotFoundException(`文件不存在: ${safeName}`);
    }

    fs.unlinkSync(filePath);
    return { success: true };
  }
}
