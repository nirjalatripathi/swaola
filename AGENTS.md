# Swaola – AI Development Instructions

## 1. Project Overview

Swaola is an AI-powered document intelligence platform designed primarily for students.

Users can upload PDF documents, ask questions about their contents, and receive AI-generated answers supported by document and page citations.

The project uses Retrieval-Augmented Generation (RAG).

Read these documents before implementing features:

- `docs/requirements.md`
- `docs/architecture.md`
- `docs/database-design.md`

## 2. Technology Stack

### Frontend
- React
- TypeScript
- Tailwind CSS

### Backend
- Node.js
- Express.js
- TypeScript

### Database
- MongoDB Atlas
- MongoDB Atlas Vector Search

### AI
- External LLM API.
- Multilingual embedding model.

## 3. Coding Standards

- Use TypeScript throughout the project.
- Write clean, readable, maintainable code.
- Use meaningful variable and function names.
- Avoid unnecessary code duplication.
- Keep functions focused on one responsibility.
- Use reusable components.
- Avoid overly complicated implementations.
- Follow consistent formatting and naming conventions.

## 4. Project Structure

Keep frontend and backend separate.

Frontend responsibilities:
- UI components.
- Pages.
- Layouts.
- Hooks.
- API services.
- State management.

Backend responsibilities:
- Routes.
- Controllers.
- Models.
- Middleware.
- Services.
- Configuration.
- Validation.
- Background jobs.

Do not put the entire application inside one file.

## 5. Backend Development Rules

- Keep routes, controllers, and services separate.
- Put business logic inside service modules.
- Validate incoming requests.
- Use centralized error handling.
- Use appropriate HTTP status codes.
- Never trust ownerId provided by the frontend.
- Derive authenticated user identity from the verified authentication token.
- Check resource ownership before accessing private data.

## 6. Frontend Development Rules

- Use reusable React components.
- Prefer functional components and React hooks.
- Use TypeScript types and interfaces.
- Keep API communication inside service modules.
- Display meaningful loading and error states.
- Build responsive interfaces for mobile and desktop.
- Avoid putting API keys or database credentials in frontend code.

## 7. Security Rules

- Hash passwords securely.
- Protect private routes.
- Validate and sanitize user input.
- Validate uploaded PDF files.
- Enforce user-level data isolation.
- Keep secrets in environment variables.
- Never commit `.env` files.
- Never expose API keys, passwords, or database credentials.
- Apply ownership filters to database and vector searches.

## 8. AI and RAG Rules

- Preserve PDF page numbers during text extraction.
- Keep document chunks associated with their source documents.
- Store embeddings consistently with their model and dimensions.
- Retrieve relevant content before generating answers.
- Ground answers in retrieved document content.
- Do not invent citations.
- If evidence is insufficient, clearly tell the user.
- Never mix document data belonging to different users.

## 9. Testing Rules

- Write tests for important business logic.
- Test authentication and authorization.
- Test document upload validation.
- Test ownership restrictions.
- Test PDF processing.
- Test AI response and citation handling.
- Fix errors before moving to the next major feature.

## 10. Development Workflow

Follow these rules when making changes:

1. Read the relevant project documentation.
2. Understand the existing folder structure.
3. Explain the proposed implementation before making significant changes.
4. Work on one feature at a time.
5. Avoid generating the entire application in one request.
6. Explain important code and technical decisions in beginner-friendly language.
7. Run relevant tests and builds after implementation.
8. Report modified files and any remaining issues.
9. Ask before deleting files, changing major architecture, or performing destructive operations.

## 11. Beginner-Friendly Guidance

The project owner is learning full-stack development.

When explaining implementations:
- Explain what each important file does.
- Explain why a technology or library is being used.
- Explain important code in simple language.
- Avoid assuming advanced technical knowledge.
- Give step-by-step instructions for terminal commands.
- Do not skip important setup steps.

## 12. Git Rules

- Keep the main branch stable.
- Use feature branches for major features.
- Make small, meaningful commits.
- Never commit secrets or private documents.
- Do not push, merge, or delete branches without explicit approval.

## 13. Important Instruction

Do not generate the entire application at once.

Build Swaola incrementally, following the requirements, architecture, and database design.

Always prioritize correctness, security, simplicity, and maintainability.