"""Serveur Sketchy : fichiers statiques + petite API JSON (bibliothèque standard seulement)."""
import base64, hashlib, hmac, json, os, re, secrets, sqlite3, time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parent.parent
STATIC = {  # liste blanche : aucun autre fichier ne peut être lu
    "/": ("index.html", "text/html"), "/style.css": ("style.css", "text/css"),
    "/app.js": ("app.js", "text/javascript"), "/icon.svg": ("icon.svg", "image/svg+xml"),
    "/manifest.json": ("manifest.json", "application/manifest+json"),
    "/service-worker.js": ("service-worker.js", "text/javascript"),
}
HEADERS = {
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    "Strict-Transport-Security": "max-age=31536000",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
}
SESSION_SECONDS = 7 * 24 * 3600
IMAGE_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}
attempts = {}  # anti force brute : clé -> dates des essais

def db():
    con = sqlite3.connect(os.environ.get("DB_PATH", str(ROOT / "sketchy.db")), timeout=5, isolation_level=None)  # écriture enregistrée avant la réponse
    con.execute("PRAGMA foreign_keys = ON")
    return con

def init_db():
    with closing(db()) as con, con:
        con.executescript("""
        CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, salt BLOB, hash BLOB);
        CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id), expires REAL);
        CREATE TABLE IF NOT EXISTS drawings(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), title TEXT, image TEXT, created REAL);
        CREATE TABLE IF NOT EXISTS likes(user_id INTEGER REFERENCES users(id), drawing_id INTEGER REFERENCES drawings(id) ON DELETE CASCADE,
            PRIMARY KEY(user_id, drawing_id));
        CREATE TABLE IF NOT EXISTS models(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), name TEXT, image TEXT);
        """)

def hash_password(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600_000)

def shared_models():  # les images du dossier public/modeles
    folder = ROOT / "public" / "modeles"
    return {f.name: f for f in sorted(folder.glob("*")) if f.suffix.lower() in IMAGE_TYPES}

def valid_image(url, prefix, magic):
    if not isinstance(url, str) or not url.startswith(prefix) or len(url) > 1_400_000:
        return False
    try:
        return base64.b64decode(url[len(prefix):], validate=True).startswith(magic)
    except ValueError:
        return False

