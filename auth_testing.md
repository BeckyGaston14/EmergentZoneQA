# Auth-Gated App Testing Playbook (Emergent Google Auth)

NOTE: This app issues its OWN JWT after exchanging the Emergent session_id.
Google login flow: Login page → auth.emergentagent.com → redirect back with #session_id= →
frontend POSTs /api/auth/google/session {session_id} → backend calls
GET https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data (X-Session-ID header) →
upserts user (default role: viewer) → returns app JWT (same as email login, stored in localStorage `zq_token`).

## Testing without a real Google account
Since the backend converts the Emergent session into a standard app JWT, all protected
endpoints can be tested with the normal email/password users in /app/memory/test_credentials.md.

To test the Google exchange endpoint itself you need a real session_id from the Emergent auth UI
(cannot be mocked), so testing agents should verify:
1. POST /api/auth/google/session with an invalid session_id returns 401/400 (graceful failure).
2. Login page renders "Continue with Google" button (data-testid="google-login-btn").
3. The button redirects to https://auth.emergentagent.com/?redirect=<origin>/
4. AuthCallback route: visiting /#session_id=fake shows the processing screen then error toast → /login.

## Success Indicators
- /api/auth/me returns user data with Bearer JWT
- Dashboard loads without redirect for authenticated users
- Google users are created with role "viewer" by default
