import json, os, sys, tempfile, threading, unittest, urllib.request, urllib.error
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent.parent / "src"))
os.environ["DB_PATH"] = os.path.join(tempfile.mkdtemp(), "test.db")
import main

class AppTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        main.init_db()
        main.Handler.log_message = lambda *a: None
        cls.server = main.ThreadingHTTPServer(("127.0.0.1", 0), main.Handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def call(self, path, body=None, cookie=""):
        url = f"http://127.0.0.1:{self.server.server_port}{path}"
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data, {"Content-Type": "application/json", "Cookie": cookie})
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, r.headers
        except urllib.error.HTTPError as e:
            with e:
                return e.code, e.headers

    def test_security_headers(self):
        status, headers = self.call("/")
        self.assertEqual(status, 200)
        for name in main.HEADERS:
            self.assertIn(name, headers)

    def test_source_is_not_served(self):
        self.assertEqual(self.call("/../src/main.py")[0], 404)
    def test_account_and_publish(self):
        secret = "x" * 12
        user = {"name": "amine_test", "password": secret}
        drawing = {"title": "Essai", "image": "data:image/png;base64,iVBORw0KGgo="}
        self.assertEqual(self.call("/api/drawings", drawing)[0], 401)
        status, headers = self.call("/api/register", user)
        self.assertEqual(status, 200)
        cookie = headers["Set-Cookie"].split(";")[0]
        self.assertEqual(self.call("/api/drawings", drawing, cookie)[0], 201)
        self.assertEqual(self.call("/api/like", {"id": 1}, cookie)[0], 200)
        self.assertEqual(self.call("/api/drawings?liked", cookie=cookie)[0], 200)
        self.assertEqual(self.call("/api/delete", {"id": 1}, cookie)[0], 200)
        self.assertEqual(self.call("/api/login", {**user, "password": "bad-" + secret})[0], 401)

if __name__ == "__main__":
    unittest.main()
