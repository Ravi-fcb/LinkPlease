require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 8000,
  MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/linkplease',
  PSEUDOGRAM_BASE_URL: (process.env.PSEUDOGRAM_BASE_URL || 'https://pseudogram-api.onrender.com').replace(/\/$/, ''),
  API_KEY: process.env.PSEUDOGRAM_API_KEY || 'cmF2aWtpcmFuYmFkaXBhdGlAZ21haWwuY29t.7414be498ce78d437809',
  WEBHOOK_SECRET: process.env.WEBHOOK_SECRET || 'ravikiranbadipati@gmail.com',
  RATE_LIMIT_MAX_REQUESTS: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '10', 10),
  RATE_LIMIT_WINDOW_SECONDS: parseInt(process.env.RATE_LIMIT_WINDOW_SECONDS || '60', 10),
};
