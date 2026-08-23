from dotenv import load_dotenv
from pathlib import Path
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

import os, uuid, logging, json, re
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Any, Dict

import jwt, bcrypt, httpx, asyncio
from fastapi import FastAPI, APIRouter, HTTPException, Depends, Request, Response, UploadFile, File, Form, Query
from emergentintegrations.llm.chat import LlmChat, UserMessage
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, EmailStr

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

JWT_SECRET = os.environ['JWT_SECRET']
JWT_ALG = "HS256"

app = FastAPI(title="ZoneQA Bassett Testing")
api = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("zoneqa")

def now_iso():
    return datetime.now(timezone.utc).isoformat()

def new_id():
    return str(uuid.uuid4())

def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()

def verify_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode(), hashed.encode())
    except Exception:
        return False

def create_token(user):
    payload = {"sub": user["id"], "email": user["email"], "role": user["role"],
               "exp": datetime.now(timezone.utc) + timedelta(days=7), "type": "access"}
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)

async def get_current_user(request: Request):
    token = request.cookies.get("access_token")
    if not token:
        h = request.headers.get("Authorization", "")
        if h.startswith("Bearer "):
            token = h[7:]
    if not token:
        raise HTTPException(401, "Not authenticated")
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG])
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid token")
    user = await db.users.find_one({"id": payload["sub"]}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(401, "User not found")
    if user.get("active") is False or user.get("deleted_at"):
        raise HTTPException(403, "This account is inactive")
    return user

def require_roles(*roles):
    async def checker(user=Depends(get_current_user)):
        if roles and user["role"] not in roles:
            raise HTTPException(403, "Insufficient permissions")
        return user
    return checker

# Writers = everyone except read-only viewers
async def require_writer(user=Depends(get_current_user)):
    if user["role"] == "viewer":
        raise HTTPException(403, "Viewers have read-only access")
    return user

# ---------- Auth models ----------
class RegisterIn(BaseModel):
    email: EmailStr
    password: str
    name: str
    role: str = "tester"

class LoginIn(BaseModel):
    email: EmailStr
    password: str

# ---------- Auth endpoints ----------
@api.post("/auth/register")
async def register(body: RegisterIn, response: Response, admin=Depends(require_roles("admin"))):
    email = body.email.lower()
    if body.role not in ("admin", "qa_manager", "tester", "developer", "viewer"):
        raise HTTPException(400, "Invalid role")
    if await db.users.find_one({"email": email}):
        raise HTTPException(400, "Email already registered")
    user = {"id": new_id(), "email": email, "name": body.name, "role": body.role,
            "password_hash": hash_password(body.password), "created_at": now_iso(), "active": True}
    await db.users.insert_one(user)
    return {"user": {k: user[k] for k in ("id", "email", "name", "role")}}

@api.post("/auth/login")
async def login(body: LoginIn, response: Response):
    email = body.email.lower()
    user = await db.users.find_one({"email": email})
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(401, "Invalid email or password")
    if user.get("active") is False or user.get("deleted_at"):
        raise HTTPException(403, "This account is inactive")
    token = create_token(user)
    response.set_cookie("access_token", token, httponly=True, secure=True, samesite="none", max_age=604800, path="/")
    return {"token": token, "user": {k: user[k] for k in ("id", "email", "name", "role")}}

# Emergent-managed Google Auth: exchange session_id for our own app JWT.
# REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
@api.post("/auth/google/session")
async def google_session(body: Dict[str, Any], response: Response):
    session_id = body.get("session_id")
    if not session_id:
        raise HTTPException(400, "session_id required")
    async with httpx.AsyncClient(timeout=15) as hc:
        r = await hc.get("https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data",
                         headers={"X-Session-ID": session_id})
    if r.status_code != 200:
        raise HTTPException(401, "Invalid or expired Google session")
    data = r.json()
    email = data["email"].lower()
    user = await db.users.find_one({"email": email})
    if not user:
        user = {"id": new_id(), "email": email, "name": data.get("name") or email, "role": "viewer",
                "password_hash": "", "auth_provider": "google", "picture": data.get("picture", ""),
                "created_at": now_iso(), "active": True}
        await db.users.insert_one(dict(user))
    else:
        if user.get("active") is False or user.get("deleted_at"):
            raise HTTPException(403, "This account is inactive")
        await db.users.update_one({"email": email}, {"$set": {"picture": data.get("picture", "")}})
    token = create_token(user)
    response.set_cookie("access_token", token, httponly=True, secure=True, samesite="none", max_age=604800, path="/")
    return {"token": token, "user": {k: user[k] for k in ("id", "email", "name", "role")}}

@api.post("/auth/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", path="/")
    return {"ok": True}

@api.get("/auth/me")
async def me(user=Depends(get_current_user)):
    return user

USER_ROLES = ("admin", "qa_manager", "tester", "developer", "viewer")
USER_REFERENCE_FIELDS = {
    "testcases": ("assignee_id", "assigned_to_id", "created_by_id"),
    "findings": ("assignee_id", "assigned_to_id", "created_by_id"),
    "retests": ("reviewer_id", "assigned_to_id", "created_by_id"),
    "regression_runs": ("started_by_id", "reviewer_id", "created_by_id"),
    "comments": ("author_id",),
    "attachments": ("uploaded_by_id",),
    "calendar_events": ("owner_id", "created_by_id"),
}

async def _active_admin_count(exclude_id=None):
    query = {"role": "admin", "active": {"$ne": False}, "deleted_at": {"$exists": False}}
    if exclude_id:
        query["id"] = {"$ne": exclude_id}
    return await db.users.count_documents(query)

async def _user_impact(user_id):
    references = {}
    for collection, fields in USER_REFERENCE_FIELDS.items():
        per_collection = {}
        for field in fields:
            count = await db[collection].count_documents({field: user_id})
            if count:
                per_collection[field] = count
        if per_collection:
            references[collection] = per_collection
    return {
        "references": references,
        "total_references": sum(sum(fields.values()) for fields in references.values()),
    }

@api.get("/users")
async def list_users(include_deleted: bool = False, user=Depends(get_current_user)):
    query = {} if include_deleted and user.get("role") == "admin" else {"deleted_at": {"$exists": False}}
    return await db.users.find(query, {"_id": 0, "password_hash": 0}).to_list(1000)

@api.get("/users/{id}/impact")
async def user_impact(id: str, admin=Depends(require_roles("admin"))):
    target = await db.users.find_one({"id": id}, {"_id": 0, "password_hash": 0})
    if not target:
        raise HTTPException(404, "User not found")
    return {**await _user_impact(id), "user": target}

@api.put("/users/{id}")
async def update_user(id: str, body: Dict[str, Any], admin=Depends(require_roles("admin"))):
    target = await db.users.find_one({"id": id})
    if not target or target.get("deleted_at"):
        raise HTTPException(404, "User not found")
    allowed = {}
    if "name" in body:
        name = str(body["name"]).strip()
        if not name:
            raise HTTPException(400, "Name is required")
        allowed["name"] = name
    if "email" in body:
        email = str(body["email"]).strip().lower()
        if not email:
            raise HTTPException(400, "Email is required")
        duplicate = await db.users.find_one({"email": email, "id": {"$ne": id}, "deleted_at": {"$exists": False}})
        if duplicate:
            raise HTTPException(409, "Another user already uses this email")
        allowed["email"] = email
    if "role" in body:
        role = body["role"]
        if role not in USER_ROLES:
            raise HTTPException(400, "Invalid role")
        if target.get("role") == "admin" and role != "admin" and await _active_admin_count(id) == 0:
            raise HTTPException(409, "The last active administrator cannot be demoted")
        allowed["role"] = role
    if not allowed:
        raise HTTPException(400, "No editable fields supplied")
    allowed["updated_at"] = now_iso()
    res = await db.users.find_one_and_update({"id": id}, {"$set": allowed},
                                             projection={"_id": 0, "password_hash": 0}, return_document=True)
    await log_activity("users", id, "profile updated", admin, ", ".join(sorted(allowed.keys())))
    return res

@api.put("/users/{id}/role")
async def update_user_role(id: str, body: Dict[str, Any], admin=Depends(require_roles("admin"))):
    return await update_user(id, {"role": body.get("role")}, admin)

@api.post("/users/{id}/deactivate")
async def deactivate_user(id: str, admin=Depends(require_roles("admin"))):
    if id == admin["id"]:
        raise HTTPException(409, "You cannot deactivate your own account")
    target = await db.users.find_one({"id": id})
    if not target or target.get("deleted_at"):
        raise HTTPException(404, "User not found")
    if target.get("role") == "admin" and await _active_admin_count(id) == 0:
        raise HTTPException(409, "The last active administrator cannot be deactivated")
    await db.users.update_one({"id": id}, {"$set": {"active": False, "deactivated_at": now_iso(),
                                                     "deactivated_by": admin["id"], "updated_at": now_iso()}})
    await log_activity("users", id, "deactivated", admin)
    return {"ok": True}

@api.post("/users/{id}/reactivate")
async def reactivate_user(id: str, admin=Depends(require_roles("admin"))):
    target = await db.users.find_one({"id": id, "deleted_at": {"$exists": False}})
    if not target:
        raise HTTPException(404, "User not found")
    await db.users.update_one({"id": id}, {"$set": {"active": True, "updated_at": now_iso()},
                                               "$unset": {"deactivated_at": "", "deactivated_by": ""}})
    await log_activity("users", id, "reactivated", admin)
    return {"ok": True}

@api.delete("/users/{id}")
async def delete_user(id: str, confirm: bool = False, admin=Depends(require_roles("admin"))):
    if not confirm:
        raise HTTPException(400, "Deletion requires confirm=true")
    if id == admin["id"]:
        raise HTTPException(409, "You cannot delete your own account")
    target = await db.users.find_one({"id": id})
    if not target or target.get("deleted_at"):
        raise HTTPException(404, "User not found")
    if target.get("active", True):
        raise HTTPException(409, "Deactivate the user before deleting them")
    if target.get("role") == "admin" and await _active_admin_count(id) == 0:
        raise HTTPException(409, "The last active administrator cannot be deleted")
    impact = await _user_impact(id)
    # Soft-delete and anonymize authentication data. IDs remain intact so historical QA
    # records, comments, evaluations, and audit trails never become orphaned.
    tombstone = f"deleted-{id}@invalid.local"
    await db.users.update_one({"id": id}, {"$set": {
        "name": "Deleted User", "email": tombstone, "role": "viewer", "active": False,
        "password_hash": "", "auth_provider": "deleted", "deleted_at": now_iso(),
        "deleted_by": admin["id"], "updated_at": now_iso(),
    }, "$unset": {"picture": ""}})
    await log_activity("users", id, "deleted (history preserved)", admin,
                       json.dumps({"previous_email": target.get("email"), **impact}))
    return {"ok": True, "history_preserved": True, **impact}

# ---------- Generic collection CRUD factory ----------
COLLECTIONS = {
    "projects": "projects",
    "municipalities": "municipalities",
    "properties": "properties",
    "testcases": "testcases",
    "responses": "responses",
    "goldstandards": "goldstandards",
    "evidence": "evidence",
    "evaluations": "evaluations",
    "findings": "findings",
    "retests": "retests",
    "regression_suites": "regression_suites",
    "regression_runs": "regression_runs",
    "demos": "demos",
    "models": "models",
    "versions": "versions",
    "comments": "comments",
    "annotations": "annotations",
    "claims": "claims",
    "calendar_events": "calendar_events",
    "test_runs": "test_runs",
    "activities": "activities",
    "config": "config",
}

AUTOMATED_ACTIVITY_RE = re.compile(r"pytest|TEST_iter|TEST_i8|curl smoke|automated.test", re.I)

async def log_activity(entity_type, entity_id, action, user, detail=""):
    doc = {
        "id": new_id(), "entity_type": entity_type, "entity_id": entity_id,
        "action": action, "user": user.get("name", "system") if isinstance(user, dict) else str(user),
        "detail": detail, "created_at": now_iso(), "_log": True,
    }
    # Write-time hygiene: activities generated by automated test tooling are tagged so they
    # never pollute user-facing feeds (admin can still view via ?include_test_data=true).
    if AUTOMATED_ACTIVITY_RE.search(f"{action} {detail}"):
        doc["source"] = "automated_test"
    await db.activities.insert_one(doc)

def clean(doc):
    doc = dict(doc)
    doc.pop("_id", None)
    return doc

async def crud_list(coll, filt=None):
    filt = filt or {}
    docs = await db[coll].find(filt, {"_id": 0}).to_list(5000)
    return docs

async def crud_get(coll, id):
    doc = await db[coll].find_one({"id": id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, f"{coll} not found")
    return doc

async def crud_create(coll, body, user):
    doc = dict(body)
    if coll == "versions" and user.get("role") not in ("admin", "qa_manager"):
        raise HTTPException(403, "Only administrators and QA managers can manage Bassett versions")
    if coll == "versions":
        if not str(doc.get("name") or "").strip() or not str(doc.get("release_number") or "").strip():
            raise HTTPException(400, "Version name and release number are required")
        doc["name"] = str(doc["name"]).strip()
        doc["release_number"] = str(doc["release_number"]).strip()
        cfg = await db.config.find_one({"id": "global"}, {"_id": 0}) or DEFAULT_CONFIG
        if doc.get("version_type") and doc["version_type"] not in cfg.get("version_types", []):
            raise HTTPException(400, "Invalid Bassett version type")
        if doc.get("release_channel") and doc["release_channel"] not in cfg.get("release_channels", []):
            raise HTTPException(400, "Invalid release channel")
        duplicate = await db.versions.find_one({"$or": [{"name": doc.get("name")}, {"release_number": doc.get("release_number")}]})
        if duplicate:
            raise HTTPException(409, "A Bassett version with this name or release number already exists")
    doc["id"] = doc.get("id") or new_id()
    doc["created_at"] = now_iso()
    doc["created_by"] = user["name"]
    doc["updated_at"] = now_iso()
    if coll == "versions" and doc.get("active"):
        await db.versions.update_many({}, {"$set": {"active": False}})
    await db[coll].insert_one(doc)
    await log_activity(coll, doc["id"], "created", user, doc.get("name") or doc.get("title") or "")
    return clean(doc)

async def crud_update(coll, id, body, user):
    if coll == "versions" and user.get("role") not in ("admin", "qa_manager"):
        raise HTTPException(403, "Only administrators and QA managers can manage Bassett versions")
    if coll == "versions":
        cfg = await db.config.find_one({"id": "global"}, {"_id": 0}) or DEFAULT_CONFIG
        if body.get("version_type") and body["version_type"] not in cfg.get("version_types", []):
            raise HTTPException(400, "Invalid Bassett version type")
        if body.get("release_channel") and body["release_channel"] not in cfg.get("release_channels", []):
            raise HTTPException(400, "Invalid release channel")
        duplicate_filters = []
        if body.get("name"):
            duplicate_filters.append({"name": body["name"]})
        if body.get("release_number"):
            duplicate_filters.append({"release_number": body["release_number"]})
        if duplicate_filters and await db.versions.find_one({"id": {"$ne": id}, "$or": duplicate_filters}):
            raise HTTPException(409, "A Bassett version with this name or release number already exists")
    if coll == "regression_runs":
        existing = await db[coll].find_one({"id": id}, {"_id": 0, "locked": 1})
        if existing and existing.get("locked"):
            raise HTTPException(403, "Regression runs are locked historical records and cannot be edited")
    body = {k: v for k, v in body.items() if k not in ("id", "created_at", "created_by", "_id")}
    body["updated_at"] = now_iso()
    if coll == "versions" and body.get("active"):
        await db.versions.update_many({"id": {"$ne": id}}, {"$set": {"active": False}})
    res = await db[coll].find_one_and_update({"id": id}, {"$set": body}, return_document=True)
    if not res:
        raise HTTPException(404, "Not found")
    await log_activity(coll, id, "updated", user)
    return clean(res)

async def crud_delete(coll, id, user):
    if coll == "versions" and user.get("role") not in ("admin", "qa_manager"):
        raise HTTPException(403, "Only administrators and QA managers can manage Bassett versions")
    if coll == "versions":
        existing = await db.versions.find_one({"id": id}, {"_id": 0})
        if not existing:
            raise HTTPException(404, "Version not found")
        name = existing.get("name")
        checks = {
            "evaluations": {"bassett_version": name},
            "responses": {"model_version": name},
            "findings": {"version_found": name},
            "retests": {"$or": [{"original_bassett_version": name}, {"new_bassett_version": name}]},
            "regression_runs": {"bassett_version": name},
            "release_decisions": {"version": name},
        }
        references = {collection: await db[collection].count_documents(query)
                      for collection, query in checks.items()}
        references = {collection: count for collection, count in references.items() if count}
        if references:
            raise HTTPException(409, f"Version is used by historical records and cannot be deleted: {references}")
    if coll == "regression_runs":
        existing = await db[coll].find_one({"id": id}, {"_id": 0, "locked": 1})
        if existing and existing.get("locked") and user.get("role") != "admin":
            raise HTTPException(403, "Locked regression runs can only be deleted by an administrator")
    await db[coll].delete_one({"id": id})
    if coll == "testcases":
        # Cascade: child records are meaningless without their test case (prevents orphaned data)
        cascaded = {}
        for child in ("evaluations", "responses", "annotations", "claims", "goldstandards", "retests", "test_runs", "findings"):
            r = await db[child].delete_many({"testcase_id": id})
            if r.deleted_count:
                cascaded[child] = r.deleted_count
        if cascaded:
            await log_activity(coll, id, "cascade deleted children", user, json.dumps(cascaded))
    await log_activity(coll, id, "deleted", user)
    return {"ok": True}

def register_crud(name, coll):
    @api.get(f"/{name}")
    async def _list(user=Depends(get_current_user)):
        return await crud_list(coll)

    @api.get(f"/{name}/{{id}}")
    async def _get(id: str, user=Depends(get_current_user)):
        return await crud_get(coll, id)

    @api.post(f"/{name}")
    async def _create(body: Dict[str, Any], user=Depends(require_writer)):
        return await crud_create(coll, body, user)

    @api.put(f"/{name}/{{id}}")
    async def _update(id: str, body: Dict[str, Any], user=Depends(require_writer)):
        return await crud_update(coll, id, body, user)

    @api.delete(f"/{name}/{{id}}")
    async def _delete(id: str, user=Depends(require_writer)):
        return await crud_delete(coll, id, user)

for _n, _c in COLLECTIONS.items():
    if _n in ("config", "activities", "comments"):
        continue
    register_crud(_n, _c)

# ---------- Relational fetch helpers ----------
@api.get("/testcases/{id}/full")
async def testcase_full(id: str, user=Depends(get_current_user)):
    tc = await crud_get("testcases", id)
    responses = await crud_list("responses", {"testcase_id": id})
    annotations = await crud_list("annotations", {"testcase_id": id})
    claims = await crud_list("claims", {"testcase_id": id})
    gold = await db.goldstandards.find_one({"testcase_id": id}, {"_id": 0})
    evals = await crud_list("evaluations", {"testcase_id": id})
    findings = await crud_list("findings", {"testcase_id": id})
    retests = await crud_list("retests", {"testcase_id": id})
    activities = await db.activities.find({"entity_id": id, "source": {"$ne": "automated_test"}}, {"_id": 0}).sort("created_at", -1).to_list(200)
    evidence_ids = tc.get("evidence_ids", [])
    evidence = await db.evidence.find({"id": {"$in": evidence_ids}}, {"_id": 0}).to_list(200) if evidence_ids else []
    # Freshness: flag evidence older than the municipality's latest known ordinance amendment
    munis_map = {m["id"]: m for m in await crud_list("municipalities")}
    for ev in evidence:
        m = munis_map.get(ev.get("municipality_id"))
        lad = (m or {}).get("latest_amendment_date")
        eff = ev.get("effective_date")
        if ev.get("superseded_date"):
            ev["freshness_warning"] = f"Superseded on {ev['superseded_date']} — do not rely on this version."
        elif lad and eff and eff < lad:
            ev["freshness_warning"] = f"Predates {m['name']}'s latest known amendment ({lad}) — re-verify against the current ordinance."
    project = await db.projects.find_one({"id": tc.get("project_id")}, {"_id": 0})
    muni = await db.municipalities.find_one({"id": tc.get("municipality_id")}, {"_id": 0})
    prop = await db.properties.find_one({"id": tc.get("property_id")}, {"_id": 0})
    variants = await db.testcases.find({"variant_of": id}, {"_id": 0, "id": 1, "name": 1, "status": 1, "created_at": 1}).to_list(50)
    for v in variants:
        v_evals = await db.evaluations.find({"testcase_id": v["id"], "model": "Bassett"}, {"_id": 0, "final_result": 1, "created_at": 1}).sort("created_at", -1).to_list(1)
        v["latest_result"] = v_evals[0]["final_result"] if v_evals else None
    parent = await db.testcases.find_one({"id": tc.get("variant_of")}, {"_id": 0, "id": 1, "name": 1}) if tc.get("variant_of") else None
    test_runs = await db.test_runs.find({"testcase_id": id}, {"_id": 0}).sort("run_date", -1).to_list(50)
    gold_stale_evidence = [ev.get("document_name", "evidence") for ev in evidence if ev.get("freshness_warning")]
    return {"testcase": tc, "responses": responses, "gold_standard": gold, "evaluations": evals,
            "findings": findings, "retests": retests, "activities": activities, "evidence": evidence,
            "project": project, "municipality": muni, "property": prop, "annotations": annotations,
            "claims": claims, "variants": variants, "parent": parent, "test_runs": test_runs,
            "gold_stale": bool(gold and gold_stale_evidence), "gold_stale_evidence": gold_stale_evidence}

@api.get("/list/testcases-enriched")
async def testcases_enriched(user=Depends(get_current_user)):
    tcs = await crud_list("testcases")
    projects = {p["id"]: p for p in await crud_list("projects")}
    munis = {m["id"]: m for m in await crud_list("municipalities")}
    evals = await crud_list("evaluations")
    stale_map = await compute_stale_gold_map()
    eval_by_tc = {}
    for e in evals:
        eval_by_tc.setdefault(e["testcase_id"], []).append(e)
    for tc in tcs:
        tc["project_name"] = projects.get(tc.get("project_id"), {}).get("name")
        m = munis.get(tc.get("municipality_id"))
        tc["municipality_name"] = f"{m['name']}, {m['state']}" if m else None
        bassett_evals = [e for e in eval_by_tc.get(tc["id"], []) if e.get("model") == "Bassett"]
        tc["bassett_result"] = bassett_evals[-1].get("final_result") if bassett_evals else None
        tc["gold_stale"] = tc["id"] in stale_map
    return tcs

# ---------- Comments & Activity ----------
@api.get("/comments/{entity_id}")
async def get_comments(entity_id: str, user=Depends(get_current_user), include_test_data: str = "false"):
    filt = {"entity_id": entity_id}
    if include_test_data.lower() != "true":
        filt["source"] = {"$ne": "automated_test"}
    return await db.comments.find(filt, {"_id": 0}).sort("created_at", 1).to_list(500)

@api.post("/comments")
async def add_comment(body: Dict[str, Any], user=Depends(require_writer)):
    text = (body.get("text") or "").strip()
    if not text:
        raise HTTPException(400, "Comment text required")
    parent_id = body.get("parent_id")
    if parent_id:
        parent = await db.comments.find_one({"id": parent_id}, {"_id": 0})
        if not parent:
            raise HTTPException(404, "Parent comment not found")
        if parent.get("parent_id"):
            parent_id = parent["parent_id"]  # keep threads one level deep — reply to a reply attaches to the root
    # mentions: list of {id, name} chosen from the @-picker; validate against real users
    mentions = []
    for m in (body.get("mentions") or [])[:10]:
        u = await db.users.find_one({"id": m.get("id")}, {"_id": 0, "id": 1, "name": 1})
        if u:
            mentions.append({"id": u["id"], "name": u["name"]})
    doc = {"id": new_id(), "entity_id": body["entity_id"], "entity_type": body.get("entity_type", ""),
           "text": text, "author": user["name"], "author_id": user["id"],
           "parent_id": parent_id or None, "mentions": mentions, "deleted": False, "created_at": now_iso()}
    if AUTOMATED_ACTIVITY_RE.search(text):
        doc["source"] = "automated_test"
    await db.comments.insert_one(doc)
    if body.get("entity_type") in ("testcases", "findings"):
        detail = f"“{text[:80]}”" + (f" — mentioned {', '.join(m['name'] for m in mentions)}" if mentions else "")
        await log_activity(body["entity_type"], body["entity_id"], "commented", user, detail)
    return clean(doc)

@api.delete("/comments/{id}")
async def delete_comment(id: str, user=Depends(require_writer)):
    c = await db.comments.find_one({"id": id}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Comment not found")
    if c.get("author_id") != user["id"] and user["role"] not in ("admin", "qa_manager"):
        raise HTTPException(403, "Only the author or an admin can delete this comment")
    # Soft delete so replies keep their thread context
    await db.comments.update_one({"id": id}, {"$set": {"deleted": True, "text": "", "mentions": [],
                                                       "deleted_by": user["name"], "deleted_at": now_iso()}})
    return {"ok": True}

# ---------- Assignments ----------
ASSIGNABLE = {"testcases": "testcases", "findings": "findings", "evaluations": "evaluations"}

@api.post("/assign")
async def assign_entity(body: Dict[str, Any], user=Depends(require_writer)):
    etype, eid = body.get("entity_type"), body.get("entity_id")
    if etype not in ASSIGNABLE:
        raise HTTPException(400, f"entity_type must be one of {list(ASSIGNABLE)}")
    doc = await db[ASSIGNABLE[etype]].find_one({"id": eid}, {"_id": 0})
    if not doc:
        raise HTTPException(404, f"{etype} not found")
    assignee_id = body.get("assignee_id")
    if assignee_id:
        assignee = await db.users.find_one(
            {"id": assignee_id, "active": {"$ne": False}, "deleted_at": {"$exists": False}},
            {"_id": 0, "id": 1, "name": 1}
        )
        if not assignee:
            raise HTTPException(404, "Active assignee user not found")
        fields = {"assignee_id": assignee["id"], "assignee_name": assignee["name"],
                  "assigned_by": user["name"], "assigned_at": now_iso(), "updated_at": now_iso()}
        action = f"assigned to {assignee['name']}"
    else:
        fields = {"assignee_id": None, "assignee_name": None,
                  "assigned_by": user["name"], "assigned_at": now_iso(), "updated_at": now_iso()}
        action = "unassigned"
    await db[ASSIGNABLE[etype]].update_one({"id": eid}, {"$set": fields})
    await log_activity(etype, eid, action, user)
    return await crud_get(ASSIGNABLE[etype], eid)

@api.get("/activities")
async def all_activities(user=Depends(get_current_user), include_test_data: str = "false"):
    filt = {}
    if not (include_test_data.lower() == "true" and user["role"] in ("admin", "qa_manager")):
        filt = {"source": {"$ne": "automated_test"}}
    return await db.activities.find(filt, {"_id": 0}).sort("created_at", -1).to_list(300)

# ---------- Finding status history ----------
@api.post("/findings/{id}/status")
async def update_finding_status(id: str, body: Dict[str, Any], user=Depends(require_writer)):
    f = await crud_get("findings", id)
    history = f.get("status_history", [])
    history.append({"from": f.get("developer_status"), "to": body["status"],
                    "by": user["name"], "at": now_iso(), "note": body.get("note", "")})
    await db.findings.update_one({"id": id}, {"$set": {
        "developer_status": body["status"], "status_history": history, "updated_at": now_iso(),
        **({"resolution": body["resolution"]} if body.get("resolution") else {}),
        **({"root_cause": body["root_cause"]} if body.get("root_cause") else {}),
    }})
    await log_activity("findings", id, f"status → {body['status']}", user)
    return await crud_get("findings", id)

# ---------- Config (admin lookups) ----------
@api.get("/config")
async def get_config(user=Depends(get_current_user)):
    doc = await db.config.find_one({"id": "global"}, {"_id": 0})
    doc = doc or {}
    integ = doc.get("integrations") or {}
    if integ:
        doc["integrations"] = {**integ, "bassett_api_key": "", "bassett_api_key_set": bool(integ.get("bassett_api_key"))}
    return doc

@api.put("/config")
async def update_config(body: Dict[str, Any], user=Depends(get_current_user)):
    if user["role"] not in ("admin", "qa_manager"):
        raise HTTPException(403, "Admin only")
    body["id"] = "global"
    if "integrations" in body:
        existing = await db.config.find_one({"id": "global"}, {"_id": 0}) or {}
        incoming = body["integrations"] or {}
        merged = {**(existing.get("integrations") or {}), **incoming}
        merged.pop("bassett_api_key_set", None)
        # Empty string preserves the stored key; explicit null clears it.
        if "bassett_api_key" in incoming and incoming["bassett_api_key"] is None:
            merged["bassett_api_key"] = ""
        elif not incoming.get("bassett_api_key"):
            merged["bassett_api_key"] = (existing.get("integrations") or {}).get("bassett_api_key", "")
        body["integrations"] = merged
    await db.config.update_one({"id": "global"}, {"$set": body}, upsert=True)
    return await get_config(user)

# ---------- Dashboard / Analytics ----------
@api.get("/dashboard/stats")
async def dashboard_stats(user=Depends(get_current_user)):
    projects = await crud_list("projects")
    tcs = await crud_list("testcases")
    findings = await crud_list("findings")
    evals = await crud_list("evaluations")
    demos = await crud_list("demos")
    regruns = await crud_list("regression_runs")

    def cnt(items, key, val):
        return len([i for i in items if i.get(key) == val])

    # CANONICAL: latest Bassett evaluation per test case (same record set as /api/metrics/summary
    # and /api/analytics/performance) — orphaned evals excluded, retest historicals superseded by recency.
    valid_ids = {t["id"] for t in tcs}
    latest_b = {}
    for e in sorted([x for x in evals if x.get("model") == "Bassett" and x["testcase_id"] in valid_ids],
                    key=lambda x: x.get("created_at", "")):
        latest_b[e["testcase_id"]] = e
    bassett_evals = list(latest_b.values())
    passed = len([e for e in bassett_evals if e.get("final_result") in ("Pass", "Pass with Minor Issues")])
    failed = len([e for e in bassett_evals if e.get("final_result") in ("Fail", "Critical Fail")])
    scored = [e for e in bassett_evals if e.get("overall_score") is not None]
    accuracy = round(sum(e["overall_score"] for e in scored) / len(scored), 1) if scored else 0

    open_findings = [f for f in findings if f.get("developer_status") not in ("Fixed", "Closed", "Won't Fix", "Duplicate")]
    return {
        "active_projects": cnt(projects, "status", "Active"),
        "tests_ready_review": cnt(tcs, "status", "Ready for Evaluation"),
        "tests_in_progress": cnt(tcs, "status", "Testing"),
        "tests_awaiting_evidence": cnt(tcs, "status", "Awaiting Evidence"),
        "bassett_passed": passed,
        "bassett_failed": failed,
        "critical_findings": len([f for f in findings if f.get("criticality", 0) >= 4]),
        "open_findings": len(open_findings),
        "awaiting_fix": cnt(findings, "developer_status", "In Development"),
        "ready_for_retest": cnt(findings, "developer_status", "Ready for Retest"),
        "regression_failures": sum(r.get("failed", 0) for r in regruns),
        "demo_approved": cnt(demos, "status", "Approved"),
        "bassett_accuracy": accuracy,
        "total_tests": len(tcs),
        "total_findings": len(findings),
    }

@api.get("/analytics/performance")
async def analytics_performance(user=Depends(get_current_user),
                                version: str = "", environment: str = "", project_id: str = "",
                                municipality_id: str = "", category: str = "", criticality: str = "",
                                include_variants: str = "true", date_from: str = "", date_to: str = ""):
    tcs = {t["id"]: t for t in await crud_list("testcases")}
    # Test-case-level filters
    if project_id:
        tcs = {k: v for k, v in tcs.items() if v.get("project_id") == project_id}
    if municipality_id:
        tcs = {k: v for k, v in tcs.items() if v.get("municipality_id") == municipality_id}
    if category:
        tcs = {k: v for k, v in tcs.items() if v.get("category") == category}
    if criticality:
        tcs = {k: v for k, v in tcs.items() if str(v.get("criticality")) == criticality}
    if include_variants.lower() == "false":
        tcs = {k: v for k, v in tcs.items() if not v.get("variant_of")}
    raw = [e for e in await crud_list("evaluations") if e["testcase_id"] in tcs]
    # Evaluation-level filters (version applies to Bassett evals; benchmarks have no Bassett version)
    if version:
        raw = [e for e in raw if e.get("model") != "Bassett" or e.get("bassett_version") == version]
    if environment:
        raw = [e for e in raw if (e.get("environment") or tcs.get(e["testcase_id"], {}).get("environment") or "Production") == environment]
    if date_from:
        raw = [e for e in raw if (e.get("created_at") or "") >= date_from]
    if date_to:
        raw = [e for e in raw if (e.get("created_at") or "")[:10] <= date_to]
    latest = {}
    for e in sorted(raw, key=lambda x: x.get("created_at", "")):
        latest[(e["testcase_id"], e.get("model"))] = e
    evals = list(latest.values())
    scope_parts = ["Latest non-retest evaluation for each test case",
                   f"Bassett version: {version}" if version else "regardless of Bassett version",
                   f"environment: {environment}" if environment else None,
                   "variants excluded" if include_variants.lower() == "false" else "variants included",
                   f"category: {category}" if category else None,
                   f"criticality: {criticality}" if criticality else None,
                   f"from {date_from}" if date_from else None, f"to {date_to}" if date_to else None,
                   "retests excluded", "Pass includes 'Pass with Minor Issues'"]
    scope = " · ".join([p for p in scope_parts if p])
    munis = {m["id"]: m for m in await crud_list("municipalities")}
    dims = ["accuracy", "citation_accuracy", "interpretation", "calculation", "context", "completeness", "usefulness"]

    by_model = {}
    for e in evals:
        m = e.get("model", "?")
        by_model.setdefault(m, {"scores": [], "pass": 0, "fail": 0})
        if e.get("overall_score") is not None:
            by_model[m]["scores"].append(e["overall_score"])
        if e.get("final_result") in ("Pass", "Pass with Minor Issues"):
            by_model[m]["pass"] += 1
        elif e.get("final_result") in ("Fail", "Critical Fail"):
            by_model[m]["fail"] += 1
    model_summary = [{"model": k, "avg_score": round(sum(v["scores"]) / len(v["scores"]), 1) if v["scores"] else 0,
                      "passed": v["pass"], "failed": v["fail"]} for k, v in by_model.items()]

    # by category (Bassett only)
    cat = {}
    for e in [x for x in evals if x.get("model") == "Bassett" and x.get("overall_score") is not None]:
        c = tcs.get(e["testcase_id"], {}).get("category", "Uncategorized")
        cat.setdefault(c, [])
        cat[c].append(e["overall_score"])
    by_category = [{"category": k, "avg_score": round(sum(v) / len(v), 1), "count": len(v)} for k, v in cat.items()]

    # dimension averages Bassett
    dim_avg = {}
    b = [e for e in evals if e.get("model") == "Bassett"]
    for d in dims:
        vals = [e["scores"][d] for e in b if e.get("scores", {}).get(d) is not None]
        dim_avg[d] = round(sum(vals) / len(vals), 1) if vals else 0

    # competitive: wins/losses/shared failures
    wins = losses = shared_fail = 0
    by_tc = {}
    for e in evals:
        by_tc.setdefault(e["testcase_id"], {})[e.get("model")] = e
    for tid, models in by_tc.items():
        bs = models.get("Bassett", {}).get("overall_score")
        others = [models[m].get("overall_score") for m in models if m != "Bassett" and models[m].get("overall_score") is not None]
        if bs is None or not others:
            continue
        best_other = max(others)
        if bs > best_other + 0.5:
            wins += 1
        elif bs < best_other - 0.5:
            losses += 1
        if bs < 5 and all(o < 5 for o in others):
            shared_fail += 1

    return {"model_summary": model_summary, "by_category": by_category, "dimension_averages": dim_avg,
            "wins": wins, "losses": losses, "shared_failures": shared_fail, "scope": scope}

@api.get("/comparison/{testcase_id}")
async def comparison(testcase_id: str, user=Depends(get_current_user)):
    return await testcase_full(testcase_id, user)

# ---------- Bulk CSV import ----------
PASS_SET = ("Pass", "Pass with Minor Issues")
FAIL_SET = ("Fail", "Critical Fail")
CLOSED_FINDING = ("Fixed", "Closed", "Won't Fix", "Duplicate")

# ---------- Stale Gold Standard detection (shared helper) ----------
async def compute_stale_gold_map():
    """Return {testcase_id: [stale evidence titles]} where the test's supporting evidence is stale
    (superseded, or effective before the municipality's latest known ordinance amendment)."""
    munis = {m["id"]: m for m in await crud_list("municipalities")}
    evidence = {e["id"]: e for e in await crud_list("evidence")}
    out = {}
    for tc in await crud_list("testcases"):
        stale = []
        for eid in tc.get("evidence_ids", []):
            ev = evidence.get(eid)
            if not ev:
                continue
            m = munis.get(ev.get("municipality_id"))
            lad = (m or {}).get("latest_amendment_date")
            if ev.get("superseded_date") or (lad and ev.get("effective_date") and ev["effective_date"] < lad):
                stale.append(ev.get("document_name", "evidence"))
        if stale:
            out[tc["id"]] = stale
    return out

# ---------- Regression suite execution ----------
def _delta_status(baseline_result, current_result):
    b_pass = baseline_result in PASS_SET
    b_fail = baseline_result in FAIL_SET
    c_pass = current_result in PASS_SET
    c_fail = current_result in FAIL_SET
    if not current_result:
        return "not_evaluated"
    if baseline_result is None:
        return "new"
    if b_fail and c_pass:
        return "improved"
    if b_pass and c_fail:
        return "regressed"
    if c_pass:
        return "still_pass"
    if c_fail:
        return "still_fail"
    return "unchanged"

@api.post("/regression/suites/{id}/execute")
async def execute_regression_suite(id: str, body: Dict[str, Any], user=Depends(require_writer)):
    suite = await crud_get("regression_suites", id)
    version = (body.get("bassett_version") or "").strip()
    if not version:
        raise HTTPException(400, "bassett_version is required")
    tc_ids = suite.get("testcase_ids", [])
    if not tc_ids:
        raise HTTPException(400, "Suite has no test cases")
    tcs = {t["id"]: t for t in await db.testcases.find({"id": {"$in": tc_ids}}, {"_id": 0, "id": 1, "name": 1}).to_list(500)}

    # Current state: latest Bassett evaluation per test case at execution time
    evals = await db.evaluations.find({"testcase_id": {"$in": tc_ids}, "model": "Bassett"}, {"_id": 0}).to_list(2000)
    latest = {}
    for e in sorted(evals, key=lambda x: x.get("created_at", "")):
        latest[e["testcase_id"]] = e

    # Baseline: explicit run id, or the most recent prior run of this suite that has a per-test snapshot
    baseline_run = None
    if body.get("baseline_run_id"):
        baseline_run = await db.regression_runs.find_one({"id": body["baseline_run_id"], "suite_id": id}, {"_id": 0})
        if not baseline_run:
            raise HTTPException(404, "Baseline run not found for this suite")
    else:
        prior = await db.regression_runs.find({"suite_id": id, "results": {"$exists": True}}, {"_id": 0}) \
                                        .sort("created_at", -1).to_list(1)
        baseline_run = prior[0] if prior else None
    baseline_by_tc = {r["testcase_id"]: r for r in (baseline_run or {}).get("results", [])}

    results = []
    for tid in tc_ids:
        cur = latest.get(tid)
        base = baseline_by_tc.get(tid)
        cur_result = cur.get("final_result") if cur else None
        base_result = base.get("result") if base else None
        results.append({
            "testcase_id": tid,
            "testcase_name": tcs.get(tid, {}).get("name", "(deleted test case)"),
            "result": cur_result,
            "score": cur.get("overall_score") if cur else None,
            "eval_id": cur.get("id") if cur else None,
            "eval_version": cur.get("bassett_version") if cur else None,
            "baseline_result": base_result,
            "baseline_score": base.get("score") if base else None,
            "delta": _delta_status(base_result, cur_result),
        })

    passed = len([r for r in results if r["result"] in PASS_SET])
    failed = len([r for r in results if r["result"] in FAIL_SET])
    not_evaluated = len([r for r in results if r["delta"] == "not_evaluated"])
    if baseline_run:
        improved = len([r for r in results if r["delta"] == "improved"])
        worsened = len([r for r in results if r["delta"] == "regressed"])
        unchanged = len([r for r in results if r["delta"] in ("still_pass", "still_fail", "unchanged")])
        fixed = improved  # fail → pass against baseline
        newly_failing = worsened
    else:
        # No baseline: comparison metrics are NOT computable — store None (rendered as N/A), never zero.
        improved = worsened = unchanged = fixed = newly_failing = None

    run = {
        "id": new_id(), "suite_id": id, "suite_name": suite.get("name", ""),
        "bassett_version": version, "environment": body.get("environment", "Production"),
        "notes": body.get("notes", ""), "run_date": now_iso()[:10],
        "total": len(results), "passed": passed, "failed": failed,
        "improved": improved, "worsened": worsened, "unchanged": unchanged, "fixed": fixed,
        "newly_failing": newly_failing, "not_evaluated": not_evaluated,
        "unresolved": failed,
        "baseline_run_id": (baseline_run or {}).get("id"),
        "baseline_version": (baseline_run or {}).get("bassett_version"),
        "results": results, "locked": True,
        "created_at": now_iso(), "created_by": user["name"],
    }
    await db.regression_runs.insert_one(dict(run))
    await log_activity("regression_runs", run["id"], "executed", user,
                       f"{suite.get('name', '')} on {version}: {passed} passed / {failed} failed / {worsened if worsened is not None else 'N/A (no baseline)'} regressed")
    return run


@api.post("/import/testcases")
async def import_testcases(body: Dict[str, Any], user=Depends(require_writer)):
    rows = body.get("rows", [])
    if not rows:
        raise HTTPException(400, "No rows to import")
    project_id = body.get("project_id")
    existing = await db.testcases.find({}, {"_id": 0, "name": 1, "municipality_id": 1}).to_list(10000)
    munis = await crud_list("municipalities")
    muni_by_name = {m["name"].strip().lower(): m for m in munis}
    existing_keys = {((t.get("name") or "").strip().lower(), t.get("municipality_id") or "") for t in existing}
    existing_names = {(t.get("name") or "").strip().lower() for t in existing}

    created, skipped = [], []
    for i, row in enumerate(rows):
        name = (row.get("name") or "").strip()
        if not name:
            skipped.append({"row": i + 1, "name": "", "reason": "Missing test name"})
            continue
        muni_id = ""
        mn = (row.get("municipality") or "").strip()
        if mn:
            key = mn.lower()
            if key not in muni_by_name:
                m = {"id": new_id(), "name": mn, "state": (row.get("state") or "").strip(),
                     "created_at": now_iso(), "created_by": user["name"], "source": "csv_import"}
                await db.municipalities.insert_one(dict(m))
                muni_by_name[key] = m
            muni_id = muni_by_name[key]["id"]
        dup_key = (name.lower(), muni_id)
        if dup_key in existing_keys or (not muni_id and name.lower() in existing_names):
            skipped.append({"row": i + 1, "name": name, "reason": "Duplicate (name + municipality already exists)"})
            continue
        def num(v, default):
            try:
                return max(1, min(5, int(float(v))))
            except (TypeError, ValueError):
                return default
        doc = {
            "id": new_id(), "name": name, "project_id": project_id or (row.get("project_id") or ""),
            "municipality_id": muni_id, "category": (row.get("category") or "").strip(),
            "subcategory": (row.get("subcategory") or "").strip(),
            "test_type": (row.get("test_type") or "Single Prompt").strip() or "Single Prompt",
            "criticality": num(row.get("criticality"), 3), "difficulty": num(row.get("difficulty"), 2),
            "scenario": (row.get("scenario") or "").strip(), "purpose": (row.get("purpose") or "").strip(),
            "status": (row.get("status") or "Draft").strip() or "Draft",
            "prompts": [{"turn": 1, "text": (row.get("prompt") or "").strip()}] if (row.get("prompt") or "").strip() else [],
            "expected_behaviors": [{"text": (row.get("expected_behavior") or "").strip(), "status": "Not Met"}] if (row.get("expected_behavior") or "").strip() else [],
            "source": "csv_import", "created_at": now_iso(), "created_by": user["name"], "updated_at": now_iso(),
        }
        await db.testcases.insert_one(dict(doc))
        existing_keys.add(dup_key)
        existing_names.add(name.lower())
        created.append(name)
    await log_activity("testcases", "bulk", "csv_import", user, f"{len(created)} created, {len(skipped)} skipped")
    return {"created": len(created), "skipped": skipped, "total": len(rows), "created_names": created[:100]}

# ---------- Release Readiness ----------
@api.get("/release-readiness")
async def release_readiness(version: str, user=Depends(get_current_user)):
    evals = await crud_list("evaluations", {"model": "Bassett", "bassett_version": version})
    tcs = {t["id"]: t for t in await crud_list("testcases")}
    # latest eval per testcase
    latest = {}
    for e in sorted(evals, key=lambda x: x.get("created_at", "")):
        latest[e["testcase_id"]] = e
    evals = list(latest.values())
    passed = [e for e in evals if e.get("final_result") in PASS_SET]
    failed = [e for e in evals if e.get("final_result") in FAIL_SET]
    critical_fails = [e for e in evals if e.get("final_result") == "Critical Fail"]
    evaluated = len(passed) + len(failed)
    pass_rate = round(len(passed) / evaluated * 100, 1) if evaluated else 0
    scored = [e for e in evals if e.get("overall_score") is not None]
    avg_score = round(sum(e["overall_score"] for e in scored) / len(scored), 1) if scored else 0

    all_findings = await crud_list("findings")
    open_findings = [f for f in all_findings if f.get("developer_status") not in CLOSED_FINDING]
    version_findings = [f for f in open_findings if f.get("version_found") == version]
    open_crit5 = [f for f in open_findings if (f.get("criticality") or 0) >= 5]
    open_crit4 = [f for f in open_findings if (f.get("criticality") or 0) == 4]

    runs = [r for r in await crud_list("regression_runs") if r.get("bassett_version") == version]
    reg = sorted(runs, key=lambda r: r.get("run_date", ""))[-1] if runs else None
    newly_failing = (reg.get("newly_failing") or 0) if reg else 0

    blockers = []
    for f in open_crit5:
        blockers.append({"type": "Critical Finding", "label": f.get("title", ""), "detail": f"Criticality 5 · {f.get('developer_status')}", "link_id": f["id"], "link_type": "finding"})
    for e in critical_fails:
        tc = tcs.get(e["testcase_id"], {})
        blockers.append({"type": "Critical Fail Evaluation", "label": tc.get("name", e["testcase_id"]), "detail": f"Score {e.get('overall_score', '—')} · Critical Fail", "link_id": e["testcase_id"], "link_type": "testcase"})
    if newly_failing:
        blockers.append({"type": "Regression", "label": f"{newly_failing} newly failing regression test(s)", "detail": f"Suite: {reg.get('suite_name', '')}", "link_id": "", "link_type": ""})
    if evaluated and pass_rate < 70:
        blockers.append({"type": "Threshold Failure", "label": f"Pass rate {pass_rate}% is below the 70% NO-GO threshold",
                         "detail": f"{len(passed)} of {evaluated} evaluated tests passed for {version}", "link_id": "", "link_type": ""})

    # Stale Gold Standard warnings for tests evaluated on this version
    stale_map = await compute_stale_gold_map()
    stale_gold_tests = [{"testcase_id": tid, "name": tcs.get(tid, {}).get("name", "?"), "stale_evidence": stale_map[tid]}
                        for tid in stale_map if tid in {e["testcase_id"] for e in evals}]

    if open_crit5 or critical_fails or (evaluated and pass_rate < 70):
        recommendation, reason = "NO-GO", "Open criticality-5 findings, Critical Fail evaluations, or pass rate below 70%."
    elif open_crit4 or newly_failing or (evaluated and pass_rate < 85) or not evaluated:
        recommendation, reason = "CONDITIONAL", "High-criticality open findings, new regressions, or pass rate below 85% — release with mitigations."
    else:
        recommendation, reason = "GO", "Pass rate ≥ 85%, no critical blockers, no new regressions."

    failed_tests = [{"testcase_id": e["testcase_id"], "name": tcs.get(e["testcase_id"], {}).get("name", "?"),
                     "result": e.get("final_result"), "score": e.get("overall_score"),
                     "criticality": tcs.get(e["testcase_id"], {}).get("criticality")} for e in failed]
    decision = await db.release_decisions.find_one({"version": version}, {"_id": 0})
    if decision:
        snap = decision.get("snapshot") or {}
        if not snap:
            decision["state_changed"] = True
            decision["state_changed_detail"] = "This decision was recorded without a blocker snapshot (legacy record)."
        else:
            snap_labels = sorted(b.get("label", "") for b in snap.get("blockers", []))
            cur_labels = sorted(b.get("label", "") for b in blockers)
            changed = []
            if snap_labels != cur_labels:
                changed.append(f"blockers changed ({len(snap_labels)} at decision → {len(cur_labels)} now)")
            if snap.get("pass_rate") != pass_rate:
                changed.append(f"pass rate {snap.get('pass_rate')}% → {pass_rate}%")
            if snap.get("evaluated") != evaluated:
                changed.append(f"evaluated tests {snap.get('evaluated')} → {evaluated}")
            if snap.get("system_recommendation") != recommendation:
                changed.append(f"system recommendation {snap.get('system_recommendation')} → {recommendation}")
            decision["state_changed"] = bool(changed)
            decision["state_changed_detail"] = "; ".join(changed)
    return {"version": version, "recommendation": recommendation, "reason": reason,
            "decision": decision,
            "stale_gold_tests": stale_gold_tests,
            "pass_rate": pass_rate, "avg_score": avg_score, "evaluated": evaluated,
            "passed": len(passed), "failed": len(failed), "critical_fail_evals": len(critical_fails),
            "open_findings": len(open_findings), "open_findings_version": len(version_findings),
            "open_crit5": len(open_crit5), "open_crit4": len(open_crit4),
            "regression": reg, "newly_failing": newly_failing, "blockers": blockers,
            "failed_tests": failed_tests,
            "open_finding_list": [{"id": f["id"], "title": f.get("title"), "criticality": f.get("criticality"),
                                   "developer_status": f.get("developer_status"), "finding_type": f.get("finding_type")}
                                  for f in sorted(open_findings, key=lambda x: -(x.get("criticality") or 0))[:20]]}

# ---------- Live model runs ----------
EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY")
BENCH_SYSTEM = "You are a helpful AI assistant. Answer the user's zoning and land-use questions directly and cite ordinance sections or sources when you can."

async def _run_benchmark(provider, model_name, prompts):
    chat = LlmChat(api_key=EMERGENT_LLM_KEY, session_id=f"run-{new_id()}",
                   system_message=BENCH_SYSTEM).with_model(provider, model_name)
    out = []
    for p in prompts:
        resp = await chat.send_message(UserMessage(text=p["text"]))
        out.append({"turn": p["turn"], "text": str(resp)})
    return out

def _extract_bassett_text(payload):
    if isinstance(payload, dict):
        for k in ("answer", "response", "message", "result", "text", "output"):
            if payload.get(k):
                return payload[k] if isinstance(payload[k], str) else str(payload[k])
        if isinstance(payload.get("data"), dict):
            return _extract_bassett_text(payload["data"])
        import json as _json
        return _json.dumps(payload)[:5000]
    return str(payload)

async def _run_bassett(url, key, prompts):
    out = []
    headers = {"Content-Type": "application/json"}
    if key:
        headers["x-api-key"] = key
        headers["Authorization"] = f"Bearer {key}"
    async with httpx.AsyncClient(timeout=90) as hc:
        for p in prompts:
            body = {"question": p["text"], "query": p["text"]}
            if key:
                body["api_key"] = key
            r = await hc.post(url, json=body,
                              headers=headers, params={"api_key": key} if key else None)
            if r.status_code >= 400:
                raise RuntimeError(f"Bassett API returned {r.status_code}: {r.text[:300]}")
            try:
                text = _extract_bassett_text(r.json())
            except ValueError:
                text = r.text[:5000]
            out.append({"turn": p["turn"], "text": text})
    return out

@api.post("/testcases/{id}/run")
async def run_models(id: str, body: Dict[str, Any], user=Depends(require_writer)):
    tc = await crud_get("testcases", id)
    prompts = [p for p in (tc.get("prompts") or []) if (p.get("text") or "").strip()]
    if not prompts:
        raise HTTPException(400, "Test case has no prompts to run")
    models = body.get("models") or ["Bassett", "ChatGPT", "Claude"]
    cfg = await db.config.find_one({"id": "global"}) or {}
    integ = cfg.get("integrations") or {}
    chatgpt_model = integ.get("chatgpt_model") or "gpt-5.4"
    claude_model = integ.get("claude_model") or "claude-sonnet-4-6"
    bassett_url = integ.get("bassett_api_url") or ""
    bassett_key = integ.get("bassett_api_key") or ""
    active_version = ""
    v = await db.versions.find_one({"active": True}, {"_id": 0})
    if v:
        active_version = v.get("name", "")

    async def run_one(m):
        try:
            if m == "ChatGPT":
                turns = await _run_benchmark("openai", chatgpt_model, prompts)
                mv = chatgpt_model
            elif m == "Claude":
                turns = await _run_benchmark("anthropic", claude_model, prompts)
                mv = claude_model
            elif m == "Bassett":
                if not bassett_url:
                    raise RuntimeError("Bassett API URL not configured. Set it in Administration → Integrations.")
                turns = await _run_bassett(bassett_url, bassett_key, prompts)
                mv = active_version
            else:
                raise RuntimeError(f"Unknown model {m}")
            return m, {"ok": True, "turns": turns, "model_version": mv}
        except Exception as e:
            logger.warning(f"Live run failed for {m}: {e}")
            return m, {"ok": False, "error": str(e)[:500]}

    results = dict(await asyncio.gather(*[run_one(m) for m in models]))
    # Record this execution as a Test Run and PRESERVE prior responses (mark superseded, never delete)
    run_doc = await crud_create("test_runs", {
        "testcase_id": id, "run_date": now_iso(), "bassett_version": active_version,
        "environment": integ.get("environment", "Production"), "models": models,
        "model_config": {"chatgpt_model": chatgpt_model, "claude_model": claude_model, "bassett_api_url": bassett_url},
        "capture_method": "live_api", "status": "Completed",
        "results": {m: ("captured" if r["ok"] else f"error: {r.get('error', '')[:200]}") for m, r in results.items()},
    }, user)
    for m, res in results.items():
        if not res["ok"]:
            continue
        await db.responses.update_many({"testcase_id": id, "model": m, "superseded": {"$ne": True}},
                                       {"$set": {"superseded": True}})
        for t in res["turns"]:
            await db.responses.insert_one({"id": new_id(), "testcase_id": id, "model": m, "run_id": run_doc["id"],
                                           "model_version": res["model_version"], "turn": t["turn"],
                                           "response": t["text"], "citations": "", "capture_method": "live_api",
                                           "superseded": False, "environment": run_doc["environment"],
                                           "created_at": now_iso(), "created_by": user["name"]})
        await log_activity("testcases", id, f"live run captured · {m}", user)
    captured = [m for m, r in results.items() if r["ok"]]
    if captured and tc.get("status") in ("Draft", "Ready to Test"):
        await db.testcases.update_one({"id": id}, {"$set": {"status": "Testing", "updated_at": now_iso()}})
    return {"results": {m: {k: v for k, v in r.items() if k != "turns"} for m, r in results.items()}}

# ---------- AI assist (pre-scoring & claim extraction) ----------
def _parse_llm_json(text):
    text = (text or "").strip()
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if m:
        text = m.group(1).strip()
    m2 = re.search(r"[\[{].*[\]}]", text, re.S)
    if m2:
        text = m2.group(0)
    return json.loads(text)

async def _ai_assist_call(system, prompt):
    cfg = await db.config.find_one({"id": "global"}) or {}
    model = (cfg.get("integrations") or {}).get("ai_assist_model") or "gpt-5.4"
    chat = LlmChat(api_key=EMERGENT_LLM_KEY, session_id=f"assist-{new_id()}",
                   system_message=system).with_model("openai", model)
    resp = await chat.send_message(UserMessage(text=prompt))
    return str(resp)

@api.post("/testcases/{id}/prescore")
async def ai_prescore(id: str, body: Dict[str, Any], user=Depends(require_writer)):
    model = body.get("model") or "Bassett"
    tc = await crud_get("testcases", id)
    gold = await db.goldstandards.find_one({"testcase_id": id}, {"_id": 0})
    if not gold or not gold.get("answer"):
        raise HTTPException(400, "Create a Gold Standard answer first — AI pre-scoring evaluates against it.")
    responses = sorted(await crud_list("responses", {"testcase_id": id, "model": model}), key=lambda r: r.get("turn", 1))
    if not responses:
        raise HTTPException(400, f"No captured {model} response to score.")
    cfg = await db.config.find_one({"id": "global"}, {"_id": 0}) or {}
    dims = cfg.get("eval_dimensions", [])
    pass_results = cfg.get("pass_results", [])
    resp_text = "\n\n".join([f"[Turn {r.get('turn', 1)}] {r.get('response', '')}" +
                             (f"\nCitations: {r['citations']}" if r.get("citations") else "") for r in responses])
    prompt = f"""Evaluate this AI model's answer to a zoning question against the expert Gold Standard.

QUESTION / PROMPTS:
{chr(10).join([p.get('text', '') for p in tc.get('prompts', [])])}

GOLD STANDARD ANSWER (authoritative):
{gold.get('answer', '')}
Explanation: {gold.get('explanation', '')}

MODEL RESPONSE ({model}):
{resp_text}

Score each dimension 0-10 (10 = perfect). Use null for dimensions that don't apply (e.g. calculation when no math involved).
Dimensions (use these exact keys): {json.dumps([{'key': d['key'], 'label': d['label']} for d in dims])}

Then pick final_result from exactly one of: {json.dumps(pass_results)}

Return ONLY JSON, no other text:
{{"scores": {{"<key>": <0-10 or null>, ...}}, "final_result": "<one of the options>", "rationale": "<2-4 sentence justification citing specific discrepancies or matches with the Gold Standard>"}}"""
    raw = await _ai_assist_call("You are a strict, precise QA evaluator for zoning and land-use AI answers. You compare model answers to expert Gold Standards and never inflate scores.", prompt)
    try:
        draft = _parse_llm_json(raw)
    except (json.JSONDecodeError, ValueError):
        raise HTTPException(502, "AI returned an unparseable draft — try again.")
    scores = {d["key"]: draft.get("scores", {}).get(d["key"]) for d in dims}
    scores = {k: (max(0, min(10, int(v))) if v is not None else None) for k, v in scores.items()
              if not isinstance(v, str)}
    final = draft.get("final_result")
    if final not in pass_results:
        final = "Needs Improvement"
    await log_activity("testcases", id, f"AI pre-score drafted · {model}", user)
    return {"scores": scores, "final_result": final, "rationale": draft.get("rationale", ""), "model": model}

@api.post("/responses/{id}/extract-claims")
async def extract_claims(id: str, user=Depends(require_writer)):
    resp = await crud_get("responses", id)
    existing = await crud_list("claims", {"response_id": id})
    if existing:
        return existing
    prompt = f"""Split this AI zoning answer into its individual factual claims. A claim is one verifiable statement (a fact, number, regulation, permitted use, requirement, etc.). Attach the citation/source the answer gives for that claim, or "" if none is given.

ANSWER TEXT:
{resp.get('response', '')}

CITATIONS LISTED: {resp.get('citations', '') or 'none'}

Return ONLY a JSON array (max 12 claims, most important first):
[{{"claim_text": "<concise restatement of the claim>", "citation": "<source cited for it, or empty string>"}}]"""
    raw = await _ai_assist_call("You are a meticulous fact-checking assistant that decomposes zoning answers into atomic verifiable claims.", prompt)
    try:
        items = _parse_llm_json(raw)
        assert isinstance(items, list)
    except (json.JSONDecodeError, ValueError, AssertionError):
        raise HTTPException(502, "AI returned an unparseable claim list — try again.")
    docs = []
    for it in items[:12]:
        if not isinstance(it, dict) or not (it.get("claim_text") or "").strip():
            continue
        d = {"id": new_id(), "testcase_id": resp["testcase_id"], "response_id": id,
             "model": resp.get("model", ""), "turn": resp.get("turn", 1),
             "claim_text": it["claim_text"].strip(), "citation": (it.get("citation") or "").strip(),
             "verdict": "Unreviewed", "note": "", "created_at": now_iso(), "created_by": user["name"]}
        await db.claims.insert_one(dict(d))
        docs.append(d)
    await log_activity("responses", id, f"claims extracted · {len(docs)}", user)
    return docs

# ---------- Saved views (per-user UI state) ----------
@api.get("/views/{page}")
async def get_view(page: str, user=Depends(get_current_user)):
    doc = await db.saved_views.find_one({"user_id": user["id"], "page": page}, {"_id": 0})
    return doc or {}

@api.put("/views/{page}")
async def put_view(page: str, body: Dict[str, Any], user=Depends(get_current_user)):
    await db.saved_views.update_one({"user_id": user["id"], "page": page},
                                    {"$set": {"user_id": user["id"], "page": page,
                                              "state": body.get("state", {}), "updated_at": now_iso()}}, upsert=True)
    return {"ok": True}

# ---------- Executive summary ----------
@api.get("/analytics/executive")
async def analytics_executive(user=Depends(get_current_user)):
    tcs = {t["id"]: t for t in await crud_list("testcases")}
    raw = [e for e in await crud_list("evaluations") if e["testcase_id"] in tcs]
    # Scope: latest evaluation per (test case, model), all Bassett versions, retests excluded
    latest = {}
    for e in sorted(raw, key=lambda x: x.get("created_at", "")):
        latest[(e["testcase_id"], e.get("model"))] = e
    evals = list(latest.values())
    findings = await crud_list("findings")
    scope = "Scope: latest evaluation per test case per model · all Bassett versions · retests excluded · Pass includes 'Pass with Minor Issues'"

    def quarter_of(iso):
        try:
            dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
            return f"Q{(dt.month - 1) // 3 + 1} {dt.year}", (dt.year, (dt.month - 1) // 3 + 1)
        except (ValueError, AttributeError):
            return None, None

    # quarterly trend per model
    buckets = {}
    for e in evals:
        if e.get("overall_score") is None:
            continue
        q, sort_key = quarter_of(e.get("created_at", ""))
        if not q:
            continue
        buckets.setdefault(sort_key, {"quarter": q})
        buckets[sort_key].setdefault(e.get("model", "?"), []).append(e["overall_score"])
    trend = []
    for k in sorted(buckets):
        row = {"quarter": buckets[k]["quarter"]}
        for m in ("Bassett", "ChatGPT", "Claude"):
            vals = buckets[k].get(m, [])
            if vals:
                row[m] = round(sum(vals) / len(vals), 1)
        trend.append(row)

    b = [e for e in evals if e.get("model") == "Bassett"]
    scored = [e for e in b if e.get("overall_score") is not None]
    bassett_avg = round(sum(e["overall_score"] for e in scored) / len(scored), 1) if scored else 0
    passed = len([e for e in b if e.get("final_result") in PASS_SET])
    failed = len([e for e in b if e.get("final_result") in FAIL_SET])
    pass_rate = round(passed / (passed + failed) * 100, 1) if (passed + failed) else 0

    # wins/losses vs benchmarks
    by_tc = {}
    for e in evals:
        if e.get("overall_score") is not None:
            by_tc.setdefault(e["testcase_id"], {})[e.get("model")] = e["overall_score"]
    wins = losses = 0
    for tid, models in by_tc.items():
        bs = models.get("Bassett")
        others = [v for m, v in models.items() if m != "Bassett"]
        if bs is None or not others:
            continue
        if bs > max(others) + 0.5:
            wins += 1
        elif bs < max(others) - 0.5:
            losses += 1

    open_findings = [f for f in findings if f.get("developer_status") not in CLOSED_FINDING]
    open_critical = len([f for f in open_findings if (f.get("criticality") or 0) >= 4])

    # top failure modes across findings
    fm_counts = {}
    for f in findings:
        for fm in (f.get("failure_modes") or []):
            fm_counts[fm] = fm_counts.get(fm, 0) + 1
    failure_modes = sorted([{"mode": k, "count": v} for k, v in fm_counts.items()],
                           key=lambda x: -x["count"])[:8]

    # bassett by category
    cat = {}
    for e in scored:
        c = tcs.get(e["testcase_id"], {}).get("category") or "Uncategorized"
        cat.setdefault(c, []).append(e["overall_score"])
    categories = sorted([{"category": k, "avg_score": round(sum(v) / len(v), 1), "count": len(v)}
                         for k, v in cat.items()], key=lambda x: -x["avg_score"])

    bench_scores = [e["overall_score"] for e in evals if e.get("model") != "Bassett" and e.get("overall_score") is not None]
    bench_avg = round(sum(bench_scores) / len(bench_scores), 1) if bench_scores else 0

    stale_map = await compute_stale_gold_map()
    evaluated_ids = {e["testcase_id"] for e in b}
    stale_gold = [{"testcase_id": tid, "name": tcs.get(tid, {}).get("name", "?")} for tid in stale_map if tid in evaluated_ids]

    return {"kpis": {"bassett_avg": bassett_avg, "benchmark_avg": bench_avg, "pass_rate": pass_rate,
                     "wins": wins, "losses": losses, "open_critical": open_critical,
                     "total_evaluated": passed + failed, "total_findings": len(findings)},
            "trend": trend, "failure_modes": failure_modes, "categories": categories, "scope": scope,
            "stale_gold_tests": stale_gold}

# ---------- Test Coverage ----------
@api.get("/analytics/coverage")
async def analytics_coverage(user=Depends(get_current_user)):
    tcs = await crud_list("testcases")
    munis = await crud_list("municipalities")
    cfg = await db.config.find_one({"id": "global"}, {"_id": 0}) or {}
    evals = await crud_list("evaluations", {"model": "Bassett"})
    evaluated_tc = {e["testcase_id"] for e in evals}

    by_muni = {}
    for t in tcs:
        by_muni.setdefault(t.get("municipality_id") or "", []).append(t)
    municipalities = []
    for m in munis:
        mt = by_muni.get(m["id"], [])
        municipalities.append({"id": m["id"], "name": m["name"], "state": m.get("state", ""),
                               "tests": len(mt), "evaluated": len([t for t in mt if t["id"] in evaluated_tc])})
    municipalities.sort(key=lambda x: x["tests"])

    categories = []
    for c in cfg.get("categories", []):
        ct = [t for t in tcs if t.get("category") == c]
        categories.append({"category": c, "tests": len(ct),
                           "evaluated": len([t for t in ct if t["id"] in evaluated_tc])})
    categories.sort(key=lambda x: x["tests"])

    crit_labels = cfg.get("criticality", {})
    criticality = []
    for lvl in range(1, 6):
        ct = [t for t in tcs if t.get("criticality") == lvl]
        criticality.append({"level": lvl, "label": crit_labels.get(str(lvl), str(lvl)), "tests": len(ct),
                            "evaluated": len([t for t in ct if t["id"] in evaluated_tc])})

    muni_gaps = [m for m in municipalities if m["tests"] == 0]
    cat_gaps = [c for c in categories if c["tests"] == 0]
    crit_gaps = [c for c in criticality if c["tests"] == 0]
    return {"municipalities": municipalities, "categories": categories, "criticality": criticality,
            "summary": {"total_tests": len(tcs), "evaluated_tests": len(evaluated_tc & {t["id"] for t in tcs}),
                        "munis_covered": len(munis) - len(muni_gaps), "munis_total": len(munis),
                        "categories_covered": len(categories) - len(cat_gaps), "categories_total": len(categories),
                        "crit_covered": 5 - len(crit_gaps), "gap_count": len(muni_gaps) + len(cat_gaps) + len(crit_gaps)}}

# ---------- Competitive Insights ----------
@api.get("/analytics/competitive")
async def analytics_competitive(user=Depends(get_current_user)):
    evals = await crud_list("evaluations")
    tcs = {t["id"]: t for t in await crud_list("testcases")}
    findings = await crud_list("findings")
    dims = [d["key"] for d in ((await db.config.find_one({"id": "global"}, {"_id": 0}) or {}).get("eval_dimensions", []))]

    # latest eval per (testcase, model)
    latest = {}
    for e in sorted(evals, key=lambda x: x.get("created_at", "")):
        latest[(e["testcase_id"], e.get("model"))] = e
    by_tc = {}
    for (tid, m), e in latest.items():
        if e.get("overall_score") is not None:
            by_tc.setdefault(tid, {})[m] = e

    losses, wins = [], []
    records = {"ChatGPT": {"wins": 0, "losses": 0, "ties": 0}, "Claude": {"wins": 0, "losses": 0, "ties": 0}}
    for tid, models in by_tc.items():
        b = models.get("Bassett")
        if not b:
            continue
        bs = b["overall_score"]
        for bench in ("ChatGPT", "Claude"):
            o = models.get(bench)
            if not o:
                continue
            if o["overall_score"] > bs + 0.5:
                records[bench]["losses"] += 1
            elif o["overall_score"] < bs - 0.5:
                records[bench]["wins"] += 1
            else:
                records[bench]["ties"] += 1
        others = {m: models[m] for m in models if m != "Bassett"}
        if not others:
            continue
        best_m = max(others, key=lambda m: others[m]["overall_score"])
        best = others[best_m]
        tc = tcs.get(tid, {})
        reason_findings = [f for f in findings if f.get("testcase_id") == tid and
                           f.get("finding_type") in ("competitor advantage", "Bassett advantage")]
        entry = {"testcase_id": tid, "name": tc.get("name", "?"), "category": tc.get("category", ""),
                 "criticality": tc.get("criticality"), "bassett_score": bs,
                 "benchmark_model": best_m, "benchmark_score": best["overall_score"],
                 "delta": round(best["overall_score"] - bs, 1),
                 "bassett_notes": b.get("notes", ""), "benchmark_notes": best.get("notes", ""),
                 "bassett_result": b.get("final_result"),
                 "reasons": [{"id": f["id"], "title": f.get("title"), "type": f.get("finding_type")} for f in reason_findings],
                 # weakest Bassett dimensions vs the winning benchmark
                 "dimension_gaps": sorted([
                     {"dim": d, "bassett": b.get("scores", {}).get(d), "benchmark": best.get("scores", {}).get(d),
                      "gap": round((best.get("scores", {}).get(d) or 0) - (b.get("scores", {}).get(d) or 0), 1)}
                     for d in dims
                     if b.get("scores", {}).get(d) is not None and best.get("scores", {}).get(d) is not None
                 ], key=lambda x: -x["gap"])[:3]}
        if best["overall_score"] > bs + 0.5:
            losses.append(entry)
        elif bs > best["overall_score"] + 0.5:
            wins.append(entry)
    losses.sort(key=lambda x: -x["delta"])
    wins.sort(key=lambda x: x["delta"])

    # dimension averages Bassett vs benchmarks
    def dim_avgs(model_filter):
        out = {}
        for d in dims:
            vals = [e["scores"][d] for e in evals
                    if model_filter(e.get("model")) and e.get("scores", {}).get(d) is not None]
            out[d] = round(sum(vals) / len(vals), 1) if vals else None
        return out
    bassett_dims = dim_avgs(lambda m: m == "Bassett")
    bench_dims = dim_avgs(lambda m: m in ("ChatGPT", "Claude"))
    dimension_comparison = [{"dim": d, "bassett": bassett_dims[d], "benchmark": bench_dims[d],
                             "gap": round((bassett_dims[d] or 0) - (bench_dims[d] or 0), 1)}
                            for d in dims if bassett_dims[d] is not None and bench_dims[d] is not None]

    return {"records": records, "losses": losses, "wins": wins,
            "dimension_comparison": dimension_comparison,
            "summary": {"total_compared": len(by_tc), "losses": len(losses), "wins": len(wins),
                        "worst_gap": losses[0]["delta"] if losses else 0}}

# ---------- Calendar ----------
@api.get("/calendar/all-events")
async def calendar_all_events(user=Depends(get_current_user)):
    events = []
    for p in await crud_list("projects"):
        if p.get("start_date"):
            events.append({"id": f"proj-start-{p['id']}", "date": p["start_date"], "type": "project_start",
                           "label": f"{p['name']} — kickoff", "detail": p.get("status", ""), "readonly": True})
        if p.get("end_date") or p.get("due_date"):
            events.append({"id": f"proj-due-{p['id']}", "date": p.get("end_date") or p.get("due_date"),
                           "type": "deadline", "label": f"{p['name']} — deadline", "detail": p.get("status", ""), "readonly": True})
    for v in await crud_list("versions"):
        if v.get("release_date"):
            events.append({"id": f"rel-{v['id']}", "date": v["release_date"], "type": "release",
                           "label": f"{v['name']} release", "detail": v.get("environment", ""), "readonly": True})
    for r in await crud_list("regression_runs"):
        if r.get("run_date"):
            events.append({"id": f"reg-{r['id']}", "date": r["run_date"], "type": "regression",
                           "label": f"Regression run · {r.get('bassett_version', '')}",
                           "detail": f"{r.get('passed', 0)} passed / {r.get('failed', 0)} failed", "readonly": True})
    for c in await crud_list("calendar_events"):
        events.append({"id": c["id"], "date": c.get("date", ""), "type": c.get("event_type", "milestone"),
                       "label": c.get("title", ""), "detail": c.get("notes", ""), "readonly": False})
    events = [e for e in events if e.get("date")]
    events.sort(key=lambda e: e["date"])
    return events

# ---------- Attachments (Emergent Object Storage) ----------
STORAGE_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
STORAGE_URL = STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"
APP_STORAGE_PREFIX = "zoneqa-bassett"
_storage_key = None

async def init_storage(force: bool = False):
    global _storage_key
    if _storage_key and not force:
        return _storage_key
    async with httpx.AsyncClient(timeout=30) as hc:
        r = await hc.post(f"{STORAGE_URL}/init", json={"emergent_key": os.environ.get("EMERGENT_LLM_KEY")})
        r.raise_for_status()
        _storage_key = r.json()["storage_key"]
    return _storage_key

ALLOWED_EXT = {"pdf", "png", "jpg", "jpeg", "gif", "webp", "txt", "csv"}
MAX_UPLOAD = 20 * 1024 * 1024  # 20 MB
ATTACH_ENTITY_COLLECTIONS = {
    "finding": "findings",
    "evidence": "evidence",
    "testcase": "testcases",
    "project": "projects",
}
ATTACH_ENTITIES = set(ATTACH_ENTITY_COLLECTIONS)

@api.post("/attachments/upload")
async def upload_attachment(entity_type: str = Form(...), entity_id: str = Form(...),
                            file: UploadFile = File(...), user=Depends(require_writer)):
    if entity_type not in ATTACH_ENTITIES:
        raise HTTPException(400, "Invalid entity_type")
    parent = await db[ATTACH_ENTITY_COLLECTIONS[entity_type]].find_one({"id": entity_id}, {"_id": 1})
    if not parent:
        raise HTTPException(404, f"{entity_type.title()} not found")
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    if ext not in ALLOWED_EXT:
        raise HTTPException(400, f"File type .{ext} not allowed. Allowed: {', '.join(sorted(ALLOWED_EXT))}")
    data = await file.read()
    if len(data) > MAX_UPLOAD:
        raise HTTPException(400, "File exceeds 20 MB limit")
    path = f"{APP_STORAGE_PREFIX}/uploads/{entity_type}/{new_id()}.{ext}"
    content_type = file.content_type or "application/octet-stream"
    key = await init_storage()
    async with httpx.AsyncClient(timeout=120) as hc:
        r = await hc.put(f"{STORAGE_URL}/objects/{path}",
                         headers={"X-Storage-Key": key, "Content-Type": content_type}, content=data)
        if r.status_code == 404:  # stale storage key — force re-init once and retry
            key = await init_storage(force=True)
            r = await hc.put(f"{STORAGE_URL}/objects/{path}",
                             headers={"X-Storage-Key": key, "Content-Type": content_type}, content=data)
        if r.status_code >= 400:
            raise HTTPException(502, f"Storage upload failed ({r.status_code})")
        result = r.json()
    doc = {"id": new_id(), "entity_type": entity_type, "entity_id": entity_id,
           "storage_path": result["path"], "original_filename": file.filename,
           "content_type": content_type, "size": result.get("size", len(data)),
           "is_deleted": False, "uploaded_by": user["name"], "created_at": now_iso()}
    await db.attachments.insert_one(dict(doc))
    await log_activity(entity_type, entity_id, "attachment uploaded", user, file.filename)
    return clean(doc)

@api.get("/attachments")
async def list_attachments(entity_type: str, entity_id: str, user=Depends(get_current_user)):
    return await db.attachments.find({"entity_type": entity_type, "entity_id": entity_id,
                                      "is_deleted": False}, {"_id": 0}).to_list(200)

@api.get("/attachments/{id}/download")
async def download_attachment(id: str, request: Request, auth: str = Query(None)):
    # <img>/anchor tags can't send headers — accept token via ?auth= as well
    token = auth
    if not token:
        h = request.headers.get("Authorization", "")
        token = h[7:] if h.startswith("Bearer ") else request.cookies.get("access_token")
    if not token:
        raise HTTPException(401, "Not authenticated")
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG])
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid token")
    if not await db.users.find_one({"id": payload["sub"]}, {"_id": 1}):
        raise HTTPException(401, "User not found")
    rec = await db.attachments.find_one({"id": id, "is_deleted": False}, {"_id": 0})
    if not rec:
        raise HTTPException(404, "Attachment not found")
    key = await init_storage()
    async with httpx.AsyncClient(timeout=60) as hc:
        r = await hc.get(f"{STORAGE_URL}/objects/{rec['storage_path']}", headers={"X-Storage-Key": key})
        if r.status_code == 404:
            key = await init_storage(force=True)
            r = await hc.get(f"{STORAGE_URL}/objects/{rec['storage_path']}", headers={"X-Storage-Key": key})
        if r.status_code >= 400:
            raise HTTPException(502, f"Storage read failed ({r.status_code})")
        content = r.content
    safe_name = (rec.get("original_filename") or "file").replace('"', "")
    return Response(content=content, media_type=rec.get("content_type", "application/octet-stream"),
                    headers={"Content-Disposition": f'inline; filename="{safe_name}"'})

@api.delete("/attachments/{id}")
async def delete_attachment(id: str, user=Depends(require_writer)):
    res = await db.attachments.find_one_and_update({"id": id}, {"$set": {"is_deleted": True}})
    if not res:
        raise HTTPException(404, "Attachment not found")
    await log_activity(res.get("entity_type", ""), res.get("entity_id", ""), "attachment removed", user,
                       res.get("original_filename", ""))
    return {"ok": True}

# ---------- Test variants (clone with tweaked prompts) ----------
@api.post("/testcases/{id}/clone")
async def clone_testcase(id: str, body: Dict[str, Any], user=Depends(require_writer)):
    src = await crud_get("testcases", id)
    new = {k: src.get(k) for k in ("project_id", "municipality_id", "property_id", "category", "subcategory",
                                   "test_type", "criticality", "difficulty", "scenario", "purpose",
                                   "prompts", "expected_behaviors", "bassett_version", "evidence_ids")}
    overrides = {k: v for k, v in body.items() if k in ("name", "prompts", "expected_behaviors",
                                                        "scenario", "purpose", "criticality", "difficulty")}
    new.update(overrides)
    new["name"] = (new.get("name") or "").strip() or f"{src['name']} (Variant)"
    new["status"] = "Draft"
    new["variant_of"] = id
    doc = await crud_create("testcases", new, user)
    # Copy the Gold Standard as a draft starting point (variant may need adjustments)
    gold = await db.goldstandards.find_one({"testcase_id": id}, {"_id": 0})
    if gold:
        g = dict(gold)
        g.update({"id": new_id(), "testcase_id": doc["id"], "review_status": "Draft",
                  "created_at": now_iso(), "created_by": user["name"]})
        await db.goldstandards.insert_one(dict(g))
    await log_activity("testcases", id, "variant created", user, doc["name"])
    return doc

@api.get("/testcases/{id}/variant-comparison")
async def variant_comparison(id: str, user=Depends(get_current_user)):
    tc = await crud_get("testcases", id)
    root_id = tc.get("variant_of") or id
    root = await db.testcases.find_one({"id": root_id}, {"_id": 0}) or tc
    variants = await db.testcases.find({"variant_of": root_id}, {"_id": 0}).to_list(50)
    family = [root] + sorted(variants, key=lambda v: v.get("created_at", ""))
    ids = [t["id"] for t in family]
    evals = await crud_list("evaluations", {"model": "Bassett", "testcase_id": {"$in": ids}})
    latest = {}
    for e in sorted(evals, key=lambda x: x.get("created_at", "")):
        latest[e["testcase_id"]] = e
    resps = await db.responses.find({"model": "Bassett", "testcase_id": {"$in": ids}}, {"_id": 0}).to_list(500)
    resp_by_tc = {}
    for r in sorted(resps, key=lambda x: (x.get("turn", 1), x.get("created_at", ""))):
        resp_by_tc.setdefault(r["testcase_id"], []).append(r)
    items = []
    for t in family:
        e = latest.get(t["id"])
        items.append({"testcase": {k: t.get(k) for k in ("id", "name", "status", "prompts", "criticality", "variant_of")},
                      "evaluation": {"overall_score": e.get("overall_score"), "final_result": e.get("final_result"),
                                     "notes": e.get("notes", "")} if e else None,
                      "responses": [{"turn": r.get("turn", 1), "response": r.get("response", ""),
                                     "citations": r.get("citations", "")} for r in resp_by_tc.get(t["id"], [])]})
    scored = [i for i in items if i["evaluation"] and i["evaluation"]["overall_score"] is not None]
    best_id = max(scored, key=lambda i: i["evaluation"]["overall_score"])["testcase"]["id"] if len(scored) > 1 else None
    worst_id = min(scored, key=lambda i: i["evaluation"]["overall_score"])["testcase"]["id"] if len(scored) > 1 else None
    if best_id == worst_id:
        best_id = worst_id = None
    return {"root_id": root_id, "items": items, "best_id": best_id, "worst_id": worst_id}

# ---------- Unified metrics service (single source of truth for all dashboards) ----------
def _latest_per(evals, key):
    latest = {}
    for e in sorted(evals, key=lambda x: x.get("created_at", "")):
        latest[key(e)] = e
    return list(latest.values())

@api.get("/metrics/summary")
async def metrics_summary(user=Depends(get_current_user)):
    tcs = await crud_list("testcases")
    valid_ids = {t["id"] for t in tcs}
    evals = [e for e in await crud_list("evaluations") if e["testcase_id"] in valid_ids]
    findings = await crud_list("findings")
    retests = await crud_list("retests")
    runs = await crud_list("regression_runs")
    active = await db.versions.find_one({"active": True}, {"_id": 0})
    ver = active.get("name", "") if active else ""

    def pack(subset, unit, definition):
        p = [e for e in subset if e.get("final_result") in PASS_SET]
        f = [e for e in subset if e.get("final_result") in FAIL_SET]
        denom = len(p) + len(f)
        return {"unit": unit, "passed": len(p), "failed": len(f), "evaluated": denom,
                "pass_rate": round(len(p) / denom * 100, 1) if denom else None,
                "label": f"{len(p)} of {denom} passed", "definition": definition}

    # Latest Bassett evaluation per test case, current version, retests excluded
    b_cur = _latest_per([e for e in evals if e.get("model") == "Bassett" and e.get("bassett_version") == ver],
                        lambda e: e["testcase_id"])
    # Latest Bassett evaluation per test case, any version
    b_all = _latest_per([e for e in evals if e.get("model") == "Bassett"], lambda e: e["testcase_id"])
    # Every model evaluation record (latest per testcase+model), all models mixed — labeled as such
    m_all = _latest_per(evals, lambda e: (e["testcase_id"], e.get("model")))

    scored = [e for e in b_all if e.get("overall_score") is not None]
    open_f = [f for f in findings if f.get("developer_status") not in CLOSED_FINDING]
    reg = sorted([r for r in runs if r.get("bassett_version") == ver], key=lambda r: r.get("run_date", ""))
    reg = reg[-1] if reg else None

    return {
        "active_version": ver,
        "test_cases": {"total": len(tcs), "unit": "test cases",
                       "definition": "All test case definitions, any status, variants included."},
        "bassett_current": pack(b_cur, "test cases (latest Bassett evaluation each)",
                                f"Latest Bassett evaluation per test case for {ver or 'active version'}. Pass includes 'Pass with Minor Issues'. Retests and historical runs excluded. Unevaluated tests excluded from denominator."),
        "bassett_all_versions": pack(b_all, "test cases (latest Bassett evaluation each)",
                                     "Latest Bassett evaluation per test case across all Bassett versions. Pass includes 'Pass with Minor Issues'."),
        "all_model_evaluations": pack(m_all, "model evaluations (Bassett + ChatGPT + Claude)",
                                      "Latest evaluation per test case per model — mixes Bassett with benchmark models; do not read as Bassett quality."),
        "bassett_avg_score": {"value": round(sum(e["overall_score"] for e in scored) / len(scored), 1) if scored else None,
                              "unit": "avg overall score /10", "definition": f"Mean of latest Bassett evaluation scores per test case (all versions), n={len(scored)}."},
        "findings": {"open": len(open_f), "open_critical": len([f for f in open_f if (f.get("criticality") or 0) >= 4]),
                     "awaiting_fix": len([f for f in open_f if f.get("developer_status") in ("New", "Acknowledged", "Fix In Progress")]),
                     "ready_for_retest": len([f for f in open_f if f.get("developer_status") == "Ready for Retest"]),
                     "unit": "findings", "definition": "Findings not Fixed/Closed/Won't Fix/Duplicate."},
        "retests": {"total": len(retests), "completed": len([r for r in retests if r.get("status") == "Completed"]),
                    "in_progress": len([r for r in retests if r.get("status") == "In Progress"]),
                    "unit": "retest executions",
                    "definition": "Counts canonical retest records (status field): the same records shown on Test Case → Retests and Finding → Retest History."},
        "regression_current": ({"version": ver, "passed": reg.get("passed", 0), "failed": reg.get("failed", 0),
                                "newly_failing": (reg.get("newly_failing") or 0), "suite": reg.get("suite_name", ""),
                                "label": f"Regression run for {ver}: {reg.get('passed', 0)} of {reg.get('passed', 0) + reg.get('failed', 0)} suite tests passed",
                                "unit": "regression executions",
                                "definition": "Most recent regression run for the active Bassett version; counts suite executions, not test case definitions."} if reg else None),
    }

# ---------- Finding → Retest workflow ----------
RETEST_VERDICTS = ["Fixed", "Partially Fixed", "Not Fixed", "Unable to Verify", "New Regression Introduced"]
VERDICT_TO_FINDING = {"Fixed": "Fixed", "Partially Fixed": "Fix In Progress", "Not Fixed": "Fix In Progress",
                      "Unable to Verify": "Ready for Retest", "New Regression Introduced": "Reopened"}

@api.post("/findings/{id}/start-retest")
async def start_retest(id: str, body: Dict[str, Any], user=Depends(require_writer)):
    f = await crud_get("findings", id)
    tc = await db.testcases.find_one({"id": f.get("testcase_id")}, {"_id": 0})
    # Prefer the response/evaluation from the finding's originating version so 'original' is accurate
    ver = f.get("version_found", "")
    orig_resp = await db.responses.find({"testcase_id": f.get("testcase_id"), "model": "Bassett",
                                         "model_version": ver}, {"_id": 0}).sort("created_at", -1).to_list(1)
    if not orig_resp:
        orig_resp = await db.responses.find({"testcase_id": f.get("testcase_id"), "model": "Bassett"},
                                            {"_id": 0}).sort("created_at", -1).to_list(1)
    orig_eval = await db.evaluations.find({"testcase_id": f.get("testcase_id"), "model": "Bassett",
                                           "bassett_version": ver}, {"_id": 0}).sort("created_at", -1).to_list(1)
    if not orig_eval:
        orig_eval = await db.evaluations.find({"testcase_id": f.get("testcase_id"), "model": "Bassett"},
                                              {"_id": 0}).sort("created_at", -1).to_list(1)
    doc = {"finding_id": id, "testcase_id": f.get("testcase_id"),
           "finding_title": f.get("title", ""), "testcase_name": tc.get("name", "") if tc else "",
           "original_bassett_version": f.get("version_found", ""), "original_environment": f.get("environment", "Production"),
           "original_response": (orig_resp[0].get("response", "") if orig_resp else ""),
           "original_score": (orig_eval[0].get("overall_score") if orig_eval else None),
           "original_result": (orig_eval[0].get("final_result") if orig_eval else None),
           "original_failure_modes": f.get("failure_modes", []),
           "expected_corrected_behavior": body.get("expected_corrected_behavior", f.get("recommended_correction", "")),
           "fix_description": body.get("fix_description", f.get("fix_description", "")),
           "new_bassett_version": body.get("new_bassett_version", ""), "new_environment": body.get("new_environment", "Staging"),
           "status": "In Progress", "verdict": None, "started_by": user["name"], "retest_date": None,
           "new_response": "", "new_score": None, "new_result": None, "reviewer": "", "notes": ""}
    created = await crud_create("retests", doc, user)
    await db.findings.update_one({"id": id}, {"$set": {"retest_status": "In Progress", "updated_at": now_iso()}})
    await log_activity("findings", id, "retest started", user, created["id"])
    await log_activity("testcases", f.get("testcase_id"), "retest started", user, f.get("title", ""))
    return created

@api.post("/retests/{id}/complete")
async def complete_retest(id: str, body: Dict[str, Any], user=Depends(require_writer)):
    rt = await crud_get("retests", id)
    verdict = body.get("verdict")
    if verdict not in RETEST_VERDICTS:
        raise HTTPException(400, f"verdict must be one of {RETEST_VERDICTS}")
    upd = {"verdict": verdict, "outcome": verdict, "status": "Completed", "retest_date": now_iso(),
           "completed_at": now_iso(), "reviewer": user["name"],
           "new_response": body.get("new_response", ""), "new_score": body.get("new_score"),
           "new_result": body.get("new_result"), "new_bassett_version": body.get("new_bassett_version", rt.get("new_bassett_version", "")),
           "new_environment": body.get("new_environment", rt.get("new_environment", "")), "notes": body.get("notes", ""),
           "updated_at": now_iso()}
    await db.retests.update_one({"id": id}, {"$set": upd})
    f_status = VERDICT_TO_FINDING[verdict]
    fid = rt.get("finding_id")
    if fid:
        f = await db.findings.find_one({"id": fid}, {"_id": 0})
        hist = (f.get("status_history") or []) + [{"from": f.get("developer_status"), "to": f_status,
                                                  "by": user["name"], "at": now_iso(), "note": f"Retest verdict: {verdict}"}]
        await db.findings.update_one({"id": fid}, {"$set": {"developer_status": f_status, "retest_status": verdict,
                                                            "status_history": hist, "updated_at": now_iso()}})
        await log_activity("findings", fid, f"retest completed · {verdict}", user)
    await log_activity("testcases", rt.get("testcase_id"), f"retest completed · {verdict}", user, rt.get("finding_title", ""))
    return {**rt, **upd}

# ---------- Release readiness reviewer decision ----------
@api.post("/release-readiness/decision")
async def readiness_decision(body: Dict[str, Any], user=Depends(get_current_user)):
    if user["role"] not in ("admin", "qa_manager"):
        raise HTTPException(403, "Only Admin or QA Manager can record a release decision")
    version = body.get("version")
    decision = body.get("decision")
    if decision not in ("GO", "CONDITIONAL", "NO-GO"):
        raise HTTPException(400, "decision must be GO, CONDITIONAL or NO-GO")
    # Server-side override detection: never trust the client's flag
    rr = await release_readiness(version=version, user=user)
    is_override = decision != rr["recommendation"]
    # Immutable decision-time snapshot — captured server-side from the live readiness computation
    snapshot = {
        "version": version, "environment": body.get("environment", "Production"),
        "decision_date": now_iso(), "system_recommendation": rr["recommendation"],
        "recommendation_reason": rr["reason"],
        "pass_rate": rr["pass_rate"], "evaluated": rr["evaluated"], "passed": rr["passed"],
        "failed": rr["failed"], "avg_score": rr["avg_score"],
        "open_findings": rr["open_findings"], "open_crit5": rr["open_crit5"], "open_crit4": rr["open_crit4"],
        "critical_fail_evals": rr["critical_fail_evals"], "newly_failing_regressions": rr["newly_failing"],
        "blocker_count": len(rr["blockers"]),
        "blockers": [{"type": b["type"], "label": b["label"], "detail": b["detail"],
                      "link_id": b.get("link_id", ""), "link_type": b.get("link_type", "")} for b in rr["blockers"]],
    }
    doc = {"version": version, "decision": decision, "notes": body.get("notes", ""),
           "override": is_override, "risk_accepted": bool(body.get("risk_accepted")),
           "system_recommendation_at_decision": rr["recommendation"],
           "follow_up": body.get("follow_up", ""),
           "snapshot": snapshot,
           "blockers_at_decision": [b["label"] for b in rr["blockers"]],
           "decided_by": user["name"], "decided_at": now_iso()}
    if is_override and (len(doc["notes"].strip()) < 20 or not doc["risk_accepted"]):
        raise HTTPException(400, "Overriding the system recommendation requires a structured rationale (≥20 chars) and explicit risk acceptance.")
    prev = await db.release_decisions.find_one({"version": version}, {"_id": 0})
    if prev:
        history = prev.get("decision_history", []) + [{k: prev.get(k) for k in ("decision", "notes", "decided_by", "decided_at")}]
        doc["decision_history"] = history
    await db.release_decisions.update_one({"version": version}, {"$set": doc}, upsert=True)
    await log_activity("release", version, f"release decision · {decision}", user, body.get("notes", ""))
    return doc

# ---------- Data Integrity validation (admin) ----------
@api.get("/admin/integrity")
async def data_integrity(user=Depends(get_current_user)):
    if user["role"] not in ("admin", "qa_manager"):
        raise HTTPException(403, "Admin or QA Manager only")
    issues = []
    def add(entity_type, entity_id, name, problem, severity, repair, link="", repair_action=None):
        issues.append({"entity_type": entity_type, "entity_id": entity_id, "name": name,
                       "problem": problem, "severity": severity, "repair": repair, "link": link,
                       "repair_action": repair_action})

    tcs = {t["id"]: t for t in await crud_list("testcases")}
    evals = await crud_list("evaluations")
    responses = await crud_list("responses")
    findings = await crud_list("findings")
    retests = await crud_list("retests")
    golds = await crud_list("goldstandards")
    projects = {p["id"]: p for p in await crud_list("projects")}
    munis = {m["id"]: m for m in await crud_list("municipalities")}
    props = {p["id"]: p for p in await crud_list("properties")}
    evidence = await crud_list("evidence")
    runs = await crud_list("regression_runs")
    decisions = await db.release_decisions.find({}, {"_id": 0}).to_list(100)
    versions = await crud_list("versions")

    b_evals_by_tc = {}
    for e in sorted([x for x in evals if x.get("model") == "Bassett"], key=lambda x: x.get("created_at", "")):
        b_evals_by_tc.setdefault(e["testcase_id"], []).append(e)

    # 1/2. Status vs evaluation contradictions
    for tid, tc in tcs.items():
        has_eval = tid in b_evals_by_tc
        if tc.get("status") in ("Evaluated", "Complete", "Completed") and not has_eval:
            add("testcase", tid, tc.get("name", "?"), f"Status '{tc.get('status')}' but no Bassett evaluation exists",
                "high", "Complete a Bassett evaluation or reset status to Draft/Testing", f"/testcases/{tid}",
                {"key": "reset_status_draft", "label": "Reset status to Draft", "destructive": False,
                 "effect": "Sets the test case status back to 'Draft'. No evaluations, responses or findings are touched."})
        if tc.get("status") == "Draft" and has_eval:
            add("testcase", tid, tc.get("name", "?"), "Draft test has a final Bassett evaluation result",
                "medium", "Update status to Evaluated or archive the stray evaluation", f"/testcases/{tid}",
                {"key": "set_status_evaluated", "label": "Set status to Evaluated", "destructive": False,
                 "effect": "Sets the test case status to 'Evaluated' so it matches its existing Bassett evaluation."})

    # 3. Variant with evaluation but no own response (possible inherited records)
    for tid, tc in tcs.items():
        if tc.get("variant_of") and tid in b_evals_by_tc:
            own_resp = [r for r in responses if r["testcase_id"] == tid]
            if not own_resp:
                add("testcase", tid, tc.get("name", "?"), "Variant has an evaluation but no response of its own — result may be inherited from the parent",
                    "high", "Capture the variant's own Bassett response or reset the variant to Draft / Not Evaluated", f"/testcases/{tid}",
                    {"key": "reset_variant_draft", "label": "Reset variant to Draft / Not Evaluated", "destructive": True,
                     "effect": "Deletes the variant's inherited evaluation record(s) and resets its status to 'Draft'. The parent test is untouched. This cannot be undone."})

    # 4. Completed retests missing required fields
    REQUIRED_RETEST = [("outcome", "outcome"), ("completed_at", "completion date"), ("reviewer", "reviewer"),
                       ("new_bassett_version", "after-version"), ("new_environment", "after-environment"),
                       ("new_response", "after-response"), ("new_result", "final evaluation result")]
    for rt in retests:
        if rt.get("status") == "Completed":
            missing = [label for k, label in REQUIRED_RETEST if not rt.get(k)]
            if missing:
                add("retest", rt["id"], rt.get("finding_title") or rt.get("testcase_name", "retest"),
                    f"Completed retest missing: {', '.join(missing)}", "medium",
                    "Backfill the missing completion fields", f"/testcases/{rt.get('testcase_id')}",
                    {"key": "backfill_retest", "label": "Backfill completion fields", "destructive": False,
                     "effect": "Fills missing fields from existing data: outcome from the recorded result, completion date from the retest date, reviewer from the initiator. Nothing is overwritten."})
        if rt.get("verdict") and rt.get("status") != "Completed":
            add("retest", rt["id"], rt.get("finding_title") or rt.get("testcase_name", "retest"),
                f"Retest has outcome '{rt.get('verdict')}' but status is '{rt.get('status')}' (should be Completed)",
                "high", "Set status=Completed for retests with a recorded outcome", f"/testcases/{rt.get('testcase_id')}",
                {"key": "complete_retest_status", "label": "Set status to Completed", "destructive": False,
                 "effect": "Marks the retest status 'Completed' so it matches its recorded outcome."})

    # 5. Finding marked Fixed without a completed retest (when retest required)
    completed_by_finding = {rt.get("finding_id") for rt in retests if rt.get("status") == "Completed" and rt.get("finding_id")}
    for f in findings:
        if f.get("developer_status") == "Fixed" and f.get("retest_required") and f["id"] not in completed_by_finding:
            add("finding", f["id"], f.get("title", "?"), "Marked Fixed but no completed retest exists (retest required)",
                "high", "Run and complete a retest, or remove the retest-required flag with justification", f"/findings?id={f['id']}")

    # 6. Release decisions missing a blocker snapshot
    for d in decisions:
        if not d.get("snapshot"):
            add("release_decision", d.get("version", "?"), f"Decision {d.get('decision')} · {d.get('version')}",
                "Release decision recorded without an immutable blocker snapshot", "high",
                "Re-record the decision (a snapshot is now captured automatically)", "/release",
                {"key": "recompute_snapshot", "label": "Backfill snapshot from current state", "destructive": False,
                 "effect": "Captures a snapshot of the CURRENT release state and attaches it to this decision, clearly flagged as a backfill (not decision-time data). The decision itself is unchanged."})

    # 7. Regression snapshot runs without a baseline
    for r in runs:
        if r.get("results") and not r.get("baseline_run_id"):
            add("regression_run", r["id"], f"{r.get('suite_name')} · {r.get('bassett_version')} · {r.get('run_date')}",
                "Regression run has no baseline — improved/regressed cannot be computed (shown as N/A)",
                "low", "Execute a new run selecting this run as baseline to enable comparisons", "/regression")

    # 8. Approved Gold Standards relying on stale evidence
    stale_map = await compute_stale_gold_map()
    golds_by_tc = {g.get("testcase_id"): g for g in golds}
    for tid, titles in stale_map.items():
        g = golds_by_tc.get(tid)
        if g and g.get("review_status") == "Approved":
            add("goldstandard", g.get("id", tid), tcs.get(tid, {}).get("name", "?"),
                f"Approved Gold Standard relies on stale evidence: {', '.join(titles)}",
                "high", "Re-verify evidence against the current ordinance, then re-approve", f"/testcases/{tid}")

    # 9. Unresolved foreign keys
    for tid, tc in tcs.items():
        for field, pool, label, sev in (("project_id", projects, "project", "medium"),
                                        ("municipality_id", munis, "municipality", "medium"),
                                        ("property_id", props, "property", "low")):
            if tc.get(field) and tc[field] not in pool:
                add("testcase", tid, tc.get("name", "?"), f"References a {label} that no longer exists", sev,
                    f"Clear the broken reference, then reassign a valid {label}", f"/testcases/{tid}",
                    {"key": "clear_reference", "label": f"Clear broken {label} reference", "destructive": False,
                     "params": {"field": field},
                     "effect": f"Removes the reference to the deleted {label}. You can reassign a valid {label} afterwards from the test case form."})
    for coll_name, docs in (("evaluation", evals), ("response", responses), ("finding", findings)):
        for d in docs:
            if d.get("testcase_id") and d["testcase_id"] not in tcs:
                add(coll_name, d["id"], d.get("title") or d.get("model", coll_name),
                    "Orphaned — references a deleted test case", "medium", "Delete the orphaned record or restore the test case", "",
                    {"key": "delete_orphan", "label": "Delete orphaned record", "destructive": True,
                     "params": {"collection": coll_name + "s"},
                     "effect": "Permanently deletes this record. Its parent test case no longer exists, so it cannot appear anywhere in the app. This cannot be undone."})

    # 10. Unnamed reference records
    for label, docs, field in (("municipality", munis.values(), "name"), ("property", props.values(), "name"),
                               ("project", projects.values(), "name"), ("evidence", evidence, "document_name"),
                               ("version", versions, "name")):
        for d in docs:
            if not (d.get(field) or "").strip():
                add(label, d["id"], "(unnamed)", f"{label.capitalize()} record has no {field}", "medium", f"Set a {field} or delete the record", "")

    # 11. Dashboard vs canonical metrics reconciliation
    latest_b = {tid: evs[-1] for tid, evs in b_evals_by_tc.items() if tid in tcs}
    canon_passed = len([e for e in latest_b.values() if e.get("final_result") in PASS_SET])
    stats = await dashboard_stats(user)
    if stats["bassett_passed"] != canon_passed:
        add("metrics", "dashboard", "Dashboard stats", f"Dashboard bassett_passed={stats['bassett_passed']} does not reconcile with canonical latest-eval count={canon_passed}",
            "high", "Dashboard must use the canonical latest-evaluation-per-test-case record set", "/")

    order = {"high": 0, "medium": 1, "low": 2}
    issues.sort(key=lambda x: order.get(x["severity"], 3))
    return {"issues": issues, "counts": {"high": len([i for i in issues if i['severity'] == 'high']),
                                         "medium": len([i for i in issues if i['severity'] == 'medium']),
                                         "low": len([i for i in issues if i['severity'] == 'low'])},
            "checked_at": now_iso()}

# ---------- One-click integrity repairs (admin, guided confirmation in UI) ----------
@api.post("/admin/integrity/repair")
async def integrity_repair(body: Dict[str, Any], user=Depends(get_current_user)):
    if user["role"] not in ("admin", "qa_manager"):
        raise HTTPException(403, "Admin or QA Manager only")
    key, eid = body.get("key"), body.get("entity_id")
    params = body.get("params") or {}
    if not key or not eid:
        raise HTTPException(400, "key and entity_id are required")

    if key == "reset_status_draft":
        tc = await db.testcases.find_one({"id": eid}, {"_id": 0})
        if not tc:
            raise HTTPException(404, "Test case not found")
        if await db.evaluations.count_documents({"testcase_id": eid, "model": "Bassett"}):
            raise HTTPException(409, "A Bassett evaluation now exists — repair no longer applicable")
        await db.testcases.update_one({"id": eid}, {"$set": {"status": "Draft", "updated_at": now_iso()}})
        detail = f"status '{tc.get('status')}' → 'Draft' (no evaluation existed)"

    elif key == "set_status_evaluated":
        tc = await db.testcases.find_one({"id": eid}, {"_id": 0})
        if not tc:
            raise HTTPException(404, "Test case not found")
        if not await db.evaluations.count_documents({"testcase_id": eid, "model": "Bassett"}):
            raise HTTPException(409, "No Bassett evaluation exists — repair no longer applicable")
        await db.testcases.update_one({"id": eid}, {"$set": {"status": "Evaluated", "updated_at": now_iso()}})
        detail = "status 'Draft' → 'Evaluated' (matches existing evaluation)"

    elif key == "reset_variant_draft":
        tc = await db.testcases.find_one({"id": eid}, {"_id": 0})
        if not tc or not tc.get("variant_of"):
            raise HTTPException(404, "Variant test case not found")
        if await db.responses.count_documents({"testcase_id": eid}):
            raise HTTPException(409, "Variant now has its own response — repair no longer applicable")
        deleted = await db.evaluations.delete_many({"testcase_id": eid})
        await db.testcases.update_one({"id": eid}, {"$set": {"status": "Draft", "updated_at": now_iso()}})
        detail = f"deleted {deleted.deleted_count} inherited evaluation(s), status → 'Draft'"

    elif key == "backfill_retest":
        rt = await db.retests.find_one({"id": eid}, {"_id": 0})
        if not rt:
            raise HTTPException(404, "Retest not found")
        upd = {}
        if not rt.get("outcome"):
            upd["outcome"] = rt.get("verdict") or ("Fixed" if rt.get("new_result") in PASS_SET else "Not Fixed" if rt.get("new_result") else None)
            if not upd["outcome"]:
                upd.pop("outcome")
        if not rt.get("verdict") and upd.get("outcome"):
            upd["verdict"] = upd["outcome"]
        if not rt.get("completed_at"):
            upd["completed_at"] = rt.get("retest_date") or rt.get("created_at") or now_iso()
        if not rt.get("reviewer"):
            upd["reviewer"] = rt.get("retested_by") or rt.get("started_by") or user["name"]
        if not rt.get("new_environment"):
            upd["new_environment"] = "Staging"
        if not upd:
            raise HTTPException(409, "Nothing to backfill from existing data — fill remaining fields manually")
        await db.retests.update_one({"id": eid}, {"$set": {**upd, "updated_at": now_iso()}})
        detail = f"backfilled: {', '.join(upd)}"

    elif key == "complete_retest_status":
        rt = await db.retests.find_one({"id": eid}, {"_id": 0})
        if not rt or not rt.get("verdict"):
            raise HTTPException(409, "Retest has no recorded outcome — repair not applicable")
        await db.retests.update_one({"id": eid}, {"$set": {"status": "Completed", "outcome": rt.get("outcome") or rt["verdict"],
                                                           "completed_at": rt.get("completed_at") or rt.get("retest_date") or now_iso(),
                                                           "updated_at": now_iso()}})
        detail = f"status → 'Completed' (outcome {rt['verdict']})"

    elif key == "recompute_snapshot":
        dec = await db.release_decisions.find_one({"version": eid}, {"_id": 0})
        if not dec:
            raise HTTPException(404, "Release decision not found")
        if dec.get("snapshot"):
            raise HTTPException(409, "Decision already has a snapshot")
        rr = await release_readiness(version=eid, user=user)
        snapshot = {"version": eid, "environment": "Production", "decision_date": dec.get("decided_at"),
                    "system_recommendation": rr["recommendation"], "recommendation_reason": rr["reason"],
                    "pass_rate": rr["pass_rate"], "evaluated": rr["evaluated"], "passed": rr["passed"],
                    "failed": rr["failed"], "avg_score": rr["avg_score"], "open_findings": rr["open_findings"],
                    "open_crit5": rr["open_crit5"], "open_crit4": rr["open_crit4"],
                    "critical_fail_evals": rr["critical_fail_evals"], "newly_failing_regressions": rr["newly_failing"],
                    "blocker_count": len(rr["blockers"]), "blockers": rr["blockers"],
                    "backfilled": True, "backfilled_at": now_iso(), "backfilled_by": user["name"]}
        await db.release_decisions.update_one({"version": eid}, {"$set": {"snapshot": snapshot}})
        detail = f"snapshot backfilled from current state ({len(rr['blockers'])} blockers)"

    elif key == "clear_reference":
        field = params.get("field")
        if field not in ("project_id", "municipality_id", "property_id"):
            raise HTTPException(400, "Invalid reference field")
        tc = await db.testcases.find_one({"id": eid}, {"_id": 0})
        if not tc:
            raise HTTPException(404, "Test case not found")
        ref_coll = {"project_id": "projects", "municipality_id": "municipalities", "property_id": "properties"}[field]
        if tc.get(field) and await db[ref_coll].count_documents({"id": tc[field]}):
            raise HTTPException(409, "Reference now resolves — repair no longer applicable")
        await db.testcases.update_one({"id": eid}, {"$set": {field: None, "updated_at": now_iso()}})
        detail = f"cleared broken {field}"

    elif key == "delete_orphan":
        coll = params.get("collection")
        if coll not in ("evaluations", "responses", "findings"):
            raise HTTPException(400, "Invalid collection")
        doc = await db[coll].find_one({"id": eid}, {"_id": 0})
        if not doc:
            raise HTTPException(404, "Record not found")
        if doc.get("testcase_id") and await db.testcases.count_documents({"id": doc["testcase_id"]}):
            raise HTTPException(409, "Parent test case exists — record is not orphaned")
        await db[coll].delete_one({"id": eid})
        detail = f"deleted orphaned {coll[:-1]}"

    else:
        raise HTTPException(400, f"Unknown repair key '{key}'")

    await log_activity("integrity", eid, f"integrity repair · {key}", user,
                       f"{body.get('record_name', '')} — {detail}".strip(" —"))
    return {"ok": True, "key": key, "entity_id": eid, "detail": detail}

# ---------- Global Search ----------
@api.get("/search")
async def global_search(q: str = "", user=Depends(get_current_user)):
    q = q.strip()
    if len(q) < 2:
        return {"query": q, "groups": []}
    rx = {"$regex": re.escape(q), "$options": "i"}
    munis = {m["id"]: m for m in await crud_list("municipalities")}
    projects = {p["id"]: p for p in await crud_list("projects")}

    async def find(coll, fields, limit=5):
        or_ = [{f: rx} for f in fields] + [{"id": q}]
        return await db[coll].find({"$or": or_}, {"_id": 0}).to_list(limit)

    groups = []
    tcs = await find("testcases", ["name", "description", "prompt", "category"])
    if tcs:
        groups.append({"label": "Test Cases", "items": [
            {"type": "Test Case", "id": t["id"], "name": t.get("name", ""), "link": f"/testcases/{t['id']}",
             "context": " · ".join(x for x in [t.get("category"), munis.get(t.get("municipality_id"), {}).get("name")] if x),
             "status": t.get("status"), "criticality": t.get("criticality")} for t in tcs]})
    fs = await find("findings", ["title", "description", "root_cause", "failure_modes", "finding_type", "actual_behavior"])
    if fs:
        groups.append({"label": "Findings", "items": [
            {"type": "Finding", "id": f["id"], "name": f.get("title", ""), "link": "/findings",
             "context": " · ".join(x for x in [f.get("finding_type"), (", ".join(f.get("failure_modes", [])) if isinstance(f.get("failure_modes"), list) else f.get("failure_modes"))] if x),
             "status": f.get("developer_status"), "criticality": f.get("criticality")} for f in fs]})
    ps = await find("properties", ["name", "address", "zone_code"])
    if ps:
        groups.append({"label": "Properties", "items": [
            {"type": "Property", "id": p["id"], "name": p.get("name") or p.get("address", ""), "link": "/properties",
             "context": " · ".join(x for x in [p.get("address"), munis.get(p.get("municipality_id"), {}).get("name")] if x),
             "status": None, "criticality": None} for p in ps]})
    ms = await find("municipalities", ["name", "state", "ordinance_source"])
    if ms:
        groups.append({"label": "Municipalities", "items": [
            {"type": "Municipality", "id": m["id"], "name": f"{m.get('name', '')}, {m.get('state', '')}", "link": "/municipalities",
             "context": m.get("ordinance_source", ""), "status": None, "criticality": None} for m in ms]})
    prj = await find("projects", ["name", "description", "goal"])
    if prj:
        groups.append({"label": "Projects", "items": [
            {"type": "Project", "id": p["id"], "name": p.get("name", ""), "link": "/projects",
             "context": (p.get("description") or "")[:60], "status": p.get("status"), "criticality": None} for p in prj]})
    evs = await find("evidence", ["document_name", "citation", "relevant_text", "jurisdiction"])
    if evs:
        groups.append({"label": "Evidence", "items": [
            {"type": "Evidence", "id": e["id"], "name": e.get("document_name", ""), "link": "/evidence",
             "context": " · ".join(x for x in [e.get("citation"), munis.get(e.get("municipality_id"), {}).get("name")] if x),
             "status": e.get("verification_status"), "criticality": None} for e in evs]})
    suites = await find("regression_suites", ["name", "description"])
    if suites:
        groups.append({"label": "Regression Suites", "items": [
            {"type": "Regression Suite", "id": s["id"], "name": s.get("name", ""), "link": "/regression",
             "context": f"{len(s.get('testcase_ids', []))} tests", "status": None, "criticality": None} for s in suites]})
    demos = await find("demos", ["use_case", "why_good"])
    if demos:
        groups.append({"label": "Demo Library", "items": [
            {"type": "Demo", "id": d["id"], "name": d.get("use_case", ""), "link": "/demos",
             "context": d.get("bassett_version", ""), "status": d.get("status"), "criticality": None} for d in demos]})
    return {"query": q, "groups": groups, "total": sum(len(g["items"]) for g in groups)}

# ---------- Seed ----------
@api.post("/seed")
async def seed(user=Depends(get_current_user)):
    if user["role"] != "admin":
        raise HTTPException(403, "Admin only")
    await run_seed()
    return {"ok": True}

app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------- Startup ----------
DEFAULT_CONFIG = {
    "id": "global",
    "criticality": {"1": "Minor", "2": "Low", "3": "Moderate", "4": "High", "5": "Critical"},
    "difficulty": {"1": "Basic", "2": "Standard", "3": "Advanced", "4": "Complex", "5": "Expert"},
    "test_statuses": ["Draft", "Ready to Test", "Testing", "Awaiting Evidence", "Ready for Evaluation",
                      "Evaluated", "Retest Required", "Retested", "Closed"],
    "finding_statuses": ["New", "Confirmed", "Needs Investigation", "Planned", "In Development",
                         "Ready for Retest", "Fixed", "Won't Fix", "Duplicate", "Closed"],
    "categories": ["Property & Regulatory Identification", "Zoning Code Requirements",
                   "Special Districts / Entitlements", "Municipal Research", "Compliance",
                   "Risk Assessment", "Agency / Due Diligence", "Conversational Performance",
                   "Source / Citation Performance", "Calculation Performance", "Workflow / UX"],
    "test_types": ["Single Prompt", "Multi-Turn Conversation", "Property Scenario", "Municipality Research",
                   "Ordinance Interpretation", "Calculation", "Missing Information", "Ambiguous Question",
                   "Adversarial / Edge Case", "Regression", "Competitive Benchmark", "Demo Candidate",
                   "Source Verification", "Workflow Test"],
    "failure_modes": ["Incorrect Fact", "Incorrect Zoning District", "Wrong Jurisdiction", "Wrong Ordinance",
                      "Outdated Regulation", "Incorrect Interpretation", "Missing Regulation", "Missed Overlay",
                      "Missed PD/PUD", "Incorrect Calculation", "Unsupported Assumption", "Hallucination",
                      "Hallucinated Citation", "Incorrect Citation", "Weak Source", "Missing Citation",
                      "Failed to Recognize Missing Information", "Failed to Ask Clarifying Question",
                      "Asked Unnecessary Clarifying Question", "Context Lost", "Contradicted Earlier Answer",
                      "Incomplete Answer", "Overly Confident Answer", "Poor Next-Step Guidance",
                      "Excessive Response", "Insufficient Response", "Workflow / UX Issue", "Other"],
    "root_causes": ["Data Coverage", "Source Retrieval", "Source Ranking", "Ordinance Parsing", "Search",
                    "RAG / Retrieval", "Reasoning", "Calculation", "Prompting", "Context Window / Memory",
                    "Citation Generation", "Tool Selection", "User Experience", "Backend", "Frontend", "Unknown"],
    "finding_types": ["Bassett error", "citation problem", "outdated ordinance", "incorrect interpretation",
                      "incorrect calculation", "missing context", "hallucination", "incomplete response",
                      "failure to ask follow-up", "unnecessary follow-up", "poor guidance", "UX issue",
                      "competitor advantage", "Bassett advantage", "enhancement opportunity", "regression", "other"],
    "eval_dimensions": [
        {"key": "accuracy", "label": "Accuracy", "weight": 3},
        {"key": "current_code", "label": "Current Code Identification", "weight": 2},
        {"key": "interpretation", "label": "Legal / Regulatory Interpretation", "weight": 3},
        {"key": "calculation", "label": "Calculation Accuracy", "weight": 2},
        {"key": "context", "label": "Context Understanding", "weight": 2},
        {"key": "missing_info", "label": "Missing Information Recognition", "weight": 2},
        {"key": "followup", "label": "Follow-Up Handling", "weight": 1},
        {"key": "citation_accuracy", "label": "Citation Accuracy", "weight": 2},
        {"key": "source_quality", "label": "Source Quality", "weight": 1},
        {"key": "guidance", "label": "Guidance Quality", "weight": 1},
        {"key": "completeness", "label": "Completeness", "weight": 2},
        {"key": "usefulness", "label": "Usefulness", "weight": 3},
    ],
    "pass_results": ["Pass", "Pass with Minor Issues", "Needs Improvement", "Fail", "Critical Fail",
                     "Not Enough Evidence", "Not Evaluated"],
    "roles": ["admin", "qa_manager", "tester", "developer", "viewer"],
    "environments": ["Production", "Staging", "Development", "Experimental"],
    "version_types": ["Major", "Minor", "Patch", "Hotfix", "Experimental"],
    "release_channels": ["Production", "Staging", "Development", "Experimental"],
    "demo_statuses": ["Not Reviewed", "Potential Demo", "Needs Cleanup", "Approved", "Retired"],
    "annotation_types": ["Incorrect Fact", "Citation Problem", "Hallucination", "Outdated Regulation",
                         "Misinterpretation", "Incorrect Calculation", "Missing Context", "Unsupported Claim", "Other"],
    "integrations": {"bassett_api_url": "https://api.zoneomics.com/v2/ask", "bassett_api_key": "",
                     "chatgpt_model": "gpt-5.4", "claude_model": "claude-sonnet-4-6"},
}

@app.on_event("startup")
async def startup():
    await db.users.create_index("email", unique=True)
    await db.users.create_index("id", unique=True)
    try:
        await init_storage()
        logger.info("Object storage initialized")
    except Exception as e:
        logger.error(f"Object storage init failed: {e}")
    # seed admin + test users
    admin_email = os.environ.get("ADMIN_EMAIL", "admin@zoneomics.com")
    admin_pw = os.environ.get("ADMIN_PASSWORD", "Bassett2026!")
    if not await db.users.find_one({"email": admin_email}):
        await db.users.insert_one({"id": new_id(), "email": admin_email, "name": "Zoneomics Admin",
                                   "role": "admin", "password_hash": hash_password(admin_pw),
                                   "created_at": now_iso(), "active": True})
    for email, name, role in [("qa@zoneomics.com", "QA Manager", "qa_manager"),
                              ("tester@zoneomics.com", "Test Engineer", "tester"),
                              ("dev@zoneomics.com", "Product Dev", "developer"),
                              ("viewer@zoneomics.com", "Viewer", "viewer")]:
        if not await db.users.find_one({"email": email}):
            await db.users.insert_one({"id": new_id(), "email": email, "name": name, "role": role,
                                       "password_hash": hash_password("Password1!"), "created_at": now_iso(), "active": True})
    if not await db.config.find_one({"id": "global"}):
        await db.config.insert_one(dict(DEFAULT_CONFIG))
    else:
        cfg = await db.config.find_one({"id": "global"})
        patch = {}
        if "integrations" not in cfg:
            patch["integrations"] = DEFAULT_CONFIG["integrations"]
        if "annotation_types" not in cfg:
            patch["annotation_types"] = DEFAULT_CONFIG["annotation_types"]
        if "version_types" not in cfg:
            patch["version_types"] = DEFAULT_CONFIG["version_types"]
        if "release_channels" not in cfg:
            patch["release_channels"] = DEFAULT_CONFIG["release_channels"]
        if patch:
            await db.config.update_one({"id": "global"}, {"$set": patch})
    if await db.testcases.count_documents({}) == 0:
        await run_seed()

@app.on_event("shutdown")
async def shutdown():
    client.close()

from seed_data import run_seed_impl
async def run_seed():
    await run_seed_impl(db, new_id, now_iso)
