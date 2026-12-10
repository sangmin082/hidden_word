#!/usr/bin/env python3
"""TestFlight 내부 테스터를 설정한다.

- 앱에 내부 테스터 그룹("Internal")이 없으면 만든다(모든 빌드 자동 배포).
- App Store Connect 팀의 계정 소유자와 관리자를 그 그룹에 넣는다.

이메일은 실행 중에 API에서 읽으며 저장소나 로그에 남기지 않는다.
환경 변수: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH
"""

import argparse
import json
import sys
import urllib.error
import urllib.parse
import urllib.request

from asc import API, find_app, summary, token

GROUP = "Internal"
ROLES = {"ACCOUNT_HOLDER", "ADMIN"}


def call(method, path, params=None, body=None):
    """(상태 코드, 응답)을 돌려준다. 오류 본문은 이메일이 섞일 수 있어 코드만 남긴다."""
    url = API + path + ("?" + urllib.parse.urlencode(params) if params else "")
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, method=method)
    req.add_header("Authorization", "Bearer " + token())
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req) as res:
            text = res.read()
            return res.status, json.loads(text) if text else {}
    except urllib.error.HTTPError as e:
        try:
            codes = [err.get("code") for err in json.loads(e.read()).get("errors", [])]
        except ValueError:
            codes = []
        return e.code, {"codes": codes}


def ensure_group(app_id):
    status, res = call("GET", "/v1/betaGroups", {"filter[app]": app_id, "filter[isInternalGroup]": "true", "limit": 50})
    if status != 200:
        sys.exit(f"::error::테스터 그룹 조회 실패 ({status}): {res.get('codes')}")
    if res["data"]:
        return res["data"][0]["id"]
    status, res = call("POST", "/v1/betaGroups", body={"data": {
        "type": "betaGroups",
        "attributes": {"name": GROUP, "isInternalGroup": True, "hasAccessToAllBuilds": True},
        "relationships": {"app": {"data": {"type": "apps", "id": app_id}}},
    }})
    if status != 201:
        sys.exit(f"::error::테스터 그룹 생성 실패 ({status}): {res.get('codes')}")
    print("내부 테스터 그룹을 만들었습니다")
    return res["data"]["id"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bundle-id", required=True)
    args = parser.parse_args()

    app = find_app(args.bundle_id)
    if app is None:
        sys.exit(f"::error::App Store Connect에 {args.bundle_id} 앱이 없습니다.")
    group = ensure_group(app["id"])

    status, res = call("GET", "/v1/users", {"limit": 200})
    if status != 200:
        sys.exit(f"::error::팀 사용자 조회 실패 ({status}): {res.get('codes')}")
    people = [u["attributes"] for u in res["data"] if ROLES & set(u["attributes"].get("roles") or [])]

    added = existing = 0
    failed = []
    for person in people:
        status, res = call("POST", "/v1/betaTesters", body={"data": {
            "type": "betaTesters",
            "attributes": {"email": person["username"], "firstName": person.get("firstName"), "lastName": person.get("lastName")},
            "relationships": {"betaGroups": {"data": [{"type": "betaGroups", "id": group}]}},
        }})
        if status == 201:
            added += 1
        elif status == 409:
            existing += 1
        else:
            failed.append(f"{status} {res.get('codes')}")

    summary(f"## 내부 테스터\n\n계정 소유자·관리자 {len(people)}명 중 새로 추가 {added}명, 이미 있음 {existing}명, 실패 {len(failed)}명.")
    if failed:
        sys.exit(f"::error::테스터 추가 실패: {failed}")


if __name__ == "__main__":
    main()
