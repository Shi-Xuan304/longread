#!/usr/bin/env python3
"""本机模拟 Gitee 的几个接口，测试云同步用，不会连真正的 Gitee。

用法:  python3 tools/mock_gitee.py [端口，默认 8790]
然后在浏览器控制台执行:
  localStorage.setItem('rl:syncApi', 'http://127.0.0.1:8790/api/v5')
令牌 tok-a 对应用户 alice，tok-b 对应 bob。数据只在内存里，关掉就没了。
tok-m 对应 mallory：存 .bin 文件时故意改掉一个字节，用来测试上传后的校验。

只实现应用用到的接口：/user、/user/repos、/repos/{o}/{r}、contents 的增删改查、git/blobs。
超过 200 KB 的文件读取时故意不给 content，用来测试改走 blobs 接口的分支。
"""
import base64
import hashlib
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

USERS = {"tok-a": "alice", "tok-b": "bob", "tok-m": "mallory"}
MANGLE = {"mallory"}
REPOS = {}            # (owner, repo) -> {"private": bool, "files": {path: (bytes, sha)}}
LOCK = threading.Lock()
BIG = 200 * 1024


def blob_sha(data):
    # 和 git、Gitee 一样的算法
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def b64(data):
    s = base64.b64encode(data).decode()
    return "\n".join(s[i:i + 60] for i in range(0, len(s), 60))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, code, obj=None):
        body = b"" if obj is None else json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "content-type, authorization")
        self.send_header("Content-Type", "application/json;charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send(200)

    def parse(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        body = {}
        n = int(self.headers.get("Content-Length") or 0)
        if n:
            body = json.loads(self.rfile.read(n) or b"{}")
        args = dict(q)
        args.update(body)
        parts = [unquote(p) for p in u.path.split("/") if p]
        if parts[:2] != ["api", "v5"]:
            return None, None, args
        return parts[2:], USERS.get(args.get("access_token")), args

    def route(self, method):
        parts, user, a = self.parse()
        if parts is None:
            return self.send(404, {"message": "Not Found"})
        if not user:
            return self.send(401, {"message": "401 Unauthorized: Access token does not exist"})
        with LOCK:
            if parts == ["user"] and method == "GET":
                return self.send(200, {"login": user, "name": user.title()})
            if parts == ["user", "repos"] and method == "POST":
                key = (user, a["name"])
                if key in REPOS:
                    return self.send(422, {"message": "仓库已存在"})
                REPOS[key] = {"private": bool(a.get("private")), "files": {}}
                return self.send(201, {"full_name": user + "/" + a["name"], "private": REPOS[key]["private"], "default_branch": "master"})
            if len(parts) >= 3 and parts[0] == "repos":
                key = (parts[1], parts[2])
                repo = REPOS.get(key)
                if parts[1] != user:
                    return self.send(404, {"message": "Not Found"})
                if len(parts) == 3 and method == "GET":
                    if not repo:
                        return self.send(404, {"message": "Not Found Project"})
                    return self.send(200, {"full_name": "/".join(key), "private": repo["private"], "default_branch": "master"})
                if not repo:
                    return self.send(404, {"message": "Not Found Project"})
                if parts[3:5] == ["git", "blobs"] and method == "GET":
                    for data, sha in repo["files"].values():
                        if sha == parts[5]:
                            return self.send(200, {"sha": sha, "size": len(data), "encoding": "base64", "content": b64(data)})
                    return self.send(404, {"message": "Not Found"})
                if parts[3] == "contents":
                    path = "/".join(parts[4:])
                    files = repo["files"]
                    if method == "GET":
                        if path in files:
                            data, sha = files[path]
                            return self.send(200, {"type": "file", "name": path.split("/")[-1], "path": path, "sha": sha, "size": len(data),
                                                   "content": "" if len(data) > BIG else b64(data), "encoding": "base64"})
                        inside = [p for p in files if p.startswith(path + "/") and "/" not in p[len(path) + 1:]]
                        if inside:
                            return self.send(200, [{"type": "file", "name": p.split("/")[-1], "path": p, "sha": files[p][1], "size": len(files[p][0])} for p in sorted(inside)])
                        return self.send(404, {"message": "Not Found"})
                    if method in ("POST", "PUT"):
                        data = base64.b64decode(a.get("content", ""))
                        if user in MANGLE and path.endswith(".bin") and data:
                            data = data[:-1] + bytes([data[-1] ^ 1])
                        sha = blob_sha(data)
                        if method == "POST" and path in files:
                            return self.send(400, {"message": "文件名已存在"})
                        if method == "PUT":
                            if path not in files:
                                return self.send(404, {"message": "Not Found"})
                            if a.get("sha") != files[path][1]:
                                return self.send(409, {"message": "文件已被修改，sha 不匹配"})
                        files[path] = (data, sha)
                        return self.send(201 if method == "POST" else 200, {"content": {"name": path.split("/")[-1], "path": path, "sha": sha, "size": len(data)}, "commit": {"sha": sha[:12]}})
                    if method == "DELETE":
                        if path not in files:
                            return self.send(404, {"message": "Not Found"})
                        if a.get("sha") != files[path][1]:
                            return self.send(409, {"message": "sha 不匹配"})
                        del files[path]
                        return self.send(200, {"commit": {"sha": "x"}})
            if parts == ["_dump"] and method == "GET":
                return self.send(200, {"/".join(k): {p: {"sha": s, "size": len(d)} for p, (d, s) in r["files"].items()} for k, r in REPOS.items()})
        return self.send(404, {"message": "Not Found"})

    def do_GET(self):
        self.route("GET")

    def do_POST(self):
        self.route("POST")

    def do_PUT(self):
        self.route("PUT")

    def do_DELETE(self):
        self.route("DELETE")


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8790
    print("模拟 Gitee 接口：http://127.0.0.1:%d/api/v5" % port, flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
