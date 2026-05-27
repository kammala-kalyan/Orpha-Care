# OrphaCare: A Comprehensive Rare Disease Knowledge and Guidance Platform
**Final Year Project / Thesis Documentation**

---

## 1. Introduction

### 1.1 Objective of the Application
OrphaCare is a dedicated health-tech platform designed to provide structured, accessible, and verified information regarding rare diseases in India and globally. The primary objective is to bridge the knowledge gap for patients (general users), pharmaceutical professionals, and medical practitioners by offering a centralized repository of diseases, symptom guidance, regulatory workflows, and AI-powered assistance. 

### 1.2 Problem Statement
Rare diseases affect millions globally, yet information regarding symptoms, clinical presentations, diagnosis, treatment, and regulatory drug approvals remains fragmented, highly technical, and difficult to access. Patients struggle to find comprehensible guidance, while pharmaceutical professionals lack a centralized system to track regulatory compliance and specific drug development stages for rare genetic disorders. 

### 1.3 Existing System Limitations
- **Fragmented Data:** Medical documents are scattered across multiple health organization websites.
- **Inaccessible Formats:** Information is often locked in dense, unstructured PDF or DOCX formats that are difficult to read on mobile devices.
- **Lack of Role-Based Context:** Existing platforms provide the same dense medical text to both a distressed patient and a specialized pharma researcher.
- **Static Information:** Lack of AI-driven interactive querying to help users understand complex medical jargon.

### 1.4 Proposed System
OrphaCare proposes a dynamic, role-based web application with an advanced Document Parsing Engine (DOCX to AST), transforming unstructured medical documents into structured, mobile-responsive knowledge graphs. It introduces an intelligent Symptom Checker, Regulatory Flowchart tracking for pharma professionals, and a Gemini-powered AI Assistant to provide context-aware, grounded responses.

### 1.5 Scope of the Project
- **User Personas:** Admin, General User, Pharma Professional.
- **Key Deliverables:** 
  - Automated DOCX parsing and structural extraction.
  - Role-based content delivery.
  - Interactive AI chatbot restricted to verified platform data (RAG approach).
  - Cloud-based media management (Cloudinary).
  - Symptom analysis and guidance.

---

## 2. System Architecture & Technologies

### 2.1 Technology Stack (MERN / Node-Vanilla Stack)
OrphaCare employs a highly optimized, decoupled architecture prioritizing speed and structural integrity over bloated client-side frameworks.
- **Frontend Framework:** Vanilla HTML5, CSS3, JavaScript (ES6+). Uses custom component-based DOM manipulation, ensuring minimal bundle size and lightning-fast execution.
- **Backend Framework:** Node.js with Express.js.
- **Database:** MongoDB (via Mongoose ODM).
- **Authentication:** JSON Web Tokens (JWT) & bcryptjs for password hashing.
- **Third-party Integrations:**
  - **Cloudinary:** For scalable, optimized image hosting.
  - **Google Gemini SDK:** For context-aware AI chat capabilities.
  - **Mammoth & Cheerio:** For server-side DOCX to HTML conversion and DOM parsing.
  - **Multer:** For secure multipart/form-data upload handling.

### 2.2 System Architecture
OrphaCare utilizes a **Client-Server Architecture** with a **RESTful API** backend. 
- **Presentation Layer:** Uses highly modular CSS variables to dynamically shift themes and layouts based on user roles (e.g., hiding sidebars for General Users, showing full dashboards for Admins).
- **Business Logic Layer:** Express controllers handle file validation, AST (Abstract Syntax Tree) generation, schema validation, and AI prompt engineering.
- **Data Access Layer:** Mongoose models with pre-save hooks (e.g., automatic slug generation) and optimized Text Indexes for rapid full-text search.

---

## 3. Database Design & Schemas

The database architecture is built on MongoDB, optimized for read-heavy operations and dynamic content schemas.

### 3.1 `users` Collection
- **Purpose:** Manages authentication and role-based access control.
- **Important Fields:** `fullName`, `email` (Unique, Indexed), `password` (Hashed), `role` (Enum: "general", "pharma", "admin"), `profileImage`.
- **Optimization:** Email is indexed for fast login queries.

### 3.2 `diseases` Collection (Core Knowledge Graph)
- **Purpose:** Stores structured information about rare diseases parsed from uploaded documents.
- **Important Fields:** 
  - `disease` (String, Indexed)
  - `slug` (String, Unique, Sparse) - Used for SEO-friendly routing (`/disease/cystic-fibrosis`).
  - `targetAudience` (Enum: "pharma", "general")
  - `known` (Mixed) - Maps to standard medical headers (symptoms, treatment, causes, diagnosis).
  - `html` (String) - Full converted HTML fallback.
  - `ast` (Mixed) - Abstract Syntax Tree of the document for pure structural rendering.
  - `isLargeDocument` (Boolean) - Flag to trigger pagination/streaming on the frontend to prevent memory bloat.
- **Indexes:** 
  - Compound Text Index on `{ disease: "text", rawText: "text" }` for $text search. This reduces search complexity to O(log n) compared to O(n) regex searches.

### 3.3 Guidance & Regulatory Collections
- **`guidance_statics`**: Stores structured regulatory guidance documents.
- **`symptom_datasets`**: Stores uploaded Excel data for symptom matrices.
- **`regulatory_docs` & `regulatory_flowcharts`**: Track drug approval pipelines.

---

## 4. Detailed Module Explanation

### 4.1 Authentication & Authorization Module
- **Functionality:** Secure user registration, login, and token-based session management.
- **Technical Implementation:** Uses `bcrypt.js` for one-way password hashing. Upon successful login, the server issues a JWT. The frontend utilizes a `safeStorage` wrapper around `localStorage` to prevent `SecurityError` crashes on mobile devices.
- **Role-Based Access Control (RBAC):** Middleware (`checkAdmin`, `authenticateToken`) protects routes. The frontend dynamically toggles CSS classes (`body[data-role="pharma"]`) to instantly hide/show unauthorized UI elements, providing a seamless UX without redundant network requests.

### 4.2 Document Parsing & AST Engine (Advanced Implementation)
- **Functionality:** Converts uploaded medical DOCX files into a structured database format.
- **Technical Implementation:** 
  1. **Upload:** Multer handles the `.docx` file in memory/disk.
  2. **Conversion:** `mammoth.js` converts the DOCX to raw HTML. Inline images are intercepted as buffers and streamed directly to Cloudinary, replacing local paths with secure CDNs.
  3. **AST Generation (`lib/docxAst.js`):** Cheerio parses the HTML. The engine intelligently groups paragraphs under `h1`-`h6` tags to create an Abstract Syntax Tree (Sections -> Headings -> Paragraphs/Lists). 
  4. **Data Extraction:** Heuristics map custom document headers (e.g., "Clinical Features") to standardized database keys (`known.symptoms`).
- **Advantage:** By rendering an AST instead of raw `innerHTML`, the frontend is protected against XSS and ensures perfect CSS styling consistency regardless of how the original Word document was formatted.

### 4.3 Full-Text Search Engine
- **Functionality:** Allows users to find diseases instantly by name or internal document content.
- **Technical Implementation:** Utilizes MongoDB's `$text` index. The frontend debounces user input to prevent API spam. It searches both the `disease` title and the `rawText` field extracted from the DOCX.

### 4.4 OrphaCare AI Chatbot (Gemini Integration)
- **Functionality:** A contextual AI assistant embedded in disease detail pages.
- **Technical Implementation:** 
  - Retrieves the specific `Disease` document from MongoDB.
  - Sends a constructed prompt containing the user's query AND the document's `rawText` to the Google Gemini 1.5 Flash API.
  - System prompts strictly bound the AI to *only* answer using the provided context, preventing hallucinations and ensuring medical safety.
- **UI:** Features a floating chat widget on desktop and a stacked drawer on mobile, with typing indicators and conversational history.

