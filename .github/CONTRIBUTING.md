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

On 32-bit ARM, ppc64le or Linux with glibc older than 2.34, install the [build tools](https://kener.ing/docs/v4/setup/deployment#nodejs-deployment-without-docker) first. `npm ci` builds the SQLite driver when needed. To build it manually, run `npm run build:sqlite`.

1. Install dependencies:
   ```bash
   npm ci
   ```
2. Create a `.env` file in the root of the project and add the following:
   ```bash
   cp .env-min.example .env
   ```
2. Start the development server:
   ```bash
   npm run dev
   ```
3. Open [http://localhost:3000](http://localhost:3000) in your browser.

When updating dependencies, keep `"gypfile": false` on `node_modules/better-sqlite3` in `package-lock.json`.
[`npm install` drops this field](https://github.com/npm/cli/issues/9837) when it rewrites the lockfile.
The npm version bundled with Node.js 24.14.0 needs it to skip the implicit `node-gyp` step so Kener can check the bundled binary first.

## Documentation

The documentation is available in the `docs` folder. You can view it by going to [http://localhost:3000/docs/home](http://localhost:3000/docs/home) in your browser.

## Where to Start

1. Check out the [roadmap items](https://github.com/users/rajnandan1/projects/4)
2. Add language support by following the [i18n guide](https://kener.ing/docs/v4/internationalization)