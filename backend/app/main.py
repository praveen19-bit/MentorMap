"""FastAPI application entrypoint for Mobile Development Coordination Portal (MDCP)."""
from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

import jwt
from fastapi import FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

SECRET_KEY = os.getenv("SECRET_KEY", "mdcp-dev-secret-key-change-in-production")
ALGORITHM = "HS256"

DEMO_USERS = {
    "aarav.sharma@rvce.edu.in": {
        "id": "STU-2026-0101",
        "name": "Aarav Sharma",
        "role": "student",
        "department": "CSE",
        "must_change_password": False,
    },
    "firstlogin.student@rvce.edu.in": {
        "id": "STU-2026-0199",
        "name": "Kavya Menon",
        "role": "student",
        "department": "CSE",
        "must_change_password": True,
    },
    "vikram.rao@rvce.edu.in": {
        "id": "MNT-014",
        "name": "Prof. Vikramaditya Rao",
        "role": "mentor",
        "department": "CSE",
        "must_change_password": False,
    },
    "admin@rvce.edu.in": {
        "id": "ADM-001",
        "name": "Dr. Rajeshwari Deshmukh",
        "role": "admin",
        "department": "All",
        "must_change_password": False,
    },
    "hod.cse@rvce.edu.in": {
        "id": "HOD-CSE",
        "name": "Dr. Meenakshi Sundaram",
        "role": "department_head",
        "department": "CSE",
        "must_change_password": False,
    },
}

app = FastAPI(
    title="Mobile Development Coordination Portal (MDCP)",
    version="1.0.0",
    description="Coordinates 1,000+ college students in teams of 4 with mentors, department heads, and admin.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class LoginRequest(BaseModel):
    email: str
    password: str


class ForgotPasswordRequest(BaseModel):
    email: str


class ChangePasswordRequest(BaseModel):
    email: str
    old_password: Optional[str] = None
    new_password: str


@app.get("/health", tags=["System"])
async def health() -> dict[str, str]:
    return {"status": "ok", "app": "MDCP", "version": "1.0.0"}


@app.post("/api/v1/auth/login", tags=["Auth"])
async def login(payload: LoginRequest) -> dict:
    user = DEMO_USERS.get(payload.email.strip().lower())
    if not user or len(payload.password) < 4:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    exp = datetime.now(timezone.utc) + timedelta(hours=8)
    token = jwt.encode(
        {"sub": user["id"], "role": user["role"], "exp": exp},
        SECRET_KEY,
        algorithm=ALGORITHM,
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {**user, "email": payload.email.strip().lower()},
    }


@app.post("/api/v1/auth/forgot-password", tags=["Auth"])
async def forgot_password(payload: ForgotPasswordRequest) -> dict[str, str]:
    return {
        "message": f"If {payload.email} is registered, a password reset link has been sent."
    }


@app.post("/api/v1/auth/change-password", tags=["Auth"])
async def change_password(payload: ChangePasswordRequest) -> dict[str, str]:
    if len(payload.new_password) < 8:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be at least 8 characters",
        )
    user = DEMO_USERS.get(payload.email.strip().lower())
    if user:
        user["must_change_password"] = False
    return {"message": "Password updated successfully"}


_frontend_dir = Path(__file__).resolve().parents[2] / "frontend"
if _frontend_dir.is_dir():
    app.mount("/", StaticFiles(directory=_frontend_dir, html=True), name="static")
