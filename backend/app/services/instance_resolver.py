from dataclasses import dataclass
import re
from typing import Optional
from urllib.parse import urlparse
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.secret import EncryptedSecret
from app.models.subscription import Subscription, ToolInstance
from app.services.credential_service import retrieve_secret


@dataclass
class ResolvedJenkinsClientConfig:
    instance_id: str
    subscription_id: str
    service_url: str
    username: str
    api_token: str
    namespace: str


@dataclass
class ResolvedArgoCdClientConfig:
    instance_id: str
    subscription_id: str
    service_url: str
    api_token: str
    namespace: str


@dataclass
class ResolvedNexusClientConfig:
    instance_id: str
    subscription_id: str
    service_url: str
    username: str
    api_token: str
    namespace: str
    status: str = ""


@dataclass
class ResolvedSonarQubeClientConfig:
    instance_id: str
    subscription_id: str
    service_url: str
    username: str
    api_token: str
    namespace: str
    version: Optional[str] = None
    status: str = ""


@dataclass
class ResolvedHarborClientConfig:
    instance_id: str
    subscription_id: str
    service_url: str
    registry_host: str
    harbor_project: str
    robot_username: str
    robot_password: str
    jenkins_credential_id: str
    insecure: bool
    namespace: str
    status: str = ""


def _assert_active_subscription(db: Session, subscription_id: str) -> Subscription:
    sub = db.query(Subscription).filter(Subscription.id == subscription_id).first()
    if not sub:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Subscription not found.")
    if sub.status != "ACTIVE":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Subscription is {sub.status}; active provisioning is required.",
        )
    return sub


def resolve_jenkins_instance(
    db: Session,
    subscription_id: str,
    expected_instance_id: Optional[str] = None,
    require_active: bool = True,
) -> ResolvedJenkinsClientConfig:
    if require_active:
        _assert_active_subscription(db, subscription_id)

    query = db.query(ToolInstance).filter(
        ToolInstance.subscription_id == subscription_id,
        ToolInstance.tool_type == "jenkins",
    )
    if expected_instance_id:
        query = query.filter(ToolInstance.id == expected_instance_id)

    instance = query.first()
    if not instance:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Dedicated Jenkins instance has not been provisioned for this subscription.",
        )

    secret_data = retrieve_secret(db, subscription_id, instance.credential_reference)
    username = secret_data.get("username") or "cicd-automation"
    api_token = secret_data.get("api_token") or secret_data.get("token") or ""
    if not api_token:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Provisioned Jenkins API token is missing from secret store.",
        )

    return ResolvedJenkinsClientConfig(
        instance_id=instance.id,
        subscription_id=subscription_id,
        service_url=instance.service_url.rstrip("/"),
        username=username,
        api_token=api_token,
        namespace=instance.namespace,
    )


def resolve_argocd_instance(
    db: Session,
    subscription_id: str,
    require_active: bool = True,
) -> ResolvedArgoCdClientConfig:
    if require_active:
        _assert_active_subscription(db, subscription_id)

    instance = (
        db.query(ToolInstance)
        .filter(
            ToolInstance.subscription_id == subscription_id,
            ToolInstance.tool_type == "argocd",
        )
        .first()
    )
    if not instance:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Dedicated Argo CD instance has not been provisioned for this subscription.",
        )

    secret_data = retrieve_secret(db, subscription_id, instance.credential_reference)
    api_token = secret_data.get("api_token") or secret_data.get("token") or ""
    if not api_token:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Provisioned Argo CD API token is missing from secret store.",
        )

    return ResolvedArgoCdClientConfig(
        instance_id=instance.id,
        subscription_id=subscription_id,
        service_url=instance.service_url.rstrip("/"),
        api_token=api_token,
        namespace=instance.namespace,
    )


def resolve_nexus_instance_optional(
    db: Session,
    subscription_id: str,
    require_active: bool = True,
) -> Optional[ResolvedNexusClientConfig]:
    if require_active:
        _assert_active_subscription(db, subscription_id)
    instance = (
        db.query(ToolInstance)
        .filter(
            ToolInstance.subscription_id == subscription_id,
            ToolInstance.tool_type == "nexus",
        )
        .first()
    )
    if not instance:
        return None
    secret_data = retrieve_secret(db, subscription_id, instance.credential_reference)
    username = secret_data.get("username") or "jenkins-publisher"
    api_token = (
        secret_data.get("api_token")
        or secret_data.get("password")
        or secret_data.get("token")
        or ""
    )
    return ResolvedNexusClientConfig(
        instance_id=instance.id,
        subscription_id=subscription_id,
        service_url=instance.service_url.rstrip("/"),
        username=username,
        api_token=api_token,
        namespace=instance.namespace,
        status=instance.status,
    )


