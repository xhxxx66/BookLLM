/**
 * 邮件发送工具 — Agent 通过 Function Calling 调用
 *
 * 功能：通过 SMTP 发送邮件，支持纯文本/HTML 正文，可附带 output/ 目录下已保存的文件
 * 典型工作流：用户要求"把这段总结发到我邮箱" → Agent 先调 save_file 保存 → 再调 send_mail 发送附件
 */
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { MailerService } from '@nestjs-modules/mailer';
import * as fs from 'fs';
import * as path from 'path';

export function createSendMailTool(
  mailerService: MailerService,
  defaultFrom: string,
  outputDir: string,
) {
  const schema = z.object({
    to: z.string().describe('收件人邮箱地址，例如: user@example.com'),
    subject: z.string().describe('邮件主题'),
    text: z.string().describe('邮件正文内容（纯文本）'),
    html: z.string().optional().describe('邮件HTML内容（可选，用于富文本格式）'),
    attachmentFilename: z
      .string()
      .optional()
      .describe('要附带的文件名（可选，必须是已保存在output目录的文件）'),
  });

  return tool(
    async ({
      to,
      subject,
      text,
      html,
      attachmentFilename,
    }: {
      to: string;
      subject: string;
      text: string;
      html?: string;
      attachmentFilename?: string;
    }) => {
      try {
        const mailOptions: any = {
          to,
          subject,
          text,
          html: html ?? `<pre>${text}</pre>`,
          from: defaultFrom,
        };

        // 如果指定了附件，从 output/ 目录读取
        if (attachmentFilename) {
          const safeName = path.basename(attachmentFilename);
          const filePath = path.join(outputDir, safeName);
          if (!fs.existsSync(filePath)) {
            return `附件文件不存在: ${safeName}。请先使用 save_file 工具保存文件。`;
          }
          mailOptions.attachments = [
            {
              filename: safeName,
              path: filePath,
            },
          ];
        }

        await mailerService.sendMail(mailOptions);
        const attachInfo = attachmentFilename ? `，附件: ${attachmentFilename}` : '';
        return `邮件发送成功！\n收件人: ${to}\n主题: ${subject}${attachInfo}`;
      } catch (err) {
        return `邮件发送失败: ${err.message}`;
      }
    },
    {
      name: 'send_mail',
      description:
        '发送电子邮件。可以发送文本内容或附带已保存的文件作为附件。' +
        '需要提供收件人邮箱、主题和正文内容。' +
        '如果需要发送附件，请先用 save_file 保存文件，然后填写 attachmentFilename。',
      schema,
    },
  );
}
