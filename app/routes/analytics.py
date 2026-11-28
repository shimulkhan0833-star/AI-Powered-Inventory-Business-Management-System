"""Platform-only, aggregated analytics; no customer or business names are returned."""
import hmac
import os

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from sqlalchemy.orm import Session

from app.core.dependencies import require_owner
from app.database import get_db
from app.models import User
from app.services.analytics import activation_report

router = APIRouter(prefix="/analytics", tags=["Platform analytics"])


@router.get("/funnel")
def funnel(response: Response, x_analytics_token: str = Header(default=""),
           owner: User = Depends(require_owner), db: Session = Depends(get_db)):
    expected = os.getenv("ANALYTICS_ADMIN_TOKEN", "")
    if len(expected) < 32:
        raise HTTPException(status_code=503, detail="Platform analytics is not configured")
    if not hmac.compare_digest(x_analytics_token.encode(), expected.encode()):
        raise HTTPException(status_code=403, detail="Invalid analytics access token")
    response.headers["Cache-Control"] = "no-store"
    return activation_report(db)
