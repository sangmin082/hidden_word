#!/usr/bin/env python3
"""App Store Connect API로 배포 준비를 자동화한다.

- 번들 ID가 없으면 등록한다.
- 앱 레코드가 있는지 확인한다(애플이 API로 앱 생성을 막아 두어 이것만은 웹에서 한 번 만들어야 한다).
- TestFlight에 올라간 가장 큰 빌드 번호 + 1을 다음 빌드 번호로 정한다.

환경 변수: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH
"""

import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

import jwt

API = "https://api.appstoreconnect.apple.com"


def token():
    with open(os.environ["ASC_KEY_PATH"]) as f:
        key = f.read()
    now = int(time.time())
    return jwt.encode(
        {"iss": os.environ["ASC_ISSUER_ID"], "iat": now, "exp": now + 1200, "aud": "appstoreconnect-v1"},
        key,
        algorithm="ES256",
        headers={"kid": os.environ["ASC_KEY_ID"], "typ": "JWT"},
    )


def call(method, path, params=None, body=None, soft=False, empty_ok=False):
    url = API + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", "Bearer " + token())
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req) as res:
            raw = res.read()
            if not raw:
                return {} if empty_ok else None
            return json.loads(raw)
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")
        if soft:
            print(f"::warning::App Store Connect API {method} {path} 실패 ({e.code}): {detail}")
            return None
        sys.exit(f"::error::App Store Connect API {method} {path} 실패 ({e.code}): {detail}")


def ensure_bundle_id(identifier, name):
    found = call("GET", "/v1/bundleIds", {"filter[identifier]": identifier, "limit": 200})["data"]
    if any(b["attributes"]["identifier"] == identifier for b in found):
        print(f"번들 ID 있음: {identifier}")
        return
    ascii_name = "".join(ch for ch in name if ch.isascii() and (ch.isalnum() or ch == " ")).strip()
    call("POST", "/v1/bundleIds", body={"data": {"type": "bundleIds", "attributes": {
        "identifier": identifier,
        "name": ascii_name or identifier.split(".")[-1],
        "platform": "IOS",
    }}})
    print(f"번들 ID 등록함: {identifier}")


def find_app(identifier):
    apps = call("GET", "/v1/apps", {"filter[bundleId]": identifier})["data"]
    return next((a for a in apps if a["attributes"]["bundleId"] == identifier), None)


CONTACT_FIELDS = ("contactFirstName", "contactLastName", "contactPhone", "contactEmail")


def borrowed_contact(app_id):
    """같은 계정의 다른 앱에서 심사 연락처를 찾아 돌려준다. 없으면 빈 dict."""
    apps = call("GET", "/v1/apps", {"limit": 200}, soft=True)
    for other in (apps or {}).get("data", []):
        if other["id"] == app_id:
            continue
        versions = call("GET", f"/v1/apps/{other['id']}/appStoreVersions", {"limit": 5}, soft=True)
        for v in (versions or {}).get("data", []):
            detail = call("GET", f"/v1/appStoreVersions/{v['id']}/appStoreReviewDetail", soft=True)
            attrs = ((detail or {}).get("data") or {}).get("attributes") or {}
            if all(attrs.get(k) for k in CONTACT_FIELDS):
                return {k: attrs[k] for k in CONTACT_FIELDS}
    return {}