def resolve_nexus_instance(
    db: Session,
    subscription_id: str,
    require_active: bool = True,
) -> ResolvedNexusClientConfig:
    cfg = resolve_nexus_instance_optional(
        db,
        subscription_id=subscription_id,
        require_active=require_active,
    )
    if not cfg:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Dedicated Nexus instance has not been provisioned for this subscription.",
        )
    return cfg


def resolve_sonarqube_instance_optional(
    db: Session,
    subscription_id: str,
    require_active: bool = False,
) -> Optional[ResolvedSonarQubeClientConfig]:
    if require_active:
        _assert_active_subscription(db, subscription_id)
    instance = (
        db.query(ToolInstance)
        .filter(
            ToolInstance.subscription_id == subscription_id,
            ToolInstance.tool_type == "sonarqube",
        )
        .first()
    )
    if not instance or not instance.service_url:
        return None
    try:
        secret_data = retrieve_secret(db, subscription_id, instance.credential_reference)
    except HTTPException:
        return None
    username = str(secret_data.get("username") or "").strip()
    api_token = str(
        secret_data.get("api_token")
        or secret_data.get("token")
        or secret_data.get("password")
        or ""
    ).strip()
    if not api_token:
        return None
    return ResolvedSonarQubeClientConfig(
        instance_id=instance.id,
        subscription_id=subscription_id,
        service_url=instance.service_url.rstrip("/"),
        username=username,
        api_token=api_token,
        namespace=instance.namespace,
        version=instance.version,
        status=instance.status,
    )


def resolve_sonarqube_instance(
    db: Session,
    subscription_id: str,
    require_active: bool = True,
) -> ResolvedSonarQubeClientConfig:
    cfg = resolve_sonarqube_instance_optional(
        db,
        subscription_id=subscription_id,
        require_active=require_active,
    )
    if not cfg:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Dedicated SonarQube instance has not been provisioned for this subscription.",
        )
    return cfg


def _normalize_harbor_project_slug(raw_name: str) -> str:
    cleaned = re.sub(r"[^a-z0-9._-]+", "-", str(raw_name or "").strip().lower())
    cleaned = re.sub(r"-{2,}", "-", cleaned).strip(".-")
    return cleaned[:63] if cleaned else "tenant-apps"


def _project_from_robot_username(robot_username: str) -> str:
    uname = str(robot_username or "").strip()
    if uname.lower().startswith("robot$") and "+" in uname:
        proj_part = uname[len("robot$"):].split("+", 1)[0].strip()
        if proj_part:
            return _normalize_harbor_project_slug(proj_part)
    return ""


def derive_harbor_project_for_instance(
    db: Optional[Session],
    instance: ToolInstance,
    subscription_namespace: str = "",
) -> str:
    if db is not None and instance.credential_reference:
        try:
            sec_row = (
                db.query(EncryptedSecret)
                .filter(
                    EncryptedSecret.subscription_id == instance.subscription_id,
                    EncryptedSecret.credential_reference == instance.credential_reference,
                )
                .first()
            )
            if sec_row and isinstance(sec_row.metadata_json, dict):
                meta_proj = str(
                    sec_row.metadata_json.get("harbor_project")
                    or sec_row.metadata_json.get("project")
                    or ""
                ).strip()
                if meta_proj:
                    return _normalize_harbor_project_slug(meta_proj)
        except Exception:
            pass
    sub_slug = str(instance.subscription_id or "").strip().lower().replace("_", "-")
    if sub_slug:
        return _normalize_harbor_project_slug(f"ci-{sub_slug}")
    base_ns = str(subscription_namespace or instance.namespace or "").strip()
    return _normalize_harbor_project_slug(base_ns)


