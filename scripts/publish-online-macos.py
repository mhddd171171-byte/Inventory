"""Publish verified Intel DMG parts only to the owner-authorized repository."""
import hashlib
import http.client
import json
import os
import urllib.parse
import urllib.request
from pathlib import Path

root = Path(__file__).resolve().parents[1]
repo = "mhddd171171-byte/Inventory"
assert os.environ["GITHUB_REPOSITORY"] == repo
report = json.loads((root / ".build/MACOS-ONLINE-PACKAGE.json").read_text())
assert report["passed"]
version = json.loads((root / "package.json").read_text())["version"]
dmg = next((root / "src-tauri/target/x86_64-apple-darwin/release/bundle/dmg").glob("*.dmg"))
headers = {"Authorization": "Bearer " + os.environ["GH_TOKEN"], "Accept": "application/vnd.github+json",
           "User-Agent": "Inventory-Release", "X-GitHub-Api-Version": "2022-11-28"}
def api(path, data, method="POST"):
    request = urllib.request.Request(f"https://api.github.com/repos/{repo}/{path}",
                data=json.dumps(data).encode(), headers={**headers, "Content-Type": "application/json"}, method=method)
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.load(response)
tag = f"macos-v{version}-build{os.environ['GITHUB_RUN_ID']}-{os.environ['GITHUB_RUN_ATTEMPT']}"
release = api("releases", {"tag_name": tag, "target_commitish": os.environ["GITHUB_SHA"], "draft": True,
    "prerelease": True, "name": f"Inventory Manager {version} — Intel Mac full-access candidate",
    "body": "Full-access 2.1.4 candidate, matching the Windows edition. Adds Desktop, All-in-One, Tablet and Other with a custom type name. Donor devices show an ID derived only from the last four serial/IMEI characters, separately from each component's CR. Standard components begin checked; uncheck broken or missing parts. A separate Add component section records extra real parts.\n\nDonor components support Sold, Used and Test. Test requires its own CR/recipient, has no selling price, and blocks reissue. Password-protected Edit can record a failed test or change remaining component availability while retaining history. Passed test results return a physically returned part to Available; failed parts remain blocked. Purchase cost, all component activity, total revenue and profit/loss remain visible after archive.\n\nDonor records use a versioned extension ledger without changing SQLite schema v3. Existing donor records retain their actual sales/history when upgraded on an explicit edit or new-format issue. Use 2.1.4 on all full-access installations to manage or view new-format donor devices; older full versions do not display those records. Limited Access and regular Products/FIFO stock are unchanged.\n\nLocal AI remains bundled; optional customer-owned OpenAI chat/voice requires internet and separate API credits. No API key is bundled. Native tests, mounted DMG/resource/signature checks and installed startup checks run before publication. The physical customer Mac, live Turso on Mac and live funded OpenAI/audio quality remain untested.\n\nIntel macOS 13+. Ad-hoc signed, not Apple-notarized. Back up, quit the old app, drag to Applications and Replace. Existing data and connection settings stay in their user-data location. Assemble the verified distribution parts into one DMG for the customer."})

upload = urllib.parse.urlsplit(release["upload_url"].split("{", 1)[0])
assert upload.hostname == "uploads.github.com" and upload.path.startswith(f"/repos/{repo}/")
def send(name, size, source):
    digest = hashlib.sha256()
    connection = http.client.HTTPSConnection(upload.hostname, timeout=600)
    try:
        connection.putrequest("POST", upload.path + "?name=" + urllib.parse.quote(name))
        for key, value in {**headers, "Content-Type": "application/octet-stream", "Content-Length": str(size)}.items():
            connection.putheader(key, value)
        connection.endheaders()
        remaining = size
        while remaining:
            block = source.read(min(4 * 1024 * 1024, remaining))
            assert block, "Unexpected end of installer"
            digest.update(block)
            connection.send(block)
            remaining -= len(block)
        response = connection.getresponse()
        data = response.read()
        if response.status != 201:
            raise RuntimeError(f"Asset upload failed with HTTP {response.status}")
    finally:
        connection.close()
    return digest.hexdigest()
with dmg.open("rb") as source:
    whole = hashlib.file_digest(source, "sha256").hexdigest()
manifest = {"filename": dmg.name, "bytes": dmg.stat().st_size, "sha256": whole,
            "source_commit": os.environ["GITHUB_SHA"], "parts": []}
with dmg.open("rb") as source:
    remaining = dmg.stat().st_size
    number = 1
    while remaining:
        size = min(1536 * 1024 * 1024, remaining)
        name = f"{dmg.name}.part{number:02d}"
        digest = send(name, size, source)
        manifest["parts"].append({"name": name, "bytes": size, "sha256": digest})
        remaining -= size
        number += 1
        print("Uploaded verified part", number - 1, flush=True)
path = root / ".build/INSTALLER-PARTS.json"
path.write_text(json.dumps(manifest, indent=2))
for path in [path, root / ".build/MACOS-ONLINE-PACKAGE.json", root / ".build/MACOS-ONLINE-APP.json", root / ".build/MACOS-SHA256SUMS.txt"]:
    with path.open("rb") as source:
        send(path.name, path.stat().st_size, source)
api(f"releases/{release['id']}", {"draft": False}, method="PATCH")
print(release["html_url"])