def prepare_review(app_id):
    """심사 제출 전 준비: 최신 빌드 연결, 연령 등급. 실패해도 계속한다. 제출 버튼은 누르지 않는다."""
    versions = call("GET", f"/v1/apps/{app_id}/appStoreVersions", {"filter[platform]": "IOS", "limit": 10}, soft=True)
    editable = ("PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED", "INVALID_BINARY")
    version = next((v for v in (versions or {}).get("data", []) if v["attributes"].get("appStoreState") in editable), None)
    if version is None:
        summary("- 수정할 수 있는 App Store 버전을 찾지 못했습니다.")
        return
    version_id = version["id"]
    summary(f"- App Store 버전: {version['attributes'].get('versionString')} ({version['attributes'].get('appStoreState')})")

    builds = call("GET", "/v1/builds", {
        "filter[app]": app_id, "filter[processingState]": "VALID", "filter[expired]": "false",
        "sort": "-uploadedDate", "limit": 1,
    }, soft=True)
    build = ((builds or {}).get("data") or [None])[0]
    if build:
        linked = call("PATCH", f"/v1/appStoreVersions/{version_id}/relationships/build",
                      body={"data": {"type": "builds", "id": build["id"]}}, soft=True, empty_ok=True)
        summary(f"- 빌드 {build['attributes']['version']} 연결: {'완료' if linked is not None else '실패'}")
    else:
        summary("- 연결할 수 있는 처리 완료 빌드가 없습니다.")

    # 심사 메모: 연락처는 웹에서 직접 넣는다
    notes_path = os.path.join(os.path.dirname(__file__), "..", "fastlane", "review_notes.txt")
    if os.path.exists(notes_path):
        with open(notes_path) as f:
            notes = f.read().strip()
        attributes = {"notes": notes, "demoAccountRequired": False}
        detail = call("GET", f"/v1/appStoreVersions/{version_id}/appStoreReviewDetail", soft=True)
        # 연락처가 비어 있으면 같은 계정의 다른 앱에 넣어 둔 심사 연락처를 그대로 쓴다 (값은 출력하지 않는다)
        if not ((detail or {}).get("data") or {}).get("attributes", {}).get("contactEmail"):
            contact = borrowed_contact(app_id)
            attributes.update(contact)
            summary(f"- 심사 연락처: {'다른 앱의 값을 가져옴' if contact else '가져올 값이 없음 (웹에서 직접 넣어야 합니다)'}")
        if detail and detail.get("data"):
            saved = call("PATCH", f"/v1/appStoreReviewDetails/{detail['data']['id']}", body={"data": {
                "type": "appStoreReviewDetails", "id": detail["data"]["id"], "attributes": attributes,
            }}, soft=True)
        else:
            saved = call("POST", "/v1/appStoreReviewDetails", body={"data": {
                "type": "appStoreReviewDetails", "attributes": attributes,
                "relationships": {"appStoreVersion": {"data": {"type": "appStoreVersions", "id": version_id}}},
            }}, soft=True)
        summary(f"- 심사 메모: {'완료' if saved else '실패 (웹에서 직접 붙여 넣어야 합니다)'}")

    infos = call("GET", f"/v1/apps/{app_id}/appInfos", soft=True)
    info = next((i for i in (infos or {}).get("data", []) if i["attributes"].get("appStoreState") in editable + (None,)), None)
    info = info or ((infos or {}).get("data") or [None])[0]
    if info:
        rating = call("GET", f"/v1/appInfos/{info['id']}/ageRatingDeclaration", soft=True)
        if rating and rating.get("data"):
            attrs = rating["data"]["attributes"]
            # 폭력, 도박, 채팅, 광고 등 해당 사항이 전혀 없는 단어 게임이다.
            booleans = {"gambling", "unrestrictedWebAccess", "lootBox", "advertising", "messagingAndChat",
                        "userGeneratedContent", "parentalControls", "ageAssurance", "healthOrWellnessTopics",
                        "seventeenPlus", "socialNetworking"}
            skip = {"kidsAgeBand", "ageRatingOverride", "ageRatingOverrideV2", "koreaAgeRatingOverride",
                    "developerAgeRatingInfoUrl", "gracRatingClassificationNumber"}
            booleans |= {"datingAndRelationships", "sharedLocation", "socialMedia", "socialMediaAgeRestricted"}
            # 애플이 항목을 늘려도 되도록: 지금 값이 참·거짓인 항목도 '아니요'로 답한다
            wanted = {k: (False if k in booleans or isinstance(v, bool) else "NONE")
                      for k, v in attrs.items() if k not in skip}
            if "advertising" in wanted:
                wanted["advertising"] = True  # 배너·전면·보상형 광고가 있다
            patched = call("PATCH", f"/v1/ageRatingDeclarations/{rating['data']['id']}", body={"data": {
                "type": "ageRatingDeclarations", "id": rating["data"]["id"], "attributes": wanted,
            }}, soft=True)
            summary(f"- 연령 등급(광고만 있음, 그 밖은 해당 없음): {'완료' if patched else '실패 (웹에서 직접 답해야 합니다)'}")


def ensure_remove_ads(app_id, product_id, price_krw):
    """광고 제거 인앱 상품(비소모성)을 만들고 이름, 가격, 판매 지역을 채운다. 실패해도 계속한다."""
    found = call("GET", f"/v1/apps/{app_id}/inAppPurchasesV2", {"filter[productId]": product_id}, soft=True)
    iap = ((found or {}).get("data") or [None])[0]
    if iap is None:
        created = call("POST", "/v2/inAppPurchases", body={"data": {
            "type": "inAppPurchases",
            "attributes": {
                "name": "Remove Ads", "productId": product_id, "inAppPurchaseType": "NON_CONSUMABLE", "familySharable": True,
                "reviewNote": "On the home screen tap \"광고 제거\" (Remove ads). After purchase the banner, "
                              "full-screen ads and rewarded ads for hints are no longer shown. "
                              "\"구매 복원\" (Restore purchase) restores it.",
            },
            "relationships": {"app": {"data": {"type": "apps", "id": app_id}}},
        }}, soft=True)
        iap = (created or {}).get("data")
    if iap is None:
        summary(f"- 인앱 상품 {product_id}: 만들지 못했습니다 (웹에서 직접 만들어야 합니다)")
        return
    iap_id = iap["id"]
    summary(f"- 인앱 상품 {product_id}: 있음 (상태 {iap['attributes'].get('state')})")
    ref = {"data": {"type": "inAppPurchases", "id": iap_id}}

    existing = call("GET", f"/v2/inAppPurchases/{iap_id}/inAppPurchaseLocalizations", soft=True)
    have = {item["attributes"]["locale"] for item in (existing or {}).get("data", [])}
    texts = [("ko", "광고 제거", "배너, 전면 광고, 힌트 광고를 모두 없앱니다."),
             ("en-US", "Remove Ads", "Removes banner, full-screen and hint ads.")]
    for locale, name, description in texts:
        if locale in have:
            continue
        saved = call("POST", "/v1/inAppPurchaseLocalizations", body={"data": {
            "type": "inAppPurchaseLocalizations",
            "attributes": {"locale": locale, "name": name, "description": description},
            "relationships": {"inAppPurchaseV2": ref},
        }}, soft=True)
        summary(f"  - 표시 이름({locale}): {'완료' if saved else '실패'}")

    points = call("GET", f"/v2/inAppPurchases/{iap_id}/pricePoints", {"filter[territory]": "KOR", "limit": 8000}, soft=True)
    point = next((p for p in (points or {}).get("data", [])
                  if float(p["attributes"].get("customerPrice") or 0) == float(price_krw)), None)
    if point is None:
        summary(f"  - 가격 ₩{price_krw}: 실패 — 해당 가격 항목을 찾지 못했습니다")
    else:
        priced = call("POST", "/v1/inAppPurchasePriceSchedules", body={
            "data": {"type": "inAppPurchasePriceSchedules", "relationships": {
                "inAppPurchase": ref,
                "baseTerritory": {"data": {"type": "territories", "id": "KOR"}},
                "manualPrices": {"data": [{"type": "inAppPurchasePrices", "id": "${price1}"}]},
            }},
            "included": [{"type": "inAppPurchasePrices", "id": "${price1}", "attributes": {"startDate": None},
                          "relationships": {
                              "inAppPurchasePricePoint": {"data": {"type": "inAppPurchasePricePoints", "id": point["id"]}},
                              "inAppPurchaseV2": ref,
                          }}],
        }, soft=True)
        summary(f"  - 가격 ₩{price_krw} (기준 국가 대한민국): {'완료' if priced else '실패'}")

    territories = call("GET", "/v1/territories", {"limit": 200}, soft=True)
    ids = [t["id"] for t in (territories or {}).get("data", [])]
    if ids:
        available = call("POST", "/v1/inAppPurchaseAvailabilities", body={"data": {
            "type": "inAppPurchaseAvailabilities", "attributes": {"availableInNewTerritories": True},
            "relationships": {"inAppPurchase": ref,
                              "availableTerritories": {"data": [{"type": "territories", "id": t} for t in ids]}},
        }}, soft=True)
        summary(f"  - 판매 지역(전체 {len(ids)}곳): {'완료' if available else '실패 또는 이미 설정됨'}")

    # 심사용 스크린샷: 구매 버튼이 보이는 화면 한 장
    shot_path = os.path.join(os.path.dirname(__file__), "..", "fastlane", "iap_review.png")
    current = call("GET", f"/v2/inAppPurchases/{iap_id}/appStoreReviewScreenshot", soft=True)
    if (current or {}).get("data"):
        summary("  - 심사용 스크린샷: 이미 있음")
    elif os.path.exists(shot_path):
        with open(shot_path, "rb") as f:
            image = f.read()
        reserved = call("POST", "/v1/inAppPurchaseAppStoreReviewScreenshots", body={"data": {
            "type": "inAppPurchaseAppStoreReviewScreenshots",
            "attributes": {"fileName": "iap_review.png", "fileSize": len(image)},
            "relationships": {"inAppPurchaseV2": ref},
        }}, soft=True)
        done = None
        if reserved:
            try:
                for op in reserved["data"]["attributes"]["uploadOperations"]:
                    req = urllib.request.Request(op["url"], data=image[op["offset"]:op["offset"] + op["length"]], method=op["method"])
                    for h in op.get("requestHeaders", []):
                        req.add_header(h["name"], h["value"])
                    urllib.request.urlopen(req).read()
                done = call("PATCH", f"/v1/inAppPurchaseAppStoreReviewScreenshots/{reserved['data']['id']}", body={"data": {
                    "type": "inAppPurchaseAppStoreReviewScreenshots", "id": reserved["data"]["id"],
                    "attributes": {"uploaded": True, "sourceFileChecksum": hashlib.md5(image).hexdigest()},
                }}, soft=True)
            except Exception as e:  # 업로드 실패는 치명적이지 않다
                print(f"::warning::심사용 스크린샷 업로드 실패: {e}")
        summary(f"  - 심사용 스크린샷: {'완료' if done else '실패 (웹에서 직접 올려야 합니다)'}")


