/**
 * 文件保存工具 — Agent 通过 Function Calling 调用
 *
 * 功能：将 LLM 生成的内容（总结、笔记等）保存为本地文件到 output/ 目录
 * 安全：通过 path.basename 过滤路径分隔符，防止路径穿越写入任意位置
 */
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import * as fs from 'fs';
import * as path from 'path';

export function createSaveFileTool(outputDir: string) {
  const schema = z.object({
    filename: z
      .string()
      .describe('保存的文件名，例如: summary.txt, notes.md, report.html'),
    content: z.string().describe('要保存的文本内容'),
  });

  return tool(
    async ({ filename, content }: { filename: string; content: string }) => {
      try {
        // 安全校验：只允许简单文件名，不允许包含路径分隔符或 ..
        const safeName = path.basename(filename);
        if (safeName !== filename || filename.includes('..')) {
          return '文件名不合法，请使用简单的文件名（不包含路径分隔符）';
        }

        const filePath = path.join(outputDir, safeName);
        if (!fs.existsSync(outputDir)) {
          fs.mkdirSync(outputDir, { recursive: true });
        }

        fs.writeFileSync(filePath, content, 'utf-8');
        const size = Buffer.byteLength(content, 'utf-8');
        return `文件已保存成功！\n文件名: ${safeName}\n路径: ${filePath}\n大小: ${size} 字节`;
      } catch (err) {
        return `文件保存失败: ${err.message}`;
      }
    },
    {
      name: 'save_file',
      description:
        '将文本内容保存为本地文件。' +
        '可以保存总结、笔记、提取的内容等到本地。' +
        '支持 .txt, .md, .html 等文本格式。',
      schema,
    },
  );
}
