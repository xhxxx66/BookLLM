/**
 * Rerank 精排服务
 *
 * 在向量召回之后，调用外部 Rerank API（默认 DashScope gte-rerank-v2）
 * 对候选片段做交叉编码精排，显著提升检索准确率
 *
 * 降级策略：API 调用失败时按原始顺序返回，不阻塞主流程
 */
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface RerankResult {
  /** 原始文档在 documents 数组中的下标 */
  index: number;
  /** 交叉编码器计算的相关性得分 */
  relevance_score: number;
}

@Injectable()
export class RerankerService {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;

  constructor(private readonly config: ConfigService) {
    // 优先使用专用 DashScope Key，回退到 OpenAI Key
    this.apiKey = config.get<string>('DASHSCOPE_API_KEY') || config.get<string>('OPENAI_API_KEY')!;
    this.model = config.get<string>('RERANK_MODEL_NAME') || 'gte-rerank-v2';
    this.baseUrl = config.get<string>('RERANK_BASE_URL')
      || 'https://dashscope.aliyuncs.com/api/v1/services/rerank/text-rerank/text-rerank';
  }

  /**
   * 对候选文档按与 query 的相关性重新排序
   * @param query     用户问题
   * @param documents 候选文档内容列表（来自向量召回）
   * @param topN      返回精排后的前 N 条
   * @returns         按相关性降序排列的结果（含原始下标和得分）
   */
  async rerank(
    query: string,
    documents: string[],
    topN?: number,
  ): Promise<RerankResult[]> {
    if (documents.length === 0) return [];
    // 单条文档无需排序
    if (documents.length === 1) {
      return [{ index: 0, relevance_score: 1.0 }];
    }

    const effectiveTopN = topN ?? documents.length;

    try {
      const response = await fetch(this.baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          input: {
            query,
            documents,
          },
          parameters: {
            return_documents: false,
            top_n: effectiveTopN,
          },
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Rerank API error ${response.status}: ${errText}`);
      }

      const data = await response.json();
      const results: RerankResult[] = (data.output?.results || []).map(
        (item: any) => ({
          index: item.index,
          relevance_score: item.relevance_score,
        }),
      );

      return results;
    } catch (err) {
      // 降级：API 失败时按原始顺序返回，用递减分数模拟排名
      return documents.map((_, i) => ({ index: i, relevance_score: 1 - i * 0.01 }));
    }
  }
}
