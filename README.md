LinkPlease MERN

A full-stack web application built with the MERN stack (MongoDB, Express.js, React, and Node.js).

Project Structure

linkplease-mern/
├── frontend/       # React + Vite frontend
├── backend/        # Node.js + Express backend
├── run.sh          # Project startup helper
└── FAILURES.md     # Known issues / troubleshooting notes

Prerequisites

Before running the project, make sure you have:

Node.js and npm installed

MongoDB installed and running locally

Visual Studio Code (recommended)

Check Node.js and npm:

node -v
npm -v

Running the Project in VS Code

1. Open the project

Unzip the project and open the linkplease-mern folder in VS Code.

2. Install frontend dependencies

Open a VS Code terminal and run:

cd frontend
npm install

Start the frontend:

npm run dev

The Vite development server should provide a URL similar to:

http://localhost:5173

3. Install backend dependencies

Open a second VS Code terminal:

cd backend
npm install

Start the backend:

npm start

The backend is configured to run on:

http://localhost:8000

4. Start MongoDB

The application expects a local MongoDB database named linkplease.

The expected local connection is:

mongodb://localhost:27017/linkplease

If MongoDB was installed with Homebrew on macOS, you can start it with:

brew services start mongodb-community

Check its status with:

brew services list

Development Setup

You normally need two terminals running at the same time.

Terminal 1 — Frontend

cd frontend
npm run dev

Terminal 2 — Backend

cd backend
npm start

Then open:

http://localhost:5173

API

The frontend uses relative API URLs in development/production configuration, while the Express server provides the backend API.

Backend:

http://localhost:8000

Frontend:

http://localhost:5173

Environment Variables and Secrets

Do not commit API keys, passwords, database credentials, or other secrets to Git.

If the project contains an API key in source files or scripts, revoke/rotate the exposed key and move credentials into environment variables.

For example, a .env file can contain values such as:

MONGODB_URI=mongodb://localhost:27017/linkplease
PORT=8000
API_KEY=your_api_key_here

The exact environment variable names should match those used by the backend code.

Add .env to .gitignore:

.env
.env.*
!.env.example

Useful Commands

Install dependencies:

npm install

Run the frontend:

npm run dev

Run the backend:

npm start

Troubleshooting

Frontend does not start

Try:

cd frontend
rm -rf node_modules
npm install
npm run dev

Backend does not start

Try:

cd backend
rm -rf node_modules
npm install
npm start

MongoDB connection error

Make sure MongoDB is running and that the connection string points to:

mongodb://localhost:27017/linkplease

Port already in use

Check which process is using the port and stop it, or change the application's configured port.

On macOS/Linux:

lsof -i :5173
lsof -i :8000

Production Build

Build the frontend:

cd frontend
npm run build

The generated production files will normally be placed in:

frontend/dist/

The Express backend can then be configured to serve the production frontend.

Technology Stack

Frontend: React

Build Tool: Vite

Backend: Node.js

API: Express.js

Database: MongoDB

Package Manager: npm

License

Add the appropriate license for your project here.