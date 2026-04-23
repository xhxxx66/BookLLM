# NotebookLLM

A NotebookLLM-like Agent built with NestJS + LangChain + Milvus.

Upload books (EPUB/PDF/TXT/Markdown), the system will vectorize and store them. Then you can:

- **Ask questions** about the uploaded books (RAG-powered Q&A)
- **Save files** — ask the AI to save summaries or notes to local files
- **Send emails** — send text or file attachments via email

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | NestJS 11 + Express |
| LLM / Embeddings | LangChain + ChatOpenAI compatible API |
| Vector Database | Milvus / Zilliz Cloud |
| Agent Tools | LangChain `tool()` + `bindTools` |
| File Upload | Multer |
| Email | `@nestjs-modules/mailer` + nodemailer |
| Frontend | Vanilla HTML/CSS/JS (served statically) |
| Doc Loaders | EPubLoader, pdf-parse, TextLoader |

## Setup

1. Install dependencies:

```bash
pnpm install
```

2. Copy `.env.example` to `.env` and fill in your credentials:

```bash
cp .env.example .env
```

3. Start the development server:

```bash
pnpm run start:dev
```

4. Open http://localhost:3000 in your browser.

## Project Structure

```
notebook-llm/
├── public/              # Frontend static files
│   └── index.html       # Single-page UI
├── src/
│   ├── main.ts          # App entry point
│   ├── app.module.ts    # Root module
│   ├── book/            # Book upload & document processing
│   │   ├── book.module.ts
│   │   ├── book.controller.ts
│   │   ├── book.service.ts
│   │   └── document-loader.service.ts
│   ├── chat/            # Agent & chat endpoints
│   │   ├── chat.module.ts
│   │   ├── chat.controller.ts
│   │   ├── agent.service.ts
│   │   └── tools/
│   │       ├── rag-retrieval.tool.ts
│   │       ├── save-file.tool.ts
│   │       └── send-mail.tool.ts
│   └── vector/          # Milvus vector storage
│       ├── vector.module.ts
│       └── vector.service.ts
├── uploads/             # Uploaded files (gitignored)
├── output/              # Saved files (gitignored)
├── .env.example
└── package.json
```

## API Endpoints

| Method | Path | Description |
|---|---|---|
| POST | `/api/books/upload` | Upload a book file |
| GET | `/api/books` | List all books |
| GET | `/api/books/:id` | Get book status |
| DELETE | `/api/books/:id` | Delete a book |
| GET (SSE) | `/api/chat/stream?query=...&sessionId=...` | Chat with streaming |
| POST | `/api/chat/message` | Chat (non-streaming) |
| DELETE | `/api/chat/session/:sessionId` | Clear session history |