def set_content_rights(app_id):
    """콘텐츠 권한: 서드파티 콘텐츠(fastText 단어 벡터, CC BY-SA 3.0)를 쓰며 사용 권한이 있다."""
    saved = call("PATCH", f"/v1/apps/{app_id}", body={"data": {
        "type": "apps", "id": app_id, "attributes": {"contentRightsDeclaration": "USES_THIRD_PARTY_CONTENT"},
    }}, soft=True)
    summary(f"- 콘텐츠 권한(서드파티 콘텐츠 사용, 권한 있음): {'완료' if saved else '실패 (웹에서 직접 답해야 합니다)'}")


def submit_for_review(app_id):
    """수정할 수 있는 App Store 버전을 심사에 제출한다."""
    versions = call("GET", f"/v1/apps/{app_id}/appStoreVersions", {"filter[platform]": "IOS", "limit": 10}, soft=True)
    editable = ("PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED", "INVALID_BINARY")
    version = next((v for v in (versions or {}).get("data", []) if v["attributes"].get("appStoreState") in editable), None)
    if version is None:
        summary("- 심사 제출: 제출할 버전이 없습니다 (이미 제출됐거나 출시됨)")
        return
    # 열려 있는 제출 묶음이 있으면 쓰고, 없으면 만든다
    open_ones = call("GET", "/v1/reviewSubmissions", {"filter[app]": app_id, "filter[platform]": "IOS",
                                                      "filter[state]": "READY_FOR_REVIEW"}, soft=True)
    submission = ((open_ones or {}).get("data") or [None])[0]
    if submission is None:
        created = call("POST", "/v1/reviewSubmissions", body={"data": {
            "type": "reviewSubmissions", "attributes": {"platform": "IOS"},
            "relationships": {"app": {"data": {"type": "apps", "id": app_id}}},
        }}, soft=True)
        submission = (created or {}).get("data")
    if submission is None:
        summary("- 심사 제출: 실패 (제출 묶음을 만들지 못함, 위 경고 참고)")
        sys.exit(1)
    items = call("GET", f"/v1/reviewSubmissions/{submission['id']}/items", soft=True)
    if not (items or {}).get("data"):
        added = call("POST", "/v1/reviewSubmissionItems", body={"data": {
            "type": "reviewSubmissionItems",
            "relationships": {"reviewSubmission": {"data": {"type": "reviewSubmissions", "id": submission["id"]}},
                              "appStoreVersion": {"data": {"type": "appStoreVersions", "id": version["id"]}}},
        }}, soft=True)
        if added is None:
            summary("- 심사 제출: 실패 (버전을 제출 묶음에 넣지 못함, 위 경고 참고)")
            sys.exit(1)
    done = call("PATCH", f"/v1/reviewSubmissions/{submission['id']}", body={"data": {
        "type": "reviewSubmissions", "id": submission["id"], "attributes": {"submitted": True},
    }}, soft=True)
    if done is None:
        summary("- 심사 제출: 실패 (위 경고 참고)")
        sys.exit(1)
    summary(f"- 심사 제출: {version['attributes'].get('versionString')} 제출 완료")


