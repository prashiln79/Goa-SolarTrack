# Goa SolarTrack Admin Console

Angular 20 administration portal for managing Goa SolarTrack Cloud Firestore data (`solar/{consumerNumber}`, `/bills`, `/cleanings`, and `admins`), built for GitHub Pages at `https://prashiln79.github.io/Goa-SolarTrack/admin/`.

## Features
- **Firebase Authentication Gate**: Email/Password and Google Sign-In (`AuthService`) with admin verification via Firebase Auth custom claims (`admin: true`), built-in allowlist (`ADMIN_ALLOWED_EMAILS`), or Firestore `admins/{email}` documents.
- **Consumers Overview**: KPI metrics, search/filter consumers, add/edit consumer profiles, and export full JSON backups.
- **Consumer Workspace**: Manage system specs, monthly EDG bills (with energy bank auto-calculation), maintenance/care schedule and logs, CSV exports, and cascade consumer deletion.
- **Cross-Consumer Views**: Inspect all monthly bills (with review flags) and overdue maintenance alerts across systems.

## Local Development
```bash
cd admin
npm install
npm start
```
Open `http://localhost:4200/`.

## Build for GitHub Pages (`docs/admin/`)
```bash
cd admin
npm run build:gh
```
This builds the Angular bundle directly into `../docs/admin/` with `baseHref: "/Goa-SolarTrack/admin/"` and hash routing (`/#/login`, `/#/consumers/...`), preserving the Privacy Policy at `docs/index.html`.

## Firebase Console Setup
1. Open **Firebase Console -> Authentication -> Sign-in method** for project `money-manager-b394e` and enable **Email/Password** and **Google**.
2. Open **Authentication -> Settings -> Authorized domains** and add `prashiln79.github.io`.
3. Create your admin user (`prashiln79@gmail.com`) under **Authentication -> Users** (or sign in with Google using that email).
4. Review `firestore.rules` at the repository root before deploying rules (note: existing unauthenticated mobile clients must be considered before enforcing `request.auth != null` on `solar/`).
