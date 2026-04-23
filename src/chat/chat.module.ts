import { Module } from '@nestjs/common';
import { MailerService } from '@nestjs-modules/mailer';
import { ChatController } from './chat.controller';
import { FilesController } from './files.controller';
import { AgentService } from './agent.service';
import { SessionService } from './session.service';
import { BookModule } from '../book/book.module';

@Module({
  imports: [BookModule],
  controllers: [ChatController, FilesController],
  providers: [
    SessionService,
    AgentService,
    {
      provide: 'MAILER_SERVICE',
      useExisting: MailerService,
    },
  ],
})
export class ChatModule {}
