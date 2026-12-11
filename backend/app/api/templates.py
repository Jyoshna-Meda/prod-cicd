import re
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.pipeline import StageTemplateRecord, WorkspaceStateRecord
from app.models.subscription import Subscription
from app.schemas.pipeline import StageTemplateUpsertRequest
from app.security import require_active_subscription

router = APIRouter(tags=["Stage Templates & Workspace"])

_SECRET_CRED_CONFIG_KEYS = {
    "credentialsRef",
    "uploadCredentialsRef",
    "repoCredentialsRef",
    "awsCredentialsId",
    "awsConnectorRef",
    "awsSecretRef",
    "teamsCredentialId",
    "gitCredentialsRef",
    "password",
    "token",
    "secret",
    "apiToken",
    "apiKey",
    "accessKeyId",
    "secretAccessKey",
    "webhookUrl",
    "registryCredentials",
}

_LITERAL_SECRET_PATTERNS = [
    re.compile(r"ghp_[A-Za-z0-9]{10,}"),
    re.compile(r"github_pat_[A-Za-z0-9_]{10,}"),
    re.compile(r"AKIA[0-9A-Z]{16}"),
    re.compile(r"-----BEGIN [A-Z ]+ PRIVATE KEY-----"),
]


def _contains_literal_secret(val: Any) -> bool:
    if not isinstance(val, str):
        return False
    return any(p.search(val) for p in _LITERAL_SECRET_PATTERNS)


def _sanitize_env_vars_for_template(raw_vars: Any) -> Any:
    if not isinstance(raw_vars, list):
        return raw_vars
    out: List[Dict[str, Any]] = []
    for item in raw_vars:
        if not isinstance(item, dict):
            continue
        val = str(item.get("value") or "")
        is_secret = bool(item.get("isSecret"))
        if is_secret or _contains_literal_secret(val):
            is_pure_ref = bool(re.match(r"^\$\{[A-Za-z0-9_.]+\}$", val.strip()))
            out.append({
                "key": str(item.get("key") or ""),
                "value": val.strip() if is_pure_ref else "",
                "isSecret": is_secret,
            })
        else:
            entry: Dict[str, Any] = {"key": str(item.get("key") or ""), "value": val}
            if "isSecret" in item:
                entry["isSecret"] = False
            out.append(entry)
    return out


def sanitize_stages_for_template(stages: Any) -> List[Dict[str, Any]]:
    if not isinstance(stages, list):
        return []
    sanitized_stages: List[Dict[str, Any]] = []
    for st in stages:
        if not isinstance(st, dict):
            continue
        st_copy = dict(st)
        st_copy.pop("templateRef", None)
        if isinstance(st_copy.get("customContainer"), dict):
            stage_cc = dict(st_copy["customContainer"])
            stage_cc.pop("registryCredentials", None)
            st_copy["customContainer"] = stage_cc
        if "envVariables" in st_copy:
            st_copy["envVariables"] = _sanitize_env_vars_for_template(st_copy.get("envVariables"))
        steps_out: List[Dict[str, Any]] = []
        for step in (st_copy.get("steps") or []):
            if not isinstance(step, dict):
                continue
            step_copy = dict(step)
            raw_cfg = step_copy.get("config")
            if isinstance(raw_cfg, dict):
                cfg_copy = {}
                for k, v in raw_cfg.items():
                    if k in _SECRET_CRED_CONFIG_KEYS:
                        continue
                    cfg_copy[k] = "" if _contains_literal_secret(v) else v
                if isinstance(cfg_copy.get("customContainer"), dict):
                    cc = dict(cfg_copy["customContainer"])
                    cc.pop("registryCredentials", None)
                    cfg_copy["customContainer"] = cc
                if isinstance(cfg_copy.get("runtimeVars"), list):
                    cleaned_rv = []
                    for rv in cfg_copy["runtimeVars"]:
                        if not isinstance(rv, dict):
                            cleaned_rv.append(rv)
                            continue
                        rv_copy = dict(rv)
                        if rv_copy.get("isSecret") or _contains_literal_secret(rv_copy.get("value")):
                            rv_copy.pop("credentialRef", None)
                            rv_copy["value"] = ""
                        cleaned_rv.append(rv_copy)
                    cfg_copy["runtimeVars"] = cleaned_rv
                step_copy["config"] = cfg_copy
            if "envVariables" in step_copy:
                step_copy["envVariables"] = _sanitize_env_vars_for_template(step_copy.get("envVariables"))
            steps_out.append(step_copy)
        st_copy["steps"] = steps_out
        sanitized_stages.append(st_copy)
    return sanitized_stages


class WorkspaceStateUpdate(BaseModel):
    projects: List[Dict[str, Any]] = []
    connectors: List[Dict[str, Any]] = []
    secrets: List[Dict[str, Any]] = []
    triggers: List[Dict[str, Any]] = []
    environments: List[Dict[str, Any]] = []
    infrastructures: List[Dict[str, Any]] = []
    activities: List[Dict[str, Any]] = []


