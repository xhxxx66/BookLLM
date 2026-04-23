/**
 * 向量数据库服务
 *
 * 核心职责：
 *   1. 管理 Per-Book Milvus Collection（建表、建索引、加载）
 *   2. 并发 Embedding + 批量写入向量
 *   3. 双路混合检索（Dense + BM25 Sparse）+ Rerank 精排
 */
import { Injectable, Inject, OnModuleInit } from '@nestjs/common';
import {
  MilvusClient,
  DataType,
  MetricType,
  IndexType,
  FunctionType,
} from '@zilliz/milvus2-sdk-node';
import { OpenAIEmbeddings } from '@langchain/openai';
import { RerankerService } from './reranker.service';

/** 向量维度，与 Embedding 模型输出维度对齐 */
const VECTOR_DIM = 1024;
/** Embedding API 并发数，防止并发过高被限流 */
const EMBEDDING_CONCURRENCY = 5;

export interface ChunkData {
  chapterNum: number;
  chunkIndex: number;
  content: string;
}

export interface SearchResult {
  id: string;
  chapter_num: number;
  index: number;
  content: string;
  score: number;
}

@Injectable()
export class VectorService implements OnModuleInit {
  /** 已初始化的 Collection 缓存，避免重复建表检查 */
  private readonly readyCollections = new Set<string>();

  constructor(
    @Inject('MILVUS_CLIENT') private readonly client: MilvusClient,
    @Inject('EMBEDDINGS') private readonly embeddings: OpenAIEmbeddings,
    private readonly reranker: RerankerService,
  ) {}

  /** 启动时验证 Milvus 连接，连接失败不阻塞启动（降级运行） */
  async onModuleInit() {
    try {
      await this.client.connectPromise;
    } catch {
      // Milvus connection failed — the app will start but RAG will not work until Milvus is available
    }
  }

  /** 将 bookId（uuid）转为合法的 Milvus Collection 名（替换 - 为 _） */
  private collectionName(bookId: string): string {
    return `book_${bookId.replace(/-/g, '_')}`;
  }

  // ═══════════════════ Per-book Collection 管理 ═══════════════════

  /**
   * 确保书籍对应的 Collection 存在并已加载
   *
   * Schema 设计：
   *   - id:            主键（章节号_chunk序号）
   *   - chapter_num:   章节号（EPUB 按章拆分，PDF/TXT 为 1）
   *   - chunk_index:   片段在章节内的序号
   *   - content:       原文内容（enable_analyzer: true 供 BM25 使用）
   *   - dense_vector:  1024 维稠密向量（OpenAI Embedding 生成）
   *   - sparse_vector: BM25 稀疏向量（Milvus BM25 Function 自动从 content 生成，无需手动计算）
   *
   * 索引：
   *   - dense_vector:  HNSW（余弦相似度，M=16，efConstruction=256）
   *   - sparse_vector: SPARSE_INVERTED_INDEX（BM25 度量）
   */
  private async ensureBookCollection(bookId: string): Promise<string> {
    const name = this.collectionName(bookId);

    if (this.readyCollections.has(name)) return name;

    const has = await this.client.hasCollection({ collection_name: name });
    if (!has.value) {
      await this.client.createCollection({
        collection_name: name,
        fields: [
          { name: 'id', data_type: DataType.VarChar, max_length: 200, is_primary_key: true },
          { name: 'chapter_num', data_type: DataType.Int32 },
          { name: 'chunk_index', data_type: DataType.Int32 },
          { name: 'content', data_type: DataType.VarChar, max_length: 10000, enable_analyzer: true },
          { name: 'dense_vector', data_type: DataType.FloatVector, dim: VECTOR_DIM },
          { name: 'sparse_vector', data_type: DataType.SparseFloatVector },
        ],
        // BM25 Function：插入数据时 Milvus 自动从 content 生成 sparse_vector
        functions: [
          {
            name: 'bm25_fn',
            type: FunctionType.BM25,
            input_field_names: ['content'],
            output_field_names: ['sparse_vector'],
            params: {},
          },
        ],
      });

      // 稠密向量索引：HNSW（高效近似最近邻搜索）
      await this.client.createIndex({
        collection_name: name,
        field_name: 'dense_vector',
        index_type: IndexType.HNSW,
        metric_type: MetricType.COSINE,
        params: { M: 16, efConstruction: 256 },
      });

      // 稀疏向量索引：倒排索引（BM25 关键词检索）
      await this.client.createIndex({
        collection_name: name,
        field_name: 'sparse_vector',
        index_type: 'SPARSE_INVERTED_INDEX' as any,
        metric_type: 'BM25' as any,
      });

    }

    // 将 Collection 加载到内存以支持搜索
    try {
      await this.client.loadCollection({ collection_name: name });
    } catch {
      // already loaded
    }

    this.readyCollections.add(name);
    return name;
  }

  // ═══════════════════ Embedding 并发控制 ═══════════════════

  /** 单条文本 → 1024 维向量 */
  async getEmbedding(text: string): Promise<number[]> {
    return this.embeddings.embedQuery(text);
  }

  /**
   * 并发池模式批量 embedding
   * 多个 worker 共享 cursor 指针竞争任务，最多 EMBEDDING_CONCURRENCY 个并发
   * 比逐条调用快约 5 倍，又不会因并发过高被 API 限流
   */
  private async embedBatchConcurrent(texts: string[]): Promise<number[][]> {
    const results: number[][] = new Array(texts.length);
    let cursor = 0;

    const worker = async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= texts.length) break;
        results[idx] = await this.getEmbedding(texts[idx]);
      }
    };

    const workers = Array.from(
      { length: Math.min(EMBEDDING_CONCURRENCY, texts.length) },
      () => worker(),
    );
    await Promise.all(workers);
    return results;
  }

  // ═══════════════════ 向量写入 ═══════════════════

  /**
   * 将文本 chunks 向量化后批量写入 Milvus
   * 每 20 条一批：先并发 embedding，再批量 insert
   * 注意：只需提供 dense_vector，sparse_vector 由 Milvus BM25 Function 自动生成
   */
  async insertChunks(bookId: string, chunks: ChunkData[]): Promise<number> {
    if (chunks.length === 0) return 0;

    const collName = await this.ensureBookCollection(bookId);
    const batchSize = 20;
    let totalInserted = 0;

    for (let i = 0; i < chunks.length; i += batchSize) {
      const batch = chunks.slice(i, i + batchSize);
      // 截断到 9900 字符，防止超过 Milvus content 字段的 max_length: 10000
      const texts = batch.map((c) => c.content.substring(0, 9900));
      const vectors = await this.embedBatchConcurrent(texts);

      const insertData = batch.map((chunk, j) => ({
        id: `${chunk.chapterNum}_${chunk.chunkIndex}`,
        chapter_num: chunk.chapterNum,
        chunk_index: chunk.chunkIndex,
        content: texts[j],
        dense_vector: vectors[j],
      }));

      const result = await this.client.insert({
        collection_name: collName,
        data: insertData,
      });
      totalInserted += Number(result.insert_cnt || 0);
    }
    return totalInserted;
  }

  // ═══════════════════ 双路召回 + Rerank 精排 ═══════════════════

  /**
   * RAG 检索主入口
   * 流程：混合召回（recallK = k*4）→ Rerank 精排 → 返回 Top-K
   * 如果混合检索失败，降级为纯稠密检索
   */
  async search(query: string, k = 5, bookId?: string): Promise<SearchResult[]> {
    if (!bookId) {
      return [];
    }

    const collName = this.collectionName(bookId);
    const has = await this.client.hasCollection({ collection_name: collName });
    if (!has.value) {
      return [];
    }

    try {
      await this.client.loadCollection({ collection_name: collName });
    } catch {
      // already loaded
    }

    // 多召回再精排：先召回 k*4 条候选，再由 Rerank 筛选出 Top-K
    const recallK = Math.min(k * 4, 20);
    let results: SearchResult[];

    try {
      results = await this.hybridSearch(collName, query, recallK);
    } catch {
      // 混合检索失败时降级为纯稠密检索（容错）
      results = await this.denseSearch(collName, query, recallK);
    }

    if (results.length <= 1) return results;

    // 调用 Rerank API 对候选片段做交叉编码精排
    const reranked = await this.reranker.rerank(
      query,
      results.map((r) => r.content),
      k,
    );

    const finalResults = reranked.map((rr) => ({
      ...results[rr.index],
      score: rr.relevance_score,
    }));

    return finalResults;
  }

  /**
   * 混合检索：稠密向量（语义） + 稀疏向量（BM25 关键词）双路召回
   * 使用 RRF（Reciprocal Rank Fusion）融合两路结果的排名
   */
  private async hybridSearch(
    collName: string,
    query: string,
    limit: number,
  ): Promise<SearchResult[]> {
    const queryVector = await this.getEmbedding(query);
    const outputFields = ['id', 'chapter_num', 'chunk_index', 'content'];

    const searchResult = await this.client.hybridSearch({
      collection_name: collName,
      data: [
        { anns_field: 'dense_vector', data: queryVector },   // 语义路：向量相似度
        { anns_field: 'sparse_vector', data: query },         // 关键词路：BM25（传原始文本）
      ],
      rerank: { strategy: 'rrf', params: { k: 60 } },        // RRF 融合，k=60 是平滑参数
      limit,
      output_fields: outputFields,
    });

    return (searchResult.results || []).map((item: any) => ({
      id: item.id,
      chapter_num: item.chapter_num,
      index: item.chunk_index,
      content: item.content,
      score: item.score,
    }));
  }

  /** 纯稠密检索（混合检索失败时的降级方案） */
  private async denseSearch(
    collName: string,
    query: string,
    limit: number,
  ): Promise<SearchResult[]> {
    const queryVector = await this.getEmbedding(query);

    const searchResult = await this.client.search({
      collection_name: collName,
      vector: queryVector,
      anns_field: 'dense_vector',
      limit,
      metric_type: MetricType.COSINE,
      output_fields: ['id', 'chapter_num', 'chunk_index', 'content'],
    });

    return (searchResult.results || []).map((item: any) => ({
      id: item.id,
      chapter_num: item.chapter_num,
      index: item.chunk_index,
      content: item.content,
      score: item.score,
    }));
  }

  // ═══════════════════ 删除 ═══════════════════

  /** 删除书籍的整个 Collection（per-book 架构下直接 drop） */
  async deleteByBookId(bookId: string): Promise<void> {
    const collName = this.collectionName(bookId);
    const has = await this.client.hasCollection({ collection_name: collName });
    if (has.value) {
      await this.client.dropCollection({ collection_name: collName });
    }
    this.readyCollections.delete(collName);
  }
}