def _derive_harbor_url_from_siblings(
    siblings: list[ToolInstance],
    tenant_ns: str,
) -> str:
    for sib in siblings:
        s_url = str(sib.service_url or "").strip()
        if not s_url:
            continue
        if ".svc" in s_url:
            return f"http://harbor.{tenant_ns}-harbor.svc:80"
    for sib in siblings:
        s_url = str(sib.service_url or "").strip()
        if not s_url:
            continue
        parsed = urlparse(s_url if "://" in s_url else f"http://{s_url}")
        host = (parsed.hostname or "").strip()
        if host and host not in ("127.0.0.1", "localhost"):
            return f"http://{host}:30083"
    return f"http://harbor.{tenant_ns}-harbor.svc:80"


def resolve_harbor_instance_optional(
    db: Session,
    subscription_id: str,
    require_active: bool = False,
) -> Optional[ResolvedHarborClientConfig]:
    if require_active:
        _assert_active_subscription(db, subscription_id)
    sub_obj = db.query(Subscription).filter(Subscription.id == subscription_id).first()
    instance = (
        db.query(ToolInstance)
        .filter(
            ToolInstance.subscription_id == subscription_id,
            ToolInstance.tool_type == "harbor",
        )
        .first()
    )

    secret_data: dict = {}
    if instance and instance.credential_reference:
        try:
            secret_data = retrieve_secret(db, subscription_id, instance.credential_reference)
        except HTTPException:
            secret_data = {}

    robot_username = str(
        secret_data.get("username")
        or secret_data.get("robot_username")
        or ""
    ).strip()
    robot_password = str(
        secret_data.get("password")
        or secret_data.get("api_token")
        or secret_data.get("token")
        or secret_data.get("secret")
        or ""
    ).strip()

    raw_project = str(
        secret_data.get("harbor_project")
        or secret_data.get("project")
        or ""
    ).strip()
    if not raw_project and instance and instance.credential_reference:
        sec_row = (
            db.query(EncryptedSecret)
            .filter(
                EncryptedSecret.subscription_id == subscription_id,
                EncryptedSecret.credential_reference == instance.credential_reference,
            )
            .first()
        )
        if sec_row and isinstance(sec_row.metadata_json, dict):
            raw_project = str(
                sec_row.metadata_json.get("harbor_project")
                or sec_row.metadata_json.get("project")
                or ""
            ).strip()
    if not raw_project and robot_username:
        raw_project = _project_from_robot_username(robot_username)

    sub_slug = str(subscription_id or "").strip().lower().replace("_", "-")
    if not raw_project:
        raw_project = f"ci-{sub_slug}" if sub_slug else ((sub_obj.namespace if sub_obj else "") or (instance.namespace if instance else ""))

    harbor_project = _normalize_harbor_project_slug(raw_project)

    raw_url = str(instance.service_url).strip().rstrip("/") if (instance and instance.service_url) else ""
    tenant_ns = ((sub_obj.namespace if sub_obj else "") or (instance.namespace if instance else "") or subscription_id).strip().lower().replace("_", "-")
    ns_value = (instance.namespace if instance else "") or (sub_obj.namespace if sub_obj else "") or tenant_ns
    status_value = instance.status if instance else "ACTIVE"
    instance_id_value = instance.id if instance else f"harbor-{subscription_id}"

    if not raw_url:
        siblings = (
            db.query(ToolInstance)
            .filter(ToolInstance.subscription_id == subscription_id)
            .all()
        )
        if not siblings and (not sub_obj or sub_obj.status != "ACTIVE"):
            return None
        raw_url = _derive_harbor_url_from_siblings(siblings, tenant_ns)

    parsed = urlparse(raw_url if "://" in raw_url else f"https://{raw_url}")
    registry_host = (parsed.netloc or raw_url.replace("https://", "").replace("http://", "")).rstrip("/")
    insecure = parsed.scheme.lower() == "http"
    service_url = f"{parsed.scheme.lower()}://{registry_host}" if parsed.scheme else f"https://{registry_host}"

    if robot_username and robot_password:
        jenkins_cred_id = re.sub(r"[^A-Za-z0-9_.-]+", "-", f"harbor-robot-{subscription_id}")[:64]
    else:
        jenkins_cred_id = "harbor-credentials"

    return ResolvedHarborClientConfig(
        instance_id=instance_id_value,
        subscription_id=subscription_id,
        service_url=service_url,
        registry_host=registry_host,
        harbor_project=harbor_project,
        robot_username=robot_username,
        robot_password=robot_password,
        jenkins_credential_id=jenkins_cred_id,
        insecure=insecure,
        namespace=ns_value,
        status=status_value,
    )
