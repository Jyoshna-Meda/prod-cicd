import json
import logging
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import redis
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models.gitops import GitOpsApplicationRecord, GitOpsDeploymentHistory
from app.services.cd_notification_service import dispatch_cd_event

logger = logging.getLogger(__name__)
settings = get_settings()

_sync_redis = redis.Redis.from_url(settings.REDIS_URL, decode_responses=True)


def channel_for_subscription(subscription_id: str) -> str:
    return f"cd:app-events:{subscription_id}"


def publish_app_event(subscription_id: str, payload: Dict[str, Any]) -> None:
    try:
        _sync_redis.publish(channel_for_subscription(subscription_id), json.dumps(payload))
    except Exception as exc:
        logger.warning("Failed publishing ArgoCD event to Redis for %s: %s", subscription_id, exc)


def apply_argocd_app_snapshot(
    db: Session,
    subscription_id: str,
    argo_app: Dict[str, Any],
    *,
    event_type: str = "MODIFIED",
) -> Optional[Dict[str, Any]]:
    meta = argo_app.get("metadata") or {}
    app_name = str(meta.get("name") or "").strip()
    if not app_name:
        return None

    app = (
        db.query(GitOpsApplicationRecord)
        .filter(
            GitOpsApplicationRecord.subscription_id == subscription_id,
            GitOpsApplicationRecord.name == app_name,
        )
        .first()
    )
    if not app:
        return None

    st = argo_app.get("status") or {}
    new_health = (st.get("health") or {}).get("status") or app.health_status
    new_sync = (st.get("sync") or {}).get("status") or app.sync_status
    new_rev = (st.get("sync") or {}).get("revision") or app.current_revision
    op_state = st.get("operationState") or {}
    op_phase = op_state.get("phase")

    was_synced = app.sync_status == "Synced"
    became_out_of_sync = new_sync == "OutOfSync" and app.sync_status != "OutOfSync"
    changed = (
        new_health != app.health_status
        or new_sync != app.sync_status
        or new_rev != app.current_revision
        or bool(op_phase)
    )

    now = datetime.now(timezone.utc)
    if changed:
        app.health_status = new_health
        app.sync_status = new_sync
        app.current_revision = new_rev
        app.last_refreshed_at = now
        if op_phase == "Succeeded":
            app.last_synced_at = now

    if was_synced and became_out_of_sync:
        db.add(
            GitOpsDeploymentHistory(
                subscription_id=subscription_id,
                application_id=app.id,
                application_name=app.name,
                project_id=app.project_id,
                environment_id=app.environment_id,
                environment_name=app.environment_id,
                cluster_id=app.cluster_id,
                cluster_name=app.cluster_id,
                namespace=app.namespace,
                revision=new_rev or "HEAD",
                trigger_source="DriftDetection",
                actor="argocd-push",
                status="OutOfSync",
                is_external_drift=True,
                message="External drift detected from Argo CD live event.",
                started_at=now,
                finished_at=now,
            )
        )
        dispatch_cd_event(
            db,
            subscription_id=subscription_id,
            event_type="drift.detected",
            target_resource=app.name,
            summary=f"Drift detected on '{app.name}' ({app.namespace}): SyncStatus=OutOfSync.",
            payload={"applicationId": app.id, "healthStatus": new_health},
            project_id=app.project_id,
        )

    db.commit()

    event_payload = {
        "type": "app_status",
        "eventType": event_type,
        "applicationId": app.id,
        "name": app.name,
        "healthStatus": app.health_status,
        "syncStatus": app.sync_status,
        "currentRevision": app.current_revision,
        "operationPhase": op_phase,
        "operationMessage": op_state.get("message"),
        "lastRefreshedAt": now.isoformat(),
    }
    publish_app_event(subscription_id, event_payload)
    return event_payload
