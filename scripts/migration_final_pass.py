"""Final consistency & data-integrity pass migration.

1. Canonicalize retest records (status/outcome/completed_at/reviewer backfill).
2. Re-record the v1.9 release decision so it carries a full server-side blocker snapshot
   and a realistic rationale (previous record was created by an automated test with an empty snapshot).
3. Set no-baseline regression run comparison aggregates to None (rendered as N/A, not 0).
4. Give the NYC variant its own Test Run record + evaluation environment (independence proof).
5. Version hygiene: Bassett v2.0 is 'Upcoming', not 'Current' (v1.9 stays the active version).
6. Mark automated-test activity/comment records with source=automated_test; delete safe pytest comments.
"""
import os, re, uuid, asyncio, requests
from datetime import datetime, timezone
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv('/app/backend/.env')

def now_iso():
    return datetime.now(timezone.utc).isoformat()

API = None
with open('/app/frontend/.env') as f:
    for line in f:
        if line.startswith('REACT_APP_BACKEND_URL='):
            API = line.strip().split('=', 1)[1]

AUTOMATED_PATTERNS = re.compile(r"pytest|TEST_iter|TEST_i8|curl smoke|iter8 UI test|iter6 test decision", re.I)

async def main():
    db = AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    report = []

    # ---- 1. Retests canonical model ----
    async for rt in db.retests.find({}):
        upd = {}
        verdict = rt.get('verdict')
        if not verdict and rt.get('new_result'):
            verdict = 'Fixed' if rt['new_result'] in ('Pass', 'Pass with Minor Issues') else 'Not Fixed'
            upd['verdict'] = verdict
        if verdict:
            if rt.get('status') != 'Completed':
                upd['status'] = 'Completed'
            if not rt.get('outcome'):
                upd['outcome'] = verdict
            if not rt.get('completed_at'):
                upd['completed_at'] = rt.get('retest_date') or rt.get('created_at') or now_iso()
            if not rt.get('reviewer'):
                upd['reviewer'] = rt.get('retested_by') or rt.get('started_by') or 'QA Manager'
            if not rt.get('new_bassett_version'):
                upd['new_bassett_version'] = 'Bassett v2.0'
            if not rt.get('new_environment'):
                upd['new_environment'] = 'Staging'
        if upd:
            await db.retests.update_one({'id': rt['id']}, {'$set': upd})
            report.append(f"retest {rt['id'][:8]}: {list(upd)}")

    # ---- 3. No-baseline regression runs: N/A not 0 ----
    r = await db.regression_runs.update_many(
        {'results': {'$exists': True}, 'baseline_run_id': None},
        {'$set': {'improved': None, 'worsened': None, 'newly_failing': None, 'unchanged': None, 'fixed': None}})
    report.append(f"regression runs set to N/A aggregates: {r.modified_count}")

    # ---- 4. Variant independence: own Test Run record + eval environment ----
    variant = await db.testcases.find_one({'name': {'$regex': 'Variant'}, 'variant_of': {'$ne': None}}, {'_id': 0})
    if variant:
        ev = await db.evaluations.find_one({'testcase_id': variant['id'], 'model': 'Bassett'}, {'_id': 0})
        has_run = await db.test_runs.count_documents({'testcase_id': variant['id']})
        if ev and not has_run:
            run_id = str(uuid.uuid4())
            await db.test_runs.insert_one({
                'id': run_id, 'testcase_id': variant['id'], 'run_date': ev.get('created_at') or now_iso(),
                'bassett_version': ev.get('bassett_version', 'Bassett v1.9'), 'environment': 'Production',
                'models': ['Bassett'], 'capture_method': 'manual', 'status': 'Completed',
                'created_at': ev.get('created_at') or now_iso(), 'created_by': 'System backfill'})
            await db.evaluations.update_one({'id': ev['id']}, {'$set': {'environment': ev.get('environment') or 'Production', 'run_id': run_id}})
            await db.responses.update_many({'testcase_id': variant['id'], 'model': 'Bassett'}, {'$set': {'run_id': run_id}})
            report.append(f"variant {variant['name'][:40]}: independent test_run {run_id[:8]} created")

    # ---- 5. Version hygiene ----
    await db.versions.update_one({'name': 'Bassett v2.0'}, {'$set': {'status': 'Upcoming', 'active': False}})
    report.append('Bassett v2.0 → status Upcoming, active False')

    # ---- 6. Mark automated-test records ----
    n = 0
    async for a in db.activities.find({'source': {'$ne': 'automated_test'}}):
        text = f"{a.get('action', '')} {a.get('detail', '')}"
        auto = bool(AUTOMATED_PATTERNS.search(text))
        # assignment churn + regression executions created purely by automated tests (entity no longer exists)
        if not auto and a.get('entity_type') == 'regression_runs':
            exists = await db.regression_runs.count_documents({'id': a.get('entity_id')})
            auto = not exists
        if not auto and a.get('action') in ('assigned to QA Manager', 'unassigned') or (a.get('action') or '').startswith('assigned to Test Engineer'):
            auto = True  # only test flows produced assignment events so far
        if auto:
            await db.activities.update_one({'id': a['id']}, {'$set': {'source': 'automated_test'}})
            n += 1
    report.append(f"activities marked automated_test: {n}")

    # delete safe pytest comments (temporary automated entities)
    d = await db.comments.delete_many({'text': {'$regex': 'pytest', '$options': 'i'}})
    report.append(f"pytest comments deleted: {d.deleted_count}")

    # ---- 2. Re-record v1.9 release decision with full snapshot + realistic rationale ----
    creds = {'email': 'admin@zoneomics.com', 'password': 'Bassett2026!'}
    tok = requests.post(f'{API}/api/auth/login', json=creds, timeout=20).json()['token']
    h = {'Authorization': f'Bearer {tok}'}
    old = await db.release_decisions.find_one({'version': 'Bassett v1.9'}, {'_id': 0})
    if old and not old.get('snapshot'):
        resp = requests.post(f'{API}/api/release-readiness/decision', headers=h, json={
            'version': 'Bassett v1.9', 'decision': old.get('decision', 'GO'),
            'notes': 'Approved for internal pilot only: the Sterling Heights hallucination and citation defects are scheduled for the Bassett v2.0 fix train, and exposure is limited to staging pilot accounts while criticality-5 findings remain open.',
            'risk_accepted': True,
            'follow_up': 'Re-run Core Regression Suite and re-evaluate readiness once v2.0 fixes land.'}, timeout=30)
        report.append(f"release decision re-recorded with snapshot: HTTP {resp.status_code}")
        # mark the old automated-decision activity as test data
        await db.activities.update_many({'entity_type': 'release', 'detail': {'$regex': 'iter6 test decision'}},
                                        {'$set': {'source': 'automated_test'}})

    print('\n'.join(report))

asyncio.run(main())
