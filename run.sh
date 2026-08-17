#!/bin/bash
set -e

# Override any of these with your own environment variables when deploying.
export PSEUDOGRAM_API_KEY="${PSEUDOGRAM_API_KEY:-cmF2aWtpcmFuYmFkaXBhdGlAZ21haWwuY29t.7414be498ce78d437809}"
export WEBHOOK_SECRET="${WEBHOOK_SECRET:-ravikiranbadipati@gmail.com}"
export MONGODB_URI="${MONGODB_URI:-mongodb://localhost:27017/linkplease}"
export PORT="${PORT:-8000}"

# Start MongoDB if it is not already running
if ! mongosh --quiet --eval "db.runCommand({ping:1}).ok" >/dev/null 2>&1; then
  echo "Starting MongoDB..."
  mkdir -p .mongo-data .mongo-logs
  mongod --dbpath .mongo-data --logpath .mongo-logs/mongod.log --bind_ip 127.0.0.1 --fork
fi

# Start the backend (serves both the API and the built dashboard)
cd backend
npm start