def release_pending(app_id):
    """심사를 통과해 '개발자 출시 대기 중'인 버전을 출시한다."""
    versions = call("GET", f"/v1/apps/{app_id}/appStoreVersions",
                    {"filter[platform]": "IOS", "filter[appStoreState]": "PENDING_DEVELOPER_RELEASE"}, soft=True)
    version = ((versions or {}).get("data") or [None])[0]
    if version is None:
        summary("- 출시: 개발자 출시 대기 중인 버전이 없습니다")
        return
    done = call("POST", "/v1/appStoreVersionReleaseRequests", body={"data": {
        "type": "appStoreVersionReleaseRequests",
        "relationships": {"appStoreVersion": {"data": {"type": "appStoreVersions", "id": version["id"]}}},
    }}, soft=True)
    if done is None:
        summary("- 출시: 실패 (위 경고 참고)")
        sys.exit(1)
    summary(f"- 출시: {version['attributes'].get('versionString')} 출시 요청 완료")


def set_free(app_id):
    """가격을 무료로, 판매 지역을 전체로 정한다. 실패해도 계속한다."""
    points = call("GET", f"/v1/apps/{app_id}/appPricePoints", {"filter[territory]": "KOR", "limit": 200}, soft=True)
    free = next((p for p in (points or {}).get("data", [])
                 if float(p["attributes"].get("customerPrice") or 1) == 0), None)
    if free is None:
        summary("- 가격(무료): 실패 — 무료 가격 항목을 찾지 못했습니다")
    else:
        priced = call("POST", "/v1/appPriceSchedules", body={
            "data": {"type": "appPriceSchedules", "relationships": {
                "app": {"data": {"type": "apps", "id": app_id}},
                "baseTerritory": {"data": {"type": "territories", "id": "KOR"}},
                "manualPrices": {"data": [{"type": "appPrices", "id": "${price1}"}]},
            }},
            "included": [{"type": "appPrices", "id": "${price1}", "attributes": {"startDate": None},
                          "relationships": {"appPricePoint": {"data": {"type": "appPricePoints", "id": free["id"]}}}}],
        }, soft=True)
        summary(f"- 가격(무료, 기준 국가 대한민국): {'완료' if priced else '실패 (웹에서 직접 정해야 합니다)'}")

    territories = call("GET", "/v1/territories", {"limit": 200}, soft=True)
    ids = [t["id"] for t in (territories or {}).get("data", [])]
    if ids:
        available = call("POST", "/v2/appAvailabilities", body={
            "data": {"type": "appAvailabilities", "attributes": {"availableInNewTerritories": True}, "relationships": {
                "app": {"data": {"type": "apps", "id": app_id}},
                "territoryAvailabilities": {"data": [{"type": "territoryAvailabilities", "id": "${t%d}" % i}
                                                     for i in range(len(ids))]},
            }},
            "included": [{"type": "territoryAvailabilities", "id": "${t%d}" % i, "attributes": {"available": True},
                          "relationships": {"territory": {"data": {"type": "territories", "id": tid}}}}
                         for i, tid in enumerate(ids)],
        }, soft=True)
        summary(f"- 판매 지역(전체 {len(ids)}곳): {'완료' if available else '실패 또는 이미 설정됨 (웹에서 확인)'}")


