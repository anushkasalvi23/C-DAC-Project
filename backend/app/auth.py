import json
from typing import Optional

import jwt
from fastapi import Depends, HTTPException, WebSocket
from fastapi.concurrency import run_in_threadpool
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from starlette.websockets import WebSocketDisconnect
from jwt import PyJWKClient
from jwt.exceptions import PyJWKClientError, PyJWTError

from .config import ALLOWED_ORIGINS, CLERK_ISSUER

_jwks_client = (
    PyJWKClient(f"{CLERK_ISSUER.rstrip('/')}/.well-known/jwks.json")
    if CLERK_ISSUER
    else None
)
_bearer_scheme = HTTPBearer(auto_error=False)


def verify_clerk_token(token: str) -> str:
    if not CLERK_ISSUER or not ALLOWED_ORIGINS or _jwks_client is None:
        raise HTTPException(
            status_code=503,
            detail="Clerk token verification is not configured.",
        )

    try:
        signing_key = _jwks_client.get_signing_key_from_jwt(token)
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],
            issuer=CLERK_ISSUER.rstrip("/"),
            options={"require": ["exp", "iss", "sub"], "verify_aud": False},
        )
    except (PyJWKClientError, PyJWTError) as exc:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    user_id = claims.get("sub")
    if not isinstance(user_id, str) or not user_id:
        raise HTTPException(
            status_code=401,
            detail="Bearer token has no valid subject.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if claims.get("azp") not in ALLOWED_ORIGINS:
        raise HTTPException(
            status_code=401,
            detail="Bearer token origin is not allowed.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return user_id


def require_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_scheme),
) -> str:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=401,
            detail="A bearer token is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return verify_clerk_token(credentials.credentials)


async def authenticate_websocket(websocket: WebSocket) -> Optional[str]:
    try:
        message = await websocket.receive_json()
    except WebSocketDisconnect:
        return None
    except (json.JSONDecodeError, TypeError, UnicodeDecodeError):
        await websocket.close(code=4401)
        return None

    if (
        not isinstance(message, dict)
        or message.get("type") != "auth"
        or not isinstance(message.get("token"), str)
    ):
        await websocket.close(code=4401)
        return None

    try:
        return await run_in_threadpool(verify_clerk_token, message["token"])
    except HTTPException as exc:
        await websocket.close(code=4401 if exc.status_code == 401 else 1011)
        return None
