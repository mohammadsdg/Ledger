<div align="center">

<img src="server/web/public/favicon.svg" width="48" height="48" alt="Ledger" />

# Ledger

A quiet place for your tasks. On your server.

[Install](#install) · [Features](#features) · [Tradeoffs](#tradeoffs) · [Development](#development)

</div>

Ledger is a self-hosted task manager for your browser, phone, and terminal. It brings daily planning, personal lists, a Persian calendar, and quick task capture into one place. You run the app and its database on a server you control.

<picture>
  <source media="(max-width: 640px)" srcset="docs/images/ledger-mobile.png" />
  <img src="docs/images/ledger-desktop.png" alt="Ledger desktop: My Day, personal lists, and editable task steps in a calm dark interface" width="100%" />
</picture>

*Actual app screenshots with sample tasks.*

## Why Ledger?

A task list should help you get something done, then get out of the way. Tasks often end up scattered between phone notes, browser tabs, and the terminal. Ledger gives them one home, with a small daily view so the whole backlog does not have to follow you around.

- **Start with today.** Put a few tasks in My Day and keep the rest in their lists. Important tasks stay first.
- **Capture where you work.** Add a task from your browser, your phone, or the command line. They connect to the same server.
- **Plan in the calendar you use.** Jalali dates are built into the web interface, with due dates, reminders, and repeats.
- **Keep control of the data.** Your database lives on your server. You choose where it runs and how it is backed up.
- **Keep the interface quiet.** Search opens when you ask for it. Drag tasks and steps into place. List actions stay out of the way until you need them.

## Tradeoffs

Ledger trades the convenience of a managed service for control over your own setup.

| What you gain | What you take on |
| --- | --- |
| Your own task database | A server to maintain, update, and back up |
| One shared personal workspace | One sign-in password; no separate user accounts or team permissions |
| Offline task edits after an initial sync | Browser storage is local to each device; clearing it can remove unsynced work |
| Reminders across supported browsers | Web Push needs internet, a running server, and browser permission; delivery depends on the device |
| Access from several clients | Concurrent edits use timestamps; this is not a collaborative document editor |

HTTPS setup is separate from the installer. The database is not end-to-end encrypted. List backgrounds are stored on the device where you upload them, and the native Android client is still a preview with fewer features than the web app.

## Install

On an Ubuntu or Debian server with systemd, open an SSH terminal and run:

```bash
curl -fsSL https://raw.githubusercontent.com/mohammadsdg/Ledger/main/deploy.sh | sudo bash -s -- install
```

**Accept the database defaults, choose a password, and let the installer finish.** It downloads Ledger to `/opt/ledger`, installs Node.js 22 and MySQL/MariaDB, creates a restricted database account, applies the schema, installs the locked dependencies, builds the web app, and starts a systemd service. You do not need to clone the repo or install npm packages by hand.

The service listens on port **4000**. Point your HTTPS reverse proxy at `http://127.0.0.1:4000`, open your domain, and sign in with the password you chose. HTTPS is needed for remote sign-in with the production cookies, PWA installation, and Web Push. The installer does not configure a domain or issue a certificate; a [reverse proxy example](#https-and-service-details) is below.

If your SSH session is already root, omit `sudo`. The download command needs `curl` on the server. Automatic prerequisite installation supports Ubuntu and Debian; other systems need Node.js 20.19+, MySQL/MariaDB, Git, curl, and a compatible service setup installed manually.

### Update

For the default installation:

```bash
sudo bash /opt/ledger/deploy.sh update
```

The updater pulls the latest checkout, loads its current deployment instructions, applies database upgrades, installs dependencies **including the build tools**, builds the app, and restarts the existing service. It preserves `server/.env` and supports existing PM2 processes named `ledger` or `Ledger` as well as the systemd service. App restarts serve the existing build instead of compiling it again.

For a checkout elsewhere, run the script from that checkout, for example:

```bash
sudo bash /home/root/Ledger/deploy.sh update
```

### Keep the maintenance menu nearby

```bash
sudo bash /opt/ledger/deploy.sh menu
```

| Action | What it does |
| --- | --- |
| Install | Set up Ledger and start the service |
| Update | Pull, migrate, install dependencies, build, and restart |
| Status / health | Check the process and database connection |
| Restart / stop | Control the running app |
| Logs | Show recent service logs |
| Backup | Save a timestamped database dump in `backups/` |
| Schema upgrade | Apply database changes without rebuilding |
| Remove service | Remove the systemd service while keeping files and data |

## Features

| For planning | For doing the work |
| --- | --- |
| My Day, Important, Planned, and custom lists | Editable steps, notes, and completion |
| Jalali calendar with date-based task capture | Due dates, reminders, and repeating tasks |
| Important tasks first; new tasks at the top | Drag-and-drop task and step ordering |
| Search when you need it | Offline edits with sync when connected again |
| Installable web app on supported devices | A CLI for quick capture from the terminal |

## On your phone

Open your HTTPS Ledger address in the browser, then choose **Install app** or **Add to Home Screen**. The web app uses the same tasks as the desktop view.

<p align="center">
  <img src="docs/images/ledger-mobile.png" alt="Ledger on mobile with My Day tasks and a bottom-right Add button" width="280" />
</p>

The plus button opens task entry. Swipe right across a list to open navigation. Touch and hold task text before dragging it, or use the grip beside a step. Touch and hold a list name to rename or delete it.

Enable notifications in Ledger and allow them in the browser to receive Web Push reminders. A fully offline phone cannot receive a push notification until it reconnects. Ledger creates its VAPID keys automatically; the server needs to remain running to send reminders.

A separate [native Android client](mobile/README.md) is available as a preview. It connects to the same HTTPS server and supports offline tasks and local reminders, but does not yet include the web app's full calendar, list management, and repeat features. See the [Android build workflow](https://github.com/mohammadsdg/Ledger/actions/workflows/android-apk.yml) for builds.

## From the terminal

The [CLI](cli/README.md) keeps a local cache and syncs with the same API:

```bash
cd cli
npm link
export TODO_API_URL=https://tasks.example.com/api
export TODO_PASSWORD='your-ledger-password'

todo add "Read one chapter" -today
todo list all
todo done 1
todo push
```

The cache lives at `~/.todo-cli/cache.json`. `todo push` and `todo fetch` perform a two-way sync.

## How it works

```text
Browser / installed web app ── authenticated API ── Node.js ── MySQL/MariaDB
          │                                            │
          └── local cache + queued offline edits       └── Web Push

CLI ── local cache ── same API
```

The web interface uses React, Material UI, and Vite. Express serves the built app and the authenticated API. MySQL/MariaDB stores task data; browser edits are cached locally and queued while offline. Online clients periodically refresh from the server.

## HTTPS and service details

A basic Nginx reverse proxy configuration is:

```nginx
server {
    listen 80;
    server_name tasks.example.com;

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Add a TLS certificate and HTTPS listener for your domain before using the remote app. Keep `NODE_ENV=production` so session cookies use the `Secure` flag. To supply your own push credentials, set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` in `server/.env`.

For a systemd installation:

```bash
sudo systemctl status ledger
sudo journalctl -u ledger -n 100 --no-pager
curl --fail http://127.0.0.1:4000/healthz
```

For an existing PM2 installation, use its process name, for example `pm2 logs Ledger` or `pm2 restart Ledger --update-env`.

## Development

Install Node.js 20.19+ and MySQL 8+ or compatible MariaDB, then:

```bash
git clone https://github.com/mohammadsdg/Ledger.git
cd Ledger
mysql -u root -p < schema.sql
cd server
npm ci --include=dev
cp .env.example .env
```

Edit `.env` with your database connection, sign-in password, and a separate session secret. For local HTTP development, use `NODE_ENV=development`. Then build and start the app:

```bash
npm run build
npm start
```

Open `http://localhost:4000`. `npm start` serves the existing build. For live UI edits, keep the API running and run `npm run dev` in a second terminal; Vite forwards API calls to port 4000.

### Checks

```bash
npm run check
npx playwright install chromium
npm run test:browser
```

The browser checks use sample data and a fixture API. They exercise desktop and touch interactions without touching your task database. Set `PLAYWRIGHT_EXECUTABLE_PATH` to use an existing Chromium executable. Deployment tests use Bash; on Windows, set `LEDGER_TEST_BASH` to a Bash executable to run them.

For database migration and persistence checks, set `LEDGER_RUN_DATABASE_CHECK=1` and your test server's `DB_HOST`, `DB_PORT`, `DB_USER`, and `DB_PASSWORD`, then run `npm run test:database`. It creates and removes a randomly named database, so the test account needs permission to do that.

```text
Ledger/
├── deploy.sh             Installer and maintenance menu
├── schema.sql            Fresh schema and repeatable upgrades
├── server/               API, web app, and checks
├── cli/                  Terminal client
├── mobile/               Native Android preview
└── docs/images/          App screenshots
```

## License

Ledger is licensed under the [MIT License](LICENSE). Third-party dependencies retain their own licenses.
