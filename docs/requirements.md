# Swaola – Product Requirements Document (PRD)

**Product Name:** Swaola  
**Product Type:** AI-Powered Document Intelligence Platform  
**Target Audience:** Students and learners  
**Project Stage:** MVP Development

---

## 1. Product Overview

Swaola is an AI-powered document assistant that helps students understand, explore, and learn from their study materials.

Users can upload PDF documents such as textbooks, lecture notes, assignments, and research papers. They can then ask questions about their documents and receive AI-generated answers based on the actual content.

Unlike a general-purpose AI chatbot, Swaola focuses on providing answers grounded in uploaded documents, including document names and page references.

## 2. Problem Statement

Students often struggle with:
- Finding specific information in lengthy PDFs.
- Understanding difficult topics in textbooks and lecture notes.
- Revising large amounts of study material.
- Connecting information across multiple documents.
- Knowing which pages support an answer.

Swaola aims to make studying more efficient through AI-powered document search and question answering.

## 3. Target Users

Primary users:
- University and college students.
- School students.
- Self-learners.
- Researchers and academic readers.

## 4. Core Features (MVP)

### 4.1 User Authentication
- User registration.
- User login and logout.
- Secure password storage.
- Protected user accounts.

### 4.2 Dashboard
- Personalized dashboard.
- Overview of uploaded documents.
- Workspace management.
- Recent conversations.
- Document processing status.

### 4.3 Workspace Management
- Create workspaces for different subjects.
- Rename and delete workspaces.
- Organize documents by workspace.
- Keep conversations associated with workspaces.

### 4.4 PDF Management
- Upload PDF documents.
- Validate file type and size.
- Extract text from PDFs.
- Preserve page numbers.
- Display document processing status.
- Delete uploaded documents.

### 4.5 AI-Powered Document Chat
- Ask questions about uploaded documents.
- Generate answers using relevant document content.
- Support multiple documents within a workspace.
- Maintain conversation history.
- Display relevant document references and page numbers.
- Inform users when the uploaded documents do not contain sufficient information.

### 4.6 Multilingual Support
- Support English questions and answers.
- Support Nepali questions and answers.
- Retrieve relevant information across English and Nepali content where supported by the selected AI and embedding models.

### 4.7 Conversation History
- Save conversations.
- View previous conversations.
- Continue existing conversations.
- Delete conversations.

## 5. AI and RAG Technology

Swaola will use Retrieval-Augmented Generation (RAG).

The process:

1. User uploads a PDF.
2. The backend extracts text while preserving page numbers.
3. Extracted text is divided into smaller chunks.
4. An embedding model converts chunks into numerical vectors.
5. Chunks and their embeddings are stored in a vector-search-compatible database.
6. User asks a question.
7. The question is converted into an embedding.
8. Relevant document chunks are retrieved.
9. The retrieved content is provided to an AI language model.
10. The AI generates an answer grounded in the retrieved content.
11. The answer is displayed with document and page citations.

## 6. Technology Stack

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
- External AI API for language generation.
- Multilingual embedding model.

### Other Technologies
- JWT authentication.
- PDF text extraction.
- Cloud-based file storage.
- Git and GitHub.
- Cursor IDE.

## 7. Future Features (After MVP)

- Automatic document summaries.
- AI-generated quizzes.
- Flashcard generation.
- Document comparison.
- Study notes generation.
- Export answers and notes.
- Usage analytics.
- Improved multilingual support.

## 8. Security Requirements

- Hash passwords before storing them.
- Protect private routes.
- Validate uploaded files.
- Restrict file access to document owners.
- Ensure users can only access their own workspaces and documents.
- Store API keys and secrets in environment variables.
- Never expose private credentials in frontend code or GitHub.
- Validate and sanitize user input.

## 9. MVP Success Criteria

The MVP will be considered successful when a user can:

1. Register and log in.
2. Create a workspace.
3. Upload a PDF.
4. Wait for document processing to complete.
5. Ask questions about the uploaded PDF.
6. Receive relevant answers based on document content.
7. See accurate document and page references.
8. View previous conversations.
9. Use the application with English and Nepali questions, subject to model support.

## 10. Project Goal

Build a functional, secure, maintainable, and user-friendly AI document assistant that demonstrates practical full-stack development, database design, document processing, vector search, and AI integration.