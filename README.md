# ResumeATS Analyzer

ResumeATS Analyzer is a web application for comparing a PDF resume with a target job description. It combines a deterministic keyword-overlap score with a Gemini-generated skills comparison and optimization report. Users can create an account, sign in, and run an analysis from the browser.

> The score is a lightweight keyword coverage estimate. It is not an assessment from a commercial applicant tracking system, a hiring decision, or a guarantee of interview outcomes.

## What the application does

1. A visitor creates an account or signs in.
2. The user opens **Your Resumes**, pastes a job description, and chooses a PDF resume (up to 5 MB).
3. The browser sends the PDF and job description to the authenticated API.
4. The API extracts selectable text from the PDF, calculates keyword overlap, and requests a structured comparison from Google Gemini 2.5 Flash.
5. The page displays the score, resume skills, job description skills, missing and additional skills, optimization tips, and an overall assessment.

The uploaded resume is held in memory while it is processed. The current analysis route does not save the resume or report to MongoDB. The `Resume` model exists but is not used by the current routes or controller, so there is no persistent resume history.

## Features

- Email and password registration and login.
- Password hashing with bcrypt and JWT-based API authentication.
- PDF-only resume uploads with a 5 MB upload limit and a 20-page parsing limit.
- Text extraction using `pdfjs-dist`.
- A transparent keyword coverage score: unique alphabetic words of at least three letters from the job description that also occur in the resume, divided by the number of unique job-description words.
- Gemini 2.5 Flash structured output for skill lists, gaps, optimization tips, and an overall assessment.
- React single-page interface with home, login, registration, contact, and protected analysis routes.

The keyword score is intentionally simple: it does not understand context, seniority, experience duration, synonyms, or formatting. The AI report considers common skill equivalents, but its output can still be incomplete or inaccurate. Review suggestions and only include truthful information in a resume.

## Technology

| Area | Technology |
| --- | --- |
| Frontend | React 19, Vite 7, React Router 7, CSS |
| Backend | Node.js (ES modules), Express 4 |
| Database | MongoDB through Mongoose (accounts are persisted) |
| Authentication | bcryptjs, JSON Web Tokens |
| Resume processing | Multer memory storage, PDF.js |
| AI analysis | Google Gemini 2.5 Flash REST API |

## Repository layout

```text
.
├── client/
│   ├── index.html
│   ├── vite.config.js
│   └── src/
│       ├── App.jsx                 # Application routes and layout
│       ├── main.jsx                # React and browser router entry point
│       └── components/             # Home, auth, analysis, contact, navigation
├── server/
│   ├── server.js                   # Express app and MongoDB startup
│   ├── routes/                     # /auth and /resume endpoints
│   ├── controllers/                # Authentication and analysis request handlers
│   ├── middleware/                 # JWT verification and PDF upload handling
│   ├── models/                     # Mongoose User and Resume schemas
│   └── utils/                      # PDF parsing, keywords, score, Gemini client
├── package.json                    # Root dependency metadata
└── README.md
```

## Requirements

- Node.js 18 or newer (a current LTS release is recommended).
- npm.
- A MongoDB instance, local or hosted.
- A Google Gemini API key with access to Gemini 2.5 Flash.

## Local development

### 1. Install dependencies

Run each install command from the corresponding package directory:

```bash
cd server
npm install

cd ../client
npm install
```

### 2. Configure the backend

Create `server/.env` (this file should not be committed):

```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/resumeats
JWT_SECRET=replace-with-a-long-random-secret
GEMINI_API_KEY=your-gemini-api-key
```

`MONGODB_URI`, `JWT_SECRET`, and `GEMINI_API_KEY` are required for the intended application flow. The backend loads environment variables with `dotenv`. Keep secrets on the server and out of the frontend build.

### 3. Start the backend

```bash
cd server
npm start
```

The API listens on port `5000` by default. `GET /` returns a small JSON health response after the server has connected to MongoDB.

### 4. Start the frontend

In another terminal:

```bash
cd client
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`). The frontend uses `http://localhost:5000` as its default API base URL.

To use a different API origin, create `client/.env` before starting or building the frontend:

```env
VITE_API_URL=https://api.example.com
```

`VITE_API_URL` is public configuration and is embedded in the client bundle. Do not put secrets in it.

## API reference

All responses are JSON except the multipart upload request. Protected endpoints expect `Authorization: Bearer <token>`.

### `GET /`

Returns an API status message. The server starts listening only after it successfully connects to MongoDB.

### `POST /auth/register`

Request:

```json
{
  "name": "Example User",
  "email": "user@example.com",
  "password": "your-password"
}
```

Creates a user with a normalized, unique email and a bcrypt-hashed password. Returns the public user fields with HTTP `201`. Registration does not issue a token; sign in after registering.

### `POST /auth/login`

Request:

```json
{
  "email": "user@example.com",
  "password": "your-password"
}
```

Returns a seven-day JWT and public user details on success. The current frontend stores the token in browser `localStorage`.

### `POST /resume/analyze`

Requires a bearer token and `multipart/form-data` fields:

- `resume`: PDF file, maximum 5 MB.
- `jobDescription`: non-empty job description text.

Successful response shape:

```json
{
  "success": true,
  "score": 64,
  "report": {
    "resume_skills": [],
    "job_description_skills": [],
    "skills_in_jd_missing_from_resume": [],
    "skills_in_resume_not_in_jd": [],
    "ats_optimization_tips": [],
    "overall_assessment": "...",
    "compatibility_score": 64
  }
}
```

The arrays and assessment text are generated by Gemini. The compatibility score is set by the server's local keyword calculation. Resume text and job description inputs passed to the AI analyzer are capped at 30,000 characters each. A PDF with no extractable text is rejected; scanned image-only PDFs are not OCR-processed.

## Production deployment notes

Deploy the frontend and backend as separate services or behind a reverse proxy. Build the client with `npm run build` in `client/` and serve the generated `client/dist` as static files. Run the backend with `npm start` in `server/`. Configure `VITE_API_URL` to the public backend URL at build time and set the server environment variables in the hosting provider's secret configuration.

The API currently enables permissive CORS (`origin: true`) and has no rate limiting. Before exposing it to untrusted traffic, configure an explicit allowed-origin list, rate-limit authentication and AI analysis requests, and review upload and request limits for the deployment. Use HTTPS, a strong private `JWT_SECRET`, restricted MongoDB credentials/network access, and provider-side monitoring. Resume content is sent to Google Gemini for analysis; disclose this data flow to users and review applicable provider terms and privacy requirements.

The repository does not define a test suite or a root-level start/build orchestration script. Client scripts include `npm run dev`, `npm run build`, `npm run preview`, and `npm run lint`; the backend provides `npm start` (its current `npm test` script is a placeholder that exits with an error).

## Current scope and limitations

- Only PDF uploads are accepted; DOCX and image-only scanned documents are unsupported.
- Analysis results are returned to the browser and are not persisted. Refreshing or leaving the analysis page loses the displayed report.
- The `Resume` schema is currently unused; there is no resume-history API.
- The contact form is a frontend-only confirmation and does not send or store messages.
- The structured Gemini schema does not currently include rewritten bullet points, despite a section for them in the UI.
- The home page contains illustrative score cards and product copy; those visuals are not live analysis metrics.
- JWTs are stored in `localStorage`, which makes protection against cross-site scripting especially important.

## License

The backend package currently declares the ISC license. No license is declared in the frontend package. Confirm the intended repository-wide licensing before redistributing this project.
