#!/usr/bin/env python3
"""Real stdio protocol smoke test: python3 scripts/smoke.py"""
import base64
import json
import os
import pathlib
import sqlite3
import subprocess
import tempfile

root = pathlib.Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
    binary = pathlib.Path(tmp) / "dockyard-db"
    subprocess.run(
        ["go", "build", "-buildvcs=false", "-trimpath", "-ldflags=-s -w", "-o", str(binary), "."],
        cwd=root,
        check=True,
    )
    data = pathlib.Path(tmp) / "data"
    data.mkdir()
    path = str(data / "test.db")
    with sqlite3.connect(path) as connection:
        connection.execute("CREATE TABLE demo (value TEXT)")
        connection.execute("INSERT INTO demo VALUES ('中文')")
    env = dict(os.environ, DOCKYARD_PLUGIN_DATA_DIR=str(data))
    p = subprocess.Popen([str(binary)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, env=env)

    def call(id, method, params):
        p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": id, "method": method, "params": params}) + "\n")
        p.stdin.flush()
        r = json.loads(p.stdout.readline())
        assert r["id"] == id, r
        return r

    c = {"name": "Smoke", "type": "sqlite", "path": path}
    saved = call("save", "db.save", c)["result"]
    assert "password" not in saved
    assert call(2, "db.test", {"id": saved["id"]})["result"]["connected"]
    assert call("query", "db.execute", {"id": saved["id"], "query": "SELECT * FROM demo"})["result"]["rows"] == [["中文"]]
    assert call(4, "db.save", [])["error"]["code"] == -32602
    assert call(5, "ui.read", {"path": "../plugin.json"})["error"]["code"] == -32004
    assert call(6, "ui.info", {})["result"]["protocol"] == "dockyard-ui/1"
    html = call(7, "ui.read", {"path": "index.html"})["result"]
    assert len(base64.b64decode(html["content_base64"])) == html["size"]
    bridge = call(8, "ui.read", {"path": "dockyard-bridge.js"})["result"]
    assert bridge["size"] > 0
    for n in range(10, 20):
        p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": n, "method": "db.list"}) + "\n")
    p.stdin.flush()
    replies = [json.loads(p.stdout.readline()) for _ in range(10)]
    assert {r["id"] for r in replies} == set(range(10, 20))
    p.stdin.close()
    assert p.wait(timeout=10) == 0
print("stdio, SQLite, concurrent requests, UI resources and EOF: OK")
