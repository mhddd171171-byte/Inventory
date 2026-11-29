"""Isolated CI launch with saved API selection and no customer key/network call."""
import hashlib
import json
import os
import plistlib
import subprocess
import sys
import time
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source = Path(sys.argv[1])
app = Path.home() / "Applications" / source.name
info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
data = Path.home() / "Library/Application Support" / info["CFBundleIdentifier"] / "data"
settings = data / "settings.json"
previous = settings.read_bytes()
database = data / "inventory.db"
original = hashlib.sha256(database.read_bytes()).hexdigest()
preferences = json.loads(previous)
preferences.update(ai_provider="openai", ai_enabled=True, ai_pause_reason="")
settings.write_text(json.dumps(preferences))
process = None
report = {"saved_api_provider_launch": False, "local_models_not_started_in_api_mode": False,
          "database_preserved": False, "live_openai_tested": False, "customer_audio_tested": False}
try:
    process = subprocess.Popen([str(app / "Contents/MacOS" / info["CFBundleExecutable"])],
                               stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(10):
        assert process.poll() is None, "API-selected app exited during launch"
        children = subprocess.run(["pgrep", "-P", str(process.pid)], capture_output=True, text=True)
        for value in children.stdout.split():
            command = subprocess.check_output(["ps", "-ww", "-p", value, "-o", "command="], text=True)
            assert "llama-server" not in command and "voice-worker" not in command, "API mode loaded a local model"
        time.sleep(.5)
    report["saved_api_provider_launch"] = True
    report["local_models_not_started_in_api_mode"] = True
    subprocess.run(["osascript", "-e", f"tell application {json.dumps(str(app))} to quit"],
                   check=True, timeout=20, capture_output=True)
    assert process.wait(timeout=30) == 0
    assert json.loads(settings.read_text())["ai_provider"] == "openai"
    report["database_preserved"] = hashlib.sha256(database.read_bytes()).hexdigest() == original
    assert report["database_preserved"]
    report["passed"] = True
finally:
    if process and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=15)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=10)
    settings.write_bytes(previous)
    (root / ".build/MACOS-API-SELECTION.json").write_text(json.dumps(report, indent=2))
print(json.dumps(report))
