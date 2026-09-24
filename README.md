# FCRI_Benchmarking
## Database dashboard

The dashboard reads `fcri_features` using `/api/features` on the existing FastAPI
backend. Supabase keys stay on the server. All pages are loaded; filters run
locally. Year matches exactly; other fields use case-insensitive text matching.
Feature search matches populated feature columns and values; Other searches all
row values. Dropdowns are populated from the database.

From `FCRI_Benchmarking`, start the backend:

```sh
.venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

In a second terminal, from the dashboard directory:

```sh
npm install
npm run dev
```

Open http://localhost:8443. Install a Node.js version compatible with Vite 8 first.
Vite proxies `/api` to port 8000; override the backend address with `FCRI_API_URL`.
Production hosting must proxy `/api` to FastAPI on the same origin. This endpoint
uses the existing privileged Supabase client without application authentication;
keep it local or behind authenticated access. Never put secret keys in frontend
variables. For large datasets, move filtering and pagination to the server.
