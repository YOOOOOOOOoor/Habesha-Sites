// Keep API tests independent of a developer's shell environment.
process.env.NODE_ENV = "test";
process.env.CORS_ORIGIN = "http://localhost:4173";
process.env.SESSION_SECRET = "test-only-session-secret-32-bytes-minimum-value";
process.env.CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY = "dGVzdC1vbmx5LWFjdGl2YXRpb24ta2V5LTMydi1rZXk=";
// Tests never reach a real Cloudinary account (the root .env may hold real keys); Cloudinary tests inject a fake.
process.env.IMAGE_UPLOAD_PROVIDER = "storage";
process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.CLOUDINARY_API_KEY = "";
process.env.CLOUDINARY_API_SECRET = "";
process.env.CLOUDINARY_FOLDER_PREFIX = "";
// Tests never sign in with the real Google client from the root .env; Google sign-in tests inject settings and a fake Google.
process.env.GOOGLE_OAUTH_CLIENT_ID = "";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "";
process.env.GOOGLE_OAUTH_REDIRECT_ORIGIN = "";
