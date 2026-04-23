/**
 * RAG 检索工具 — Agent 通过 Function Calling 调用
 *
 * 功能：从指定书籍的 Milvus Collection 中检索与问题相关的内容片段
 * 链路：book_id/book_name 定位书籍 → vectorService.search（混合召回 + Rerank）→ 格式化结果返回给 LLM
 *
 * Zod Schema 会被传给 LLM 作为 Function 定义，LLM 据此决定参数填充
 */
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { VectorService } from '../../vector/vector.service';
import { BookService } from '../../book/book.service';

export function createRagRetrievalTool(
  vectorService: VectorService,
  bookService: BookService,
) {
  // Zod Schema 定义工具参数，describe 内容会作为参数说明传给 LLM
  const schema = z.object({
    query: z.string().describe('用户的问题或搜索关键词'),
    book_name: z
      .string()
      .optional()
      .describe('要搜索的书名，如果用户指定了某本书则填写'),
    book_id: z
      .string()
      .optional()
      .describe('要搜索的书籍ID（优先使用，由系统自动提供）'),
    top_k: z
      .number()
      .int()
      .min(1)
      .max(10)
      .optional()
      .describe('返回的相关片段数量，默认5'),
  });

  return tool(
    async ({ query, book_name, book_id, top_k }: {
      query: string;
      book_name?: string;
      book_id?: string;
      top_k?: number;
    }) => {
      try {
        // 优先使用 book_id，其次通过 book_name 查找
        let targetBookId = book_id;

        if (!targetBookId && book_name) {
          const found = bookService.findBookByName(book_name);
          if (found) {
            targetBookId = found.id;
          } else {
            return `没有找到名为"${book_name}"的书籍。请检查书名是否正确。`;
          }
        }

        if (!targetBookId) {
          return '未指定要搜索的书籍。请提供书名或书籍ID。';
        }

        const book = bookService.getBook(targetBookId);
        const bookLabel = book?.name ?? targetBookId;

        // 调用向量服务检索（内部执行：混合召回 → Rerank 精排）
        const results = await vectorService.search(query, top_k ?? 5, targetBookId);

        if (results.length === 0) {
          return '没有找到与问题相关的内容。请尝试用不同的关键词提问。';
        }

        // 格式化检索结果，返回给 LLM 作为 context 生成回答
        const formatted = results
          .map(
            (item, i) =>
              `[片段${i + 1}] (相关度: ${(item.score * 100).toFixed(1)}%)\n` +
              `章节: 第${item.chapter_num}章\n` +
              `内容: ${item.content}`,
          )
          .join('\n\n---\n\n');

        return (
          `从《${bookLabel}》中通过双路召回 + 重排序，检索到 ${results.length} 个相关片段：\n\n` +
          formatted
        );
      } catch (err) {
        return `检索失败: ${err.message}`;
      }
    },
    {
      name: 'rag_retrieval',
      description:
        '从已上传的书籍中检索与问题相关的内容片段。' +
        '使用双路召回（语义向量搜索 + BM25关键词搜索）并通过重排序模型精排结果。' +
        '当用户提问关于书籍内容的问题时使用此工具。' +
        '必须提供 book_id 或 book_name 来指定搜索哪本书。',
      schema,
    },
  );
}
