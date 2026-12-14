import os
from datetime import datetime, timedelta,timezone
import bcrypt
import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials,HTTPBearer
from db import users_collection

SECRET_KEY= os.getenv("JWT_SECRET", "dev-secret-change-in-production")
ALGORITHM= "HS256"
TOKEN_EXPIRE_HOURS=24
bearer_scheme=HTTPBearer(auto_error=False)

def hash_password(plain_password:str)->str:
    hashed= bcrypt.hashpw(plain_password.encode("utf-8"),bcrypt.gensalt())
    return hashed.decode("utf-8")

def verify_password(plain_password:str, hashed_password:str)->bool:
    return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))

def create_access_token(emp_id:str,role:str)->str:
    now=datetime.now(timezone.utc)
    payload= {
        "sub":emp_id,
        "role":role,
        "iat": now,
        "exp": now+ timedelta(hours=TOKEN_EXPIRE_HOURS)
    }
    return jwt.encode(payload,SECRET_KEY,algorithm=ALGORITHM)

def get_current_user(
    credentials: HTTPAuthorizationCredentials=Depends(bearer_scheme),)->dict:
    if not credentials or credentials.scheme.lower()!="bearer":
        raise HTTPException(status_code=401,detail="Authentication required.")
    
    try:
        payload=jwt.decode(
            credentials.credentials,SECRET_KEY, algorithms=[ALGORITHM]
        )
        emp_id=payload.get("sub")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid authentication token.")

    user=users_collection.find_one({"empId":emp_id, "isActive":True})
    if not user:
        raise HTTPException(status_code=401, detail="User account not found or inactive.")
    return user

def require_roles(*allowed_roles: str):
    def role_checker(current_user:dict= Depends(get_current_user))->dict:
        if current_user.get("role") not in allowed_roles:
            raise HTTPException(status_code=403, detail="You do not have permission to perform this action.")
        return current_user
    return role_checker