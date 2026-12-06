# MentorMap - Mobile Development Coordination Portal

## Overview
MentorMap (MDCP): one web app for 1,000+ students in about 250 teams of four, with mentors, department heads and an admin/coordinator. Source of truth: `docs/PRD.pdf`. UI reference: `docs/design/mdcp-ui.html` (a clickable prototype with fake data).

Core principle from the PRD: every workflow persists through authenticated backend APIs, permissions are enforced on the server, and important changes leave a visible history.

## Roles
- **Student**: View own profile, submit progress updates, create tickets, view own team
- **Mentor**: View assigned teams, review milestones (if flagged), manage resources (if flagged), ticket transitions
- **Department head**: View department, teams, mentors, progress, escalated tickets
- **Admin**: Full access to all features

## Stack
- **Frontend**: React + TypeScript + Vite, Tailwind CSS, shadcn/ui, React Router, TanStack Query
- **Backend**: Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic
- **Database**: PostgreSQL (local: Docker Compose; production: Neon)
- **Files**: S3-compatible object storage
- **Email**: Brevo (production), console (development)

## Quick Start - Development

### Prerequisites
- Docker and Docker Compose
- Python 3.12+
- Node.js 18+ and npm

### 1. Clone and setup
```bash
git clone https://github.com/praveen19-bit/MentorMap.git
cd mdcp
```

### 2. Environment configuration
Copy `.env.example` to `.env` and adjust as needed:
```bash
cp .env.example .env
```

Edit `.env` with your settings. Key variables:
- `DATABASE_URL`: PostgreSQL connection string
- `SECRET_KEY`: Secret key for JWT signing
- `ENVIRONMENT`: development, staging, or production
- `ALLOW_SELF_REGISTRATION`: true/false
- `TEAM_SIZE`: default 4
- `MAX_UPLOAD_MB`: default 2
- `CORS_ORIGINS`: comma-separated list

### 3. Start the development environment
```bash
docker-compose up -d
```

This starts:
- **db**: PostgreSQL 15
- **backend**: FastAPI on port 8000
- **frontend**: Vite React on port 5173

### 4. Initialize the database
```bash
cd backend
.venv\Scripts\activate
python -m backend.scripts.seed_demo
```

This seeds the database with:
- 3 departments (CS, SE, IT)
- 3 mentors
- 12 students (4 per department)
- 3 teams with members, mentors, and problem statements
- Default settings and milestones

### 5. Run the backend
```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### 6. Run the frontend
```bash
cd frontend
npm run dev
```

The app will be available at `http://localhost:5173` and the API at `http://localhost:8000/api/v1`.

### 7. Access accounts
- **Admin**: admin@mentormap.edu / admin123
- **Department Head**: depthead.cs@mentormap.edu / depthead123, etc.
- **Mentor**: mentor1@mentormap.edu / mentor123, etc.
- **Student**: cs001@mentormap.edu / student123, etc.

## Development Rules
- Work on ONE phase at a time. When it is complete, run all tests, summarise what changed and what you could not verify, and STOP.
- Never invent requirements. If something is unclear or conflicts with AGENTS.md, ask.
- Small commits with clear messages. Do not commit secrets or real student data.
- Prefer the simplest thing that meets the requirement.
- Do not claim something works unless you ran it. Report failing tests honestly.

## Available Phases
- **Phase 0**: Plan (completed) - planning documents produced
- **Phase 1**: Foundation, Authentication and App Shell - in progress
- **Phase 2**: Core Management - students, mentors, teams, imports
- **Phase 3**: Operations - progress, tickets, resources
- **Phase 4**: Delivery Tracking, Analytics and Settings
- **Phase 5**: Hardening, Tests and Deployment