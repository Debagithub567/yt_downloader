"""Opt-in YouTube → Next.js → API → Redis/RQ → worker → MP4 check.

Run after docker compose up --build -d:
  .venv/bin/python backend/services/api/tests/live_platform_integration.py
Uses the Creative Commons Big Buck Bunny video by default. Never prints tokens.
"""

import argparse
import hashlib
import json
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://localhost:3000")
    parser.add_argument("--url", default="https://www.youtube.com/watch?v=aqz-KE-bpKQ")
    parser.add_argument("--resolution", type=int, default=360)
    args = parser.parse_args()

    def request(method, path, body=None, token=None):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        raw = json.dumps(body).encode() if body is not None else None
        try:
            with urlopen(Request(args.base_url.rstrip("/") + path, data=raw,
                                 headers=headers, method=method), timeout=120) as response:
                return response.status, response.headers, response.read()
        except HTTPError as error:
            return error.code, error.headers, error.read()

    code, _, raw = request("POST", "/api/v1/media/inspect", {"url": args.url})
    assert code == 201, (code, raw[:500])
    source = json.loads(raw)
    assert source["source_kind"] == "platform" and source["media"] is None
    assert args.resolution in [item["resolution"] for item in source["video_options"]]
    print("Inspected:", source["platform_inspection"]["title"], flush=True)
    code, _, raw = request("POST", "/api/v1/jobs", {
        "source_id": source["source_id"], "source_token": source["source_token"],
        "output_type": "video", "output_format": "mp4", "resolution": args.resolution,
    })
    assert code == 202, (code, raw[:500])
    job = json.loads(raw)
    path, token = f"/api/v1/jobs/{job['job_id']}", job["access_token"]
    deadline, previous = time.monotonic() + 450, None
    while time.monotonic() < deadline:
        code, _, raw = request("GET", path, token=token)
        assert code == 200, (code, raw[:500])
        status = json.loads(raw)
        current = (status["status"], status["stage"])
        if current != previous:
            print("Job:", *current, flush=True)
            previous = current
        if status["status"] in {"completed", "failed", "cancelled"}:
            break
        time.sleep(1)
    assert status["status"] == "completed", status.get("error", "Job did not complete")
    assert request("GET", path + "/download")[0] == 401
    assert request("GET", path + "/download", token="invalid")[0] == 404
    code, headers, data = request("GET", path + "/download", token=token)
    assert code == 200 and headers.get_content_type() == "video/mp4"
    assert len(data) == status["output"]["size_bytes"] == int(headers["Content-Length"])
    assert "attachment" in headers["Content-Disposition"]
    with tempfile.TemporaryDirectory(prefix="platform-verification-") as directory:
        result = Path(directory) / "download.mp4"
        result.write_bytes(data)
        checked = subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-of", "json", str(result)],
                                 check=True, capture_output=True, timeout=30)
        streams = json.loads(checked.stdout)["streams"]
    assert any(stream["codec_type"] == "video" and
               min(stream["width"], stream["height"]) == args.resolution for stream in streams)
    if source["platform_inspection"]["has_audio"]:
        assert any(stream["codec_type"] == "audio" for stream in streams)
    print(f"Verified {args.resolution}p MP4: {len(data)} bytes; SHA-256 {hashlib.sha256(data).hexdigest()}")
    print("Next.js proxy, source binding, queue, worker, download authorization and real media checks passed.")


if __name__ == "__main__":
    main()
