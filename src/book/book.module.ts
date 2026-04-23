import { Module } from '@nestjs/common';
import { BookService } from './book.service';
import { BookController } from './book.controller';
import { UploadController } from './upload.controller';
import { DocumentLoaderService } from './document-loader.service';

@Module({
  controllers: [BookController, UploadController],
  providers: [BookService, DocumentLoaderService],
  exports: [BookService],
})
export class BookModule {}
