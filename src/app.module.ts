/**
 * 根模块 — 组装所有功能模块
 *
 * 模块依赖关系：
 *   ConfigModule（全局配置） → VectorModule（向量数据库） → BookModule（文档管理） → ChatModule（对话 Agent）
 *   MailerModule（SMTP 邮件）被 ChatModule 中的 send_mail 工具消费
 */
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MailerModule } from '@nestjs-modules/mailer';
import { BookModule } from './book/book.module';
import { ChatModule } from './chat/chat.module';
import { VectorModule } from './vector/vector.module';

@Module({
  imports: [
    // 全局配置：从 .env 读取环境变量，所有模块均可注入 ConfigService
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),

    // SMTP 邮件模块：异步读取 .env 中的 MAIL_* 配置
    MailerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        transport: {
          host: config.get('MAIL_HOST'),
          port: Number(config.get('MAIL_PORT')),
          secure: config.get<string>('MAIL_SECURE') === 'true',
          auth: {
            user: config.get<string>('MAIL_USER'),
            pass: config.get<string>('MAIL_PASS'),
          },
        },
        defaults: {
          from: config.get<string>('MAIL_FROM'),
        },
      }),
    }),

    VectorModule,  // 向量数据库（@Global，全局可用）
    BookModule,    // 文档上传、解析、切分
    ChatModule,    // 对话 Agent、会话管理、文件管理
  ],
})
export class AppModule {}
