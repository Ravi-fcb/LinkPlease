# LinkPlease 🔗

LinkPlease is a full-stack web application built using the **MERN stack** — MongoDB, Express.js, React, and Node.js.

The application provides a web interface backed by an Express/Node.js API and MongoDB database.

## 🚀 Tech Stack

- **Frontend:** React + Vite
- **Backend:** Node.js + Express.js
- **Database:** MongoDB
- **Language:** JavaScript
- **Package Manager:** npm

## 📁 Project Structure

```text
LinkPlease/
├── frontend/          # React + Vite frontend
│   ├── src/
│   ├── public/
│   ├── package.json
│   └── ...
│
├── backend/           # Node.js + Express backend
│   ├── package.json
│   └── ...
│
├── run.sh             # Startup helper
├── FAILURES.md        # Known issues / troubleshooting notes
└── README.md

🛠️ Prerequisites

Before running the project, make sure you have the following installed:

Node.js
npm
MongoDB
Git
Visual Studio Code (recommended)

Check your Node.js and npm versions:

node -v
npm -v
💻 Running the Project Locally
1. Clone the Repository
git clone https://github.com/Ravi-fcb/LinkPlease.git

Move into the project directory:

cd LinkPlease
2. Install Frontend Dependencies

Navigate to the frontend directory:

cd frontend

Install dependencies:

npm install

Start the frontend development server:

npm run dev

The frontend will normally be available at:

http://localhost:5173
3. Start the Backend

Open a new terminal in VS Code.

From the project root, navigate to the backend:

cd backend

Install backend dependencies:

npm install

Start the backend:

npm start

The backend runs on:

http://localhost:8000
🗄️ MongoDB Setup

LinkPlease uses MongoDB as its database.

The expected local MongoDB connection is:

mongodb://localhost:27017/linkplease

Make sure MongoDB is running before starting the backend.

macOS + Homebrew

If MongoDB was installed using Homebrew, start it with:

brew services start mongodb-community

Check the MongoDB service:

brew services list
▶️ Running Frontend and Backend Together

You normally need two terminals running at the same time.

Terminal 1 — Frontend
cd frontend
npm run dev
Terminal 2 — Backend
cd backend
npm start

Then open the application in your browser:

http://localhost:5173
🔌 Application Ports
Service	Port	URL
Frontend	5173	http://localhost:5173
Backend	8000	http://localhost:8000
MongoDB	27017	mongodb://localhost:27017
🔐 Environment Variables

Do not commit API keys, passwords, database credentials, or other sensitive information to GitHub.

If environment variables are required, create a .env file inside the appropriate directory.

Example:

MONGODB_URI=mongodb://localhost:27017/linkplease
PORT=8000
API_KEY=your_api_key_here

Make sure .env is included in .gitignore:

.env
.env.*
!.env.example

Security Note: If a real API key has previously been committed to the repository, revoke or rotate that key before making the repository public.

🧹 Troubleshooting
Frontend Dependency Problems

If the frontend has dependency problems, try reinstalling the dependencies:

cd frontend
rm -rf node_modules
npm install
npm run dev
Backend Dependency Problems
cd backend
rm -rf node_modules
npm install
npm start
MongoDB Connection Error

Make sure MongoDB is running:

brew services list

Also verify that the application is using:

mongodb://localhost:27017/linkplease
Port Already in Use

Check whether port 5173 is already being used:

lsof -i :5173

Check whether port 8000 is already being used:

lsof -i :8000

You can stop the process using the port or change the application's configured port.

🏗️ Production Build

To create a production build of the React frontend:

cd frontend
npm run build

The production files will normally be generated in:

frontend/dist/

The Express backend can then be configured to serve the production frontend.

📜 Useful Git Commands
Check Repository Status
git status
Add Changes
git add .
Commit Changes
git commit -m "Update project"
Push Changes
git push
Pull Latest Changes
git pull
📌 Known Issues

See FAILURES.md for known issues and troubleshooting information.

📄 License

This project currently does not specify a license.

Add an appropriate license if you plan to distribute or open-source the project.
