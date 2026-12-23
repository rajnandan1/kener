# Contributing to Kener

Thank you for considering contributing to our project! Here are some guidelines to help you get started.

---

## How to Contribute

1. Fork the repository and clone it locally.
2. Create a new branch for your feature or bug fix:
   ```bash
   git checkout -b feature/your-feature-name
   ```
3. Make your changes and commit them:
   ```bash
   git commit -m 'Describe your changes'
   ```
4. Push your changes to your fork:
   ```bash
   git push origin feature/your-feature-name
   ```
5. Create a pull request to the `main` branch.


## Development

The tests use SQLite even when you run Kener on PostgreSQL or MySQL. Follow the [SQLite prerequisites](https://kener.ing/docs/v4/setup/deployment#database-driver-prerequisites) for your system, including any compiler settings.

1. Install dependencies in a clean checkout without `.env` or exported credentials.
   ```bash
   npm ci
   ```
2. Run the tests. On first use, install Chromium with `npx playwright install chromium`. If an earlier install skipped SQLite, the first command checks the driver and builds it if needed.
   ```bash
   npm run check:sqlite || npm run build:sqlite
   npm test
   ```
3. Generate a unique `KENER_SECRET_KEY` for a new installation. Configure your development database in `.env` after this step.
   ```bash
   npm run init:env
   ```
4. If you need Redis at the default `redis://localhost:6379`, create the container once. On later runs, restart it with `docker start kener-redis-local`. Then start the development server.
   ```bash
   docker run -d --name kener-redis-local -p 127.0.0.1:6379:6379 redis:7-alpine
   npm run dev
   ```
5. Open [http://localhost:3000](http://localhost:3000) in your browser.

When updating dependencies, keep `"gypfile": false` on `node_modules/better-sqlite3` in `package-lock.json`.
[`npm install` drops this field](https://github.com/npm/cli/issues/9837) when it rewrites the lockfile.
The npm version bundled with Node.js 24.14.0 needs it to skip the implicit `node-gyp` step so Kener can check the bundled binary first.

## Documentation

The documentation is available in the `docs` folder. You can view it by going to [http://localhost:3000/docs/home](http://localhost:3000/docs/home) in your browser.

## Where to Start

1. Check out the [roadmap items](https://github.com/users/rajnandan1/projects/4)
2. Add language support by following the [i18n guide](https://kener.ing/docs/v4/internationalization)