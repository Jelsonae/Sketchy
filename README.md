# Sketchy

Sketchy est une application web de dessin en français. Elle fonctionne dans le navigateur et utilise un serveur Python léger, sans dépendance Python externe.

## Fonctionnalités

- Atelier de dessin sur canvas HTML5.
- Stylo, crayon, plume, feutre, aérographe, remplissage, gommes et formes.
- Deux calques, symétrie, annuler et rétablir.
- Feuilles blanches, lignées, quadrillées, à points, isométriques, manga, kraft, anciennes, aquarelle et noires.
- Image de référence réglable (opacité, taille et position).
- Export des dessins en PNG.
- Comptes, galerie publique, likes et profil.
- Bibliothèque d'images modèles.
- Interface responsive pour ordinateur et téléphone.
- Coquille de l'application disponible hors ligne après une première visite (les API et les données de compte ne sont pas mises en cache).

## Technologies

| Technologie | Utilisation |
| --- | --- |
| HTML5 | Structure de l'interface |
| CSS3 | Mise en page, couleurs et adaptation mobile |
| JavaScript | Outils de dessin, canvas, interactions et appels API |
| Python 3 | Serveur HTTP et API JSON |
| SQLite | Comptes, sessions, dessins, likes et modèles |
| GitHub Actions | Exécution automatique des tests |

Sketchy utilise du **JavaScript**, pas Java. Les fichiers `.js` sont exécutés dans le navigateur.

## Lancer en local

Prérequis : Python 3.10 ou plus récent.

```bash
python src/main.py
```

Puis ouvrir http://127.0.0.1:8000.

Pour écouter sur le réseau local :

**Linux / macOS**
```bash
HOST=0.0.0.0 python3 src/main.py
```

**Windows PowerShell**
```powershell
$env:HOST="0.0.0.0"
python src/main.py
```

Ouvrir ensuite `http://IP-DE-TON-PC:8000` sur l'autre appareil connecté au même réseau.

## Tests

```bash
python -m unittest discover -s tests -v
```

GitHub Actions exécute aussi les tests automatiquement à chaque push et pull request.

## Structure du projet

```text
sketchy/
├── .github/
│   └── workflows/
│       └── tests.yml
├── public/
│   ├── index.html
│   ├── style.css
│   ├── app.js
│   ├── service-worker.js
│   ├── manifest.json
│   ├── icon.svg
│   └── modeles/
├── src/
│   └── main.py
├── tests/
│   └── test_app.py
├── app.yaml
├── wasmer.toml
├── requirements.txt
├── Procfile
├── .gitignore
├── .editorconfig
├── LICENSE
└── README.md
```

## Publier sur GitHub

1. Créer un dépôt vide sur GitHub, par exemple `sketchy`.
2. Ouvrir un terminal dans le dossier du projet.
3. Exécuter les commandes suivantes (remplacer l'URL par celle de ton dépôt).

```bash
git init
git add .
git commit -m "Initial commit: Sketchy drawing app"
git branch -M main
git remote add origin https://github.com/TON-PSEUDO/sketchy.git
git push -u origin main
```

Ne publie jamais de mot de passe, de jeton GitHub ou de fichier `.env`.

## Déployer sur Wasmer

Le projet contient `wasmer.toml`, `app.yaml`, un `requirements.txt` (pour que le détecteur Python reconnaisse le projet) et un `Procfile` (qui indique la commande de démarrage du serveur).

Pour l'import Git depuis le tableau de bord Wasmer, reconnecte le dépôt après avoir envoyé ces fichiers sur GitHub. Anybuild devrait alors reconnaître le projet comme une application Python et utiliser la commande `web` du `Procfile` : `python src/main.py`.

Le déploiement réel doit encore être vérifié dans les journaux Wasmer ; la détection du langage ne garantit pas à elle seule que toutes les fonctionnalités serveur et le stockage SQLite fonctionneront en production.

1. Installer Wasmer CLI et se connecter :

```bash
wasmer login
```

2. Dans `app.yaml`, renseigner ton identifiant Wasmer dans le champ `owner` si Wasmer le demande.
3. Depuis le dossier qui contient `wasmer.toml`, lancer :

```bash
wasmer deploy
```

Vérifie les messages de la CLI : les options de déploiement et les exigences de compte peuvent évoluer.

### Persistance des données

La configuration actuelle place SQLite dans `/tmp/sketchy.db` sur Wasmer. Ce stockage peut être temporaire et les comptes/dessins peuvent disparaître après un redémarrage ou un redéploiement. Pour un vrai usage durable, connecter un stockage persistant compatible et configurer `DB_PATH` vers ce stockage.

## Sécurité et limites

- Les mots de passe sont hachés avec PBKDF2-HMAC-SHA256 et un sel individuel.
- Les sessions utilisent un cookie `HttpOnly` et `SameSite=Strict`.
- Les requêtes SQL utilisent des paramètres.
- Le serveur limite la taille des requêtes et les tentatives de connexion.
- Le serveur ne sert qu'une liste définie de fichiers statiques.
- Les données de l'application ne sont pas mises en cache par le service worker.
- Avant une mise en production réelle, faire une revue de sécurité, configurer un stockage persistant et vérifier les paramètres HTTPS de l'hébergeur.

## Licence

Projet distribué sous licence MIT. Voir `LICENSE`.
