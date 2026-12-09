// Keep API tests independent of a developer's shell environment.
process.env.NODE_ENV = "test";
process.env.CORS_ORIGIN = "http://localhost:4173";
process.env.SESSION_SECRET = "test-only-session-secret-32-bytes-minimum-value";
process.env.CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY = "dGVzdC1vbmx5LWFjdGl2YXRpb24ta2V5LTMydi1rZXk=";