@router.get("/api/stage-templates")
def list_stage_templates(
    sub: Subscription = Depends(require_active_subscription),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(StageTemplateRecord)
        .filter(StageTemplateRecord.subscription_id == sub.id)
        .order_by(StageTemplateRecord.created_at.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "name": r.name,
            "identifier": r.identifier,
            "description": r.description,
            "applicationType": r.application_type,
            "infraProvider": r.infra_provider,
            "stages": r.stages_json,
            "isBuiltIn": r.is_built_in,
            "createdAt": r.created_at.isoformat(),
            "updatedAt": r.updated_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/api/stage-templates", status_code=status.HTTP_201_CREATED)
def create_stage_template(
    req: StageTemplateUpsertRequest,
    sub: Subscription = Depends(require_active_subscription),
    db: Session = Depends(get_db),
):
    ident = req.identifier or req.name.lower().replace(" ", "_")
    safe_stages = sanitize_stages_for_template(req.stages)
    rec = StageTemplateRecord(
        subscription_id=sub.id,
        name=req.name,
        identifier=ident,
        description=req.description,
        application_type=req.application_type,
        infra_provider=req.infra_provider,
        stages_json=safe_stages,
        is_built_in=False,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {
        "id": rec.id,
        "name": rec.name,
        "identifier": rec.identifier,
        "description": rec.description,
        "applicationType": rec.application_type,
        "infraProvider": rec.infra_provider,
        "stages": rec.stages_json,
        "isBuiltIn": rec.is_built_in,
        "createdAt": rec.created_at.isoformat(),
        "updatedAt": rec.updated_at.isoformat(),
    }


@router.put("/api/stage-templates/{template_id}")
def update_stage_template(
    template_id: str,
    req: StageTemplateUpsertRequest,
    sub: Subscription = Depends(require_active_subscription),
    db: Session = Depends(get_db),
):
    rec = (
        db.query(StageTemplateRecord)
        .filter(StageTemplateRecord.id == template_id, StageTemplateRecord.subscription_id == sub.id)
        .first()
    )
    if not rec:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stage template not found.")
    rec.name = req.name
    rec.identifier = req.identifier or rec.identifier
    rec.description = req.description
    rec.application_type = req.application_type
    rec.infra_provider = req.infra_provider
    rec.stages_json = sanitize_stages_for_template(req.stages)
    db.commit()
    db.refresh(rec)
    return {
        "id": rec.id,
        "name": rec.name,
        "identifier": rec.identifier,
        "description": rec.description,
        "applicationType": rec.application_type,
        "infraProvider": rec.infra_provider,
        "stages": rec.stages_json,
        "isBuiltIn": rec.is_built_in,
        "createdAt": rec.created_at.isoformat(),
        "updatedAt": rec.updated_at.isoformat(),
    }


@router.delete("/api/stage-templates/{template_id}")
def delete_stage_template(
    template_id: str,
    sub: Subscription = Depends(require_active_subscription),
    db: Session = Depends(get_db),
):
    rec = (
        db.query(StageTemplateRecord)
        .filter(StageTemplateRecord.id == template_id, StageTemplateRecord.subscription_id == sub.id)
        .first()
    )
    if not rec:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stage template not found.")
    db.delete(rec)
    db.commit()
    return {"status": "deleted", "id": template_id}


@router.get("/api/workspace/state")
def get_workspace_state(
    sub: Subscription = Depends(require_active_subscription),
    db: Session = Depends(get_db),
):
    ws = db.query(WorkspaceStateRecord).filter(WorkspaceStateRecord.subscription_id == sub.id).first()
    if not ws:
        return {
            "projects": [],
            "connectors": [],
            "secrets": [],
            "triggers": [],
            "environments": [],
            "infrastructures": [],
            "activities": [],
        }
    return {
        "projects": ws.projects_json or [],
        "connectors": ws.connectors_json or [],
        "secrets": ws.secrets_json or [],
        "triggers": ws.triggers_json or [],
        "environments": ws.environments_json or [],
        "infrastructures": ws.infrastructures_json or [],
        "activities": ws.activities_json or [],
    }


@router.put("/api/workspace/state")
def save_workspace_state(
    req: WorkspaceStateUpdate,
    sub: Subscription = Depends(require_active_subscription),
    db: Session = Depends(get_db),
):
    ws = db.query(WorkspaceStateRecord).filter(WorkspaceStateRecord.subscription_id == sub.id).first()
    if not ws:
        ws = WorkspaceStateRecord(subscription_id=sub.id)
        db.add(ws)
    ws.projects_json = req.projects
    ws.connectors_json = req.connectors
    ws.secrets_json = req.secrets
    ws.triggers_json = req.triggers
    ws.environments_json = req.environments
    ws.infrastructures_json = req.infrastructures
    ws.activities_json = req.activities
    db.commit()
    return {"status": "saved"}