### 4.5 Admin Dashboard & Impersonation
- **Functionality:** Allows admins to upload datasets, manage users, and view platform metrics.
- **Advanced Feature:** "Impersonation Mode". Admins can toggle between "General" and "Pharma" views in the sidebar to preview exactly how the UI and content filtering look to those user tiers without logging out.

---

## 5. User Workflow & UI/UX Design

### 5.1 User Flow
1. **Landing/Auth Overlay:** The user encounters an animated heartbeat loading screen, followed by a sleek login/register card.
2. **Role Selection:** During registration, users self-identify as General or Pharma.
3. **Dashboard/Home:** 
   - Non-admins see a clean, horizontally-navigated UI with quick-access cards.
   - Admins see a comprehensive vertical sidebar with document upload controls.
4. **Disease Navigation:** Users search or browse diseases. Selecting a disease loads the parsed AST natively into the browser.
5. **AI Interaction:** Users can ask specific questions about the disease via the floating AI button.

### 5.2 Responsive UI/UX Considerations
- **Mobile-First Paradigm:** Utilizes CSS Flexbox/Grid and media queries. Sidebars convert into sliding hamburger menus on devices < 768px.
- **Premium Aesthetics:** Employs a cohesive color palette (OrphaCare Green: `#0d9d74`), glassmorphism effects, subtle hover states, and smooth transitions to provide a SaaS-tier experience.
- **DOM Stability:** The Single Page Application (SPA) logic (`app.js`) aggressively manages view visibility (`hidden` attributes) rather than destroying/recreating DOM nodes, ensuring immediate tab switching.

---

## 6. Advanced Technical Optimizations (Inferred & Explicit)

1. **Large Document Handling:** 
   - *Problem:* Parsing a 100-page DOCX can crash the browser's memory.
   - *Solution:* The backend calculates `Buffer.byteLength`. If it exceeds `HTML_SIZE_THRESHOLD` (500KB), it flags `isLargeDocument: true`. The frontend can then choose to paginate the AST rendering.
2. **Race-Condition Prevention via Slugs:** 
   - *Problem:* Two admins uploading documents with slightly different cases ("Cystic fibrosis" vs "Cystic Fibrosis") creating duplicates.
   - *Solution:* The `slug` generator normalizes strings into lowercase-hyphenated keys, acting as the deterministic `upsert` key in MongoDB.
3. **Storage Optimization:** 
   - Local storage is bypassed for images. All DOCX inline images are streamed asynchronously to Cloudinary, and the local file is unlinked, ensuring the server disk never fills up.

---

## 7. Project Evaluation

### 7.1 Advantages
- **Highly Scalable:** The decoupled frontend and stateless JWT authentication allow the backend to be horizontally scaled effortlessly.
- **Data Integrity:** The AST parsing guarantees that visual rendering remains uniform, preventing messy Word document formatting from breaking the UI.
- **Contextual Intelligence:** The AI assistant provides immense value by acting as an immediate, grounded medical glossary.

### 7.2 Limitations
- The AST parser relies on standard heading formatting in DOCX files. Highly irregular documents (e.g., entirely table-based layouts without headings) may parse into flat structures.
- The AI responses are dependent on the Gemini API's uptime and rate limits.

### 7.3 Future Enhancements
- **Multi-lingual Support:** Integrating auto-translation pipelines for the parsed AST to serve regional Indian languages.
- **Vector Database Integration:** Upgrading the AI from simple context-injection to an advanced RAG (Retrieval-Augmented Generation) pipeline using Pinecone/Weaviate for cross-document querying.
- **Patient Community Forums:** Adding secure, anonymized discussion boards linked to specific disease profiles.

---

## 8. Conclusion
OrphaCare successfully demonstrates the intersection of modern web engineering, document parsing algorithms, and generative AI. By abstracting the complexity of medical documents into structured data and layering an intelligent, role-aware user interface on top, it provides a robust, scalable solution to the rare disease information gap. The project fulfills all architectural goals, showcasing advanced proficiency in full-stack development, database optimization, and UX design.