def next_build_number(app_id, minimum):
    builds = call("GET", "/v1/builds", {"filter[app]": app_id, "sort": "-version", "limit": 1})["data"]
    latest = max((int(b["attributes"]["version"]) for b in builds if b["attributes"]["version"].isdigit()), default=0)
    return max(latest + 1, minimum)


def summary(text):
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a") as f:
            f.write(text + "\n")
    print(text)


def output(name, value):
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a") as f:
            f.write(f"{name}={value}\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bundle-id", required=True)
    parser.add_argument("--name", required=True)
    parser.add_argument("--min-build", type=int, default=1)
    parser.add_argument("--free", action="store_true", help="--prepare-review와 함께: 가격을 무료로, 판매 지역을 전체로")
    parser.add_argument("--ensure-iap", metavar="PRODUCT_ID", help="--prepare-review와 함께: 광고 제거 인앱 상품을 만든다")
    parser.add_argument("--iap-price", type=int, default=3300, help="인앱 상품의 대한민국 가격(원)")
    parser.add_argument("--submit", action="store_true", help="--prepare-review와 함께: 마지막에 심사에 제출한다")
    parser.add_argument("--release", action="store_true", help="개발자 출시 대기 중인 버전을 출시하고 끝낸다")
    parser.add_argument("--prepare-review", action="store_true", help="빌드 연결 등 심사 제출 준비만 한다")
    args = parser.parse_args()

    if args.release:
        app = find_app(args.bundle_id)
        if app is None:
            sys.exit(f"::error::App Store Connect에 {args.bundle_id} 앱이 없습니다.")
        summary("## 출시")
        release_pending(app["id"])
        return

    if args.prepare_review:
        app = find_app(args.bundle_id)
        if app is None:
            sys.exit(f"::error::App Store Connect에 {args.bundle_id} 앱이 없습니다.")
        summary("## 심사 제출 준비")
        prepare_review(app["id"])
        set_content_rights(app["id"])
        if args.free:
            set_free(app["id"])
        if args.ensure_iap:
            ensure_remove_ads(app["id"], args.ensure_iap, args.iap_price)
        if args.submit:
            submit_for_review(app["id"])
        return

    ensure_bundle_id(args.bundle_id, args.name)

    app = find_app(args.bundle_id)
    if app is None:
        summary(
            "## App Store Connect에 앱을 한 번 만들어 주세요\n\n"
            "애플이 API로 앱 생성을 허용하지 않아 이 단계만 웹에서 해야 합니다(약 1분).\n\n"
            "1. https://appstoreconnect.apple.com/apps 에서 **+ → 신규 앱**\n"
            "2. 아래 값을 그대로 입력\n\n"
            f"| 항목 | 값 |\n|---|---|\n| 플랫폼 | iOS |\n| 이름 | {args.name} |\n"
            f"| 기본 언어 | 한국어 |\n| 번들 ID | {args.bundle_id} |\n| SKU | {args.bundle_id} |\n"
            "| 사용자 액세스 | 전체 액세스 |\n\n"
            "3. 이 워크플로를 다시 실행하세요."
        )
        sys.exit(f"::error::App Store Connect에 {args.bundle_id} 앱이 없습니다. 실행 요약(Summary)의 안내를 따라 주세요.")

    build = next_build_number(app["id"], args.min_build)
    print(f"앱 ID {app['id']}, 다음 빌드 번호 {build}")
    output("app_id", app["id"])
    output("build_number", build)


if __name__ == "__main__":
    main()
