import asyncio
import logging
from typing import Dict

from app.database import SessionLocal
from app.models.subscription import ToolInstance
from app.services.argocd_events import apply_argocd_app_snapshot
from app.services.argocd_service import get_tenant_argocd_client

logger = logging.getLogger(__name__)
_tasks: Dict[str, asyncio.Task] = {}


async def _watch_tenant_argocd(subscription_id: str) -> None:
    backoff = 2
    while True:
        try:
            db = SessionLocal()
            try:
                client, _ = get_tenant_argocd_client(db, subscription_id)
            finally:
                db.close()

            backoff = 2
            async for evt_type, argo_app in client.watch_applications():
                db = SessionLocal()
                try:
                    apply_argocd_app_snapshot(db, subscription_id, argo_app, event_type=evt_type)
                finally:
                    db.close()
        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.warning("ArgoCD watch stream error for %s: %s", subscription_id, exc)
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, 30)


async def argocd_watcher_supervisor() -> None:
    while True:
        try:
            db = SessionLocal()
            try:
                sub_ids = {
                    row.subscription_id
                    for row in db.query(ToolInstance)
                    .filter(ToolInstance.tool_type == "argocd")
                    .all()
                }
            finally:
                db.close()

            for sub_id in sub_ids:
                if sub_id not in _tasks or _tasks[sub_id].done():
                    _tasks[sub_id] = asyncio.create_task(_watch_tenant_argocd(sub_id))

            for sub_id in list(_tasks):
                if sub_id not in sub_ids:
                    _tasks.pop(sub_id).cancel()
        except asyncio.CancelledError:
            for t in _tasks.values():
                t.cancel()
            break
        except Exception as exc:
            logger.warning("ArgoCD watcher supervisor error: %s", exc)

        await asyncio.sleep(30)
