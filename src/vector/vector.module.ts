/**
 * 向量数据库模块（@Global 全局模块）
 *
 * 通过工厂模式创建两个核心单例并全局导出：
 *   - MILVUS_CLIENT: Milvus 向量数据库客户端
 *   - EMBEDDINGS:    OpenAI 兼容的 Embedding 模型（1024 维）
 *
 * 被 BookModule（写入向量）和 ChatModule（检索向量）共同消费
 */
import { Module, Global } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MilvusClient } from '@zilliz/milvus2-sdk-node';
import { OpenAIEmbeddings } from '@langchain/openai';
import { VectorService } from './vector.service';
import { RerankerService } from './reranker.service';

@Global()
@Module({
  providers: [
    VectorService,
    RerankerService,
    {
      // Milvus 客户端：根据地址前缀自动判断是否启用 SSL（兼容 Zilliz Cloud）
      provide: 'MILVUS_CLIENT',
      useFactory: (config: ConfigService) => {
        const address = config.get<string>('MILVUS_ADDRESS')!;
        return new MilvusClient({
          address,
          token: config.get<string>('MILVUS_TOKEN'),
          ssl: address.startsWith('https://'),
        });
      },
      inject: [ConfigService],
    },
    {
      // Embedding 模型：使用 OpenAI 兼容接口，输出 1024 维向量（与 Milvus schema 对齐）
      provide: 'EMBEDDINGS',
      useFactory: (config: ConfigService) => {
        return new OpenAIEmbeddings({
          apiKey: config.get<string>('OPENAI_API_KEY'),
          model: config.get<string>('EMBEDDING_MODEL_NAME'),
          configuration: {
            baseURL: config.get<string>('OPENAI_BASE_URL'),
          },
          dimensions: 1024,
        });
      },
      inject: [ConfigService],
    },
  ],
  exports: [VectorService, RerankerService, 'MILVUS_CLIENT', 'EMBEDDINGS'],
})
export class VectorModule {}
