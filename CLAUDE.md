# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

UIGen is an AI-powered React component generator. Users describe components via chat, and Claude generates JSX code that renders in a live preview. All generated code lives in a **virtual file system** (nothing written to disk). Anonymous users can try it without auth; registered users get project persistence via SQLite/Prisma.

## Commands

```bash
npm run setup        # Install deps + generate Prisma client + run migrations
npm run dev          # Start dev server (Next.js + Turbopack, port 3000)
npm run build        # Production build
npm run lint         # ESLint
npm run test         # Run all tests (vitest, watch mode)
npx vitest run       # Run tests once (CI-style)
npx vitest run src/lib/__tests__/file-system.test.ts  # Run a single test file
npm run db:reset     # Reset SQLite database
```

The dev server requires `NODE_OPTIONS='--require ./node-compat.cjs'` (already wired into npm scripts).

## Architecture

### Request Flow

1. User sends a chat message → `ChatProvider` (`src/lib/contexts/chat-context.tsx`) calls `/api/chat` via Vercel AI SDK's `useChat`
2. `POST /api/chat` (`src/app/api/chat/route.ts`) streams responses using `streamText` with two tools: `str_replace_editor` and `file_manager`
3. Tool calls modify a server-side `VirtualFileSystem` instance; the client-side `FileSystemProvider` (`src/lib/contexts/file-system-context.tsx`) mirrors changes via `onToolCall`
4. `PreviewFrame` (`src/components/preview/PreviewFrame.tsx`) transforms JSX → browser-executable JS using `@babel/standalone`, creates blob URLs and an import map, then renders in an iframe

### Key Abstractions

- **VirtualFileSystem** (`src/lib/file-system.ts`): In-memory tree of `FileNode` objects. Supports CRUD, rename, serialize/deserialize. Used both server-side (in the API route) and client-side (in React context). The generated project's entry point is always `/App.jsx`.
- **JSX Transformer** (`src/lib/transform/jsx-transformer.ts`): Babel-based transform that builds import maps, resolves `@/` aliases to blob URLs, loads third-party packages from esm.sh, and injects CSS. The `createPreviewHTML` function assembles the full preview document.
- **AI Tools** (`src/lib/tools/`): `str_replace_editor` (view/create/replace/insert in virtual files) and `file_manager` (rename/delete). These are Vercel AI SDK tool definitions operating on VirtualFileSystem.
- **Mock Provider** (`src/lib/provider.ts`): When `ANTHROPIC_API_KEY` is absent, a `MockLanguageModel` returns canned responses so the app runs without an API key. Production uses `claude-haiku-4-5`.

### Layout

- `/` — anonymous users see `MainContent` directly; authenticated users redirect to their latest project
- `/[projectId]` — authenticated project view (same `MainContent` component)
- `MainContent` (`src/app/main-content.tsx`) — resizable split layout: chat panel (left) + preview/code panel (right)

### Auth

JWT-based auth using `jose` (`src/lib/auth.ts`), passwords hashed with `bcrypt`. Anonymous users can work without signing in; their work is tracked client-side (`src/lib/anon-work-tracker.ts`).

### Database

SQLite via Prisma. Schema at `prisma/schema.prisma`. Two models: `User` and `Project`. Project stores messages and virtual FS data as JSON strings.

## Tech Stack Details

- Next.js 15 App Router with Turbopack
- React 19
- Tailwind CSS v4 (via `@tailwindcss/postcss`)
- Vercel AI SDK (`ai` + `@ai-sdk/anthropic`)
- shadcn/ui components in `src/components/ui/` (configured via `components.json`)
- Tests: Vitest + React Testing Library + jsdom
- Path alias: `@/` maps to `src/`
