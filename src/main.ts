/**
 * 应用启动入口
 * 职责：创建 NestJS 应用实例，配置中间件（body parser、CORS），确保运行时目录存在
 */
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { join } from 'path';
import * as fs from 'fs';
import type { Request, Response, NextFunction } from 'express';

async function bootstrap() {
  // 禁用 NestJS 默认 body 解析，改用自定义中间件以兼容 Tus 断点续传
  const app = await NestFactory.create(AppModule, { bodyParser: false });

  const { json, urlencoded } = await import('express');

  /**
   * 自定义 body 解析中间件：
   * - /api/upload 路径直接跳过，交给 Tus Server 处理原始二进制流
   * - 其余路由正常解析 JSON 和 URL-encoded body
   */
  const skipUpload = (req: Request, _res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/upload')) return next();
    json({ limit: '10mb' })(req, _res, (err?: any) => {
      if (err) return next(err);
      urlencoded({ extended: true, limit: '10mb' })(req, _res, next);
    });
  };
  app.use(skipUpload);

  // 配置 CORS，暴露 Tus 协议所需的自定义响应头
  app.enableCors({
    exposedHeaders: [
      'Upload-Offset',
      'Upload-Length',
      'Upload-Metadata',
      'Tus-Resumable',
      'Tus-Version',
      'Tus-Extension',
      'Tus-Max-Size',
      'Location',
    ],
  });

  // 确保运行时目录存在：uploads（文件上传暂存）、output（Agent 保存的文件）
  for (const dir of ['uploads', 'output']) {
    const p = join(process.cwd(), dir);
    if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
  }

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
}
bootstrap();