class Handler(BaseHTTPRequestHandler):
    server_version, sys_version = "Sketchy", ""
    timeout = 15

    def send(self, status, body=b"", kind="application/json", cookie=None):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(status)
        for key, value in HEADERS.items():
            self.send_header(key, value)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        if kind == "application/json":
            self.send_header("Cache-Control", "no-store")
        if cookie is not None:
            token, age = cookie
            secure = "; Secure" if os.environ.get("SECURE") == "1" else ""
            self.send_header("Set-Cookie", f"session={token}; Max-Age={age}; Path=/; HttpOnly; SameSite=Strict{secure}")
        self.end_headers()
        self.wfile.write(body)

    def token_hash(self):
        match = re.search(r"(?:^|; )session=([\w-]+)", self.headers.get("Cookie", ""))
        return hashlib.sha256(match[1].encode()).hexdigest() if match else ""

    def user(self, con):
        return con.execute("SELECT u.id, u.name FROM sessions s JOIN users u ON u.id = s.user_id "
                           "WHERE s.token = ? AND s.expires > ?", (self.token_hash(), time.time())).fetchone()

    def do_GET(self):
        if self.path in STATIC:
            name, kind = STATIC[self.path]
            return self.send(200, (ROOT / "public" / name).read_bytes(), kind)
        if self.path.startswith("/modeles/"):
            file = shared_models().get(unquote(self.path[len("/modeles/"):]))  # liste blanche
            if file:
                return self.send(200, file.read_bytes(), IMAGE_TYPES[file.suffix.lower()])
        with closing(db()) as con:
            user = self.user(con)
            if self.path == "/api/models":
                mine = con.execute("SELECT id, name, image FROM models WHERE user_id = ? ORDER BY id DESC",
                                   (user[0] if user else 0,)).fetchall()
                shared = [{"name": Path(n).stem, "image": "/modeles/" + quote(n)} for n in shared_models()]
                return self.send(200, shared + [{"id": i, "name": n, "image": img} for i, n, img in mine])
            if self.path == "/api/me":
                return self.send(200, {"name": user[1] if user else None})
            path, _, view = self.path.partition("?")
            if path == "/api/drawings":
                               queries = {
                    "": "SELECT d.id, d.title, d.image, u.name, d.user_id = :uid, "
                        "(SELECT COUNT(*) FROM likes l WHERE l.drawing_id = d.id), "
                        "EXISTS(SELECT 1 FROM likes l WHERE l.drawing_id = d.id AND l.user_id = :uid) "
                        "FROM drawings d JOIN users u ON u.id = d.user_id ORDER BY d.id DESC LIMIT 30",
                    "mine": "SELECT d.id, d.title, d.image, u.name, d.user_id = :uid, "
                            "(SELECT COUNT(*) FROM likes l WHERE l.drawing_id = d.id), "
                            "EXISTS(SELECT 1 FROM likes l WHERE l.drawing_id = d.id AND l.user_id = :uid) "
                            "FROM drawings d JOIN users u ON u.id = d.user_id WHERE d.user_id = :uid ORDER BY d.id DESC LIMIT 30",
                    "liked": "SELECT d.id, d.title, d.image, u.name, d.user_id = :uid, "
                             "(SELECT COUNT(*) FROM likes l WHERE l.drawing_id = d.id), "
                             "EXISTS(SELECT 1 FROM likes l WHERE l.drawing_id = d.id AND l.user_id = :uid) "
                             "FROM drawings d JOIN users u ON u.id = d.user_id "
                             "WHERE EXISTS(SELECT 1 FROM likes l WHERE l.drawing_id = d.id AND l.user_id = :uid) "
                             "ORDER BY d.id DESC LIMIT 30",
                }
                sql = queries.get(view)
                if sql is None:
                    return self.send(404, {"error": "Vue inconnue."})
                rows = con.execute(sql, {"uid": uid}).fetchall()
                            keys = ("id", "title", "image", "author", "mine", "likes", "liked")
                return self.send(200, [dict(zip(keys, row)) for row in rows])
        self.send(404, {"error": "Page introuvable."})

    def do_POST(self):
        # Exiger du JSON bloque les formulaires envoyés depuis un autre site (CSRF).
        if self.headers.get("Content-Type") != "application/json":
            return self.send(415, {"error": "JSON attendu."})
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 1_500_000:
                return self.send(413, {"error": "Requête vide ou trop grande."})
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError
        except ValueError:
            return self.send(400, {"error": "Requête illisible."})
        with closing(db()) as con, con:
            if self.path in ("/api/register", "/api/login"):
                return self.authenticate(con, data)
            if self.path == "/api/logout":
                con.execute("DELETE FROM sessions WHERE token = ?", (self.token_hash(),))
                return self.send(200, {}, cookie=("", 0))
            user = self.user(con)
            if not user:
                return self.send(401, {"error": "Connecte-toi d'abord."})
            if self.path == "/api/drawings":
                title = str(data.get("title", "")).strip()[:60]
                if not title or not valid_image(data.get("image"), "data:image/png;base64,", b"\x89PNG"):
                    return self.send(400, {"error": "Titre ou dessin invalide."})
                con.execute("INSERT INTO drawings(user_id, title, image, created) VALUES(?,?,?,?)",
                            (user[0], title, data["image"], time.time()))
                return self.send(201, {})
            if self.path == "/api/models":
                name = str(data.get("name", "")).strip()[:40]
                if not name or not valid_image(data.get("image"), "data:image/jpeg;base64,", b"\xff\xd8\xff"):
                    return self.send(400, {"error": "Image invalide ou trop lourde."})
                if con.execute("SELECT COUNT(*) FROM models WHERE user_id = ?", (user[0],)).fetchone()[0] >= 20:
                    return self.send(400, {"error": "Limite de 20 images atteinte."})
                con.execute("INSERT INTO models(user_id, name, image) VALUES(?,?,?)", (user[0], name, data["image"]))
                return self.send(201, {})
            if self.path == "/api/models/delete":
                done = con.execute("DELETE FROM models WHERE id = ? AND user_id = ?",
                                   (str(data.get("id")), user[0])).rowcount
                return self.send(200 if done else 404, {})
            if self.path == "/api/like":
                target = str(data.get("id"))
                if not con.execute("SELECT 1 FROM drawings WHERE id = ?", (target,)).fetchone():
                    return self.send(404, {"error": "Dessin introuvable."})
                if not con.execute("DELETE FROM likes WHERE user_id = ? AND drawing_id = ?", (user[0], target)).rowcount:
                    con.execute("INSERT INTO likes VALUES(?,?)", (user[0], target))
                return self.send(200, {})
            if self.path == "/api/delete":
                done = con.execute("DELETE FROM drawings WHERE id = ? AND user_id = ?",
                                   (str(data.get("id")), user[0])).rowcount
                return self.send(200 if done else 404, {})
        self.send(404, {"error": "Action inconnue."})

    def authenticate(self, con, data):
        name, password = str(data.get("name", "")), str(data.get("password", ""))
        if not re.fullmatch(r"[A-Za-z0-9_]{3,20}", name) or not 8 <= len(password) <= 100:
            return self.send(400, {"error": "Pseudo : 3 à 20 lettres ou chiffres. Mot de passe : 8 caractères minimum."})
        key = (self.client_address[0], name.lower())
        recent = [t for t in attempts.get(key, []) if t > time.time() - 300]
        if len(recent) >= 5:
            return self.send(429, {"error": "Trop d'essais. Réessaie dans 5 minutes."})
        attempts[key] = recent + [time.time()]
        if self.path == "/api/register":
            salt = secrets.token_bytes(16)
            try:
                con.execute("INSERT INTO users(name, salt, hash) VALUES(?,?,?)", (name, salt, hash_password(password, salt)))
            except sqlite3.IntegrityError:
                return self.send(409, {"error": "Ce pseudo est déjà pris."})
        row = con.execute("SELECT id, salt, hash FROM users WHERE name = ?", (name,)).fetchone()
        if not row or not hmac.compare_digest(row[2], hash_password(password, row[1])):
            return self.send(401, {"error": "Pseudo ou mot de passe incorrect."})
        token = secrets.token_urlsafe(32)
        con.execute("INSERT INTO sessions VALUES(?,?,?)",
                    (hashlib.sha256(token.encode()).hexdigest(), row[0], time.time() + SESSION_SECONDS))
        self.send(200, {"name": name}, cookie=(token, SESSION_SECONDS))

if __name__ == "__main__":
    init_db()
    host, port = os.environ.get("HOST", "127.0.0.1"), int(os.environ.get("PORT", 8000))
    print(f"Sketchy tourne sur http://{host}:{port}", flush=True)
    ThreadingHTTPServer((host, port), Handler).serve_forever()
