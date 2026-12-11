# URL Shortener & Click Analytics API

RESTful URL shortening and real-time click tracking service built with Node.js, TypeScript, Express, and Prisma ORM. Supports custom aliases, cryptographically generated short codes, HTTP 302 redirects, and JWT-protected analytics endpoints.

## Tech Stack
- **Runtime & Language:** Node.js, TypeScript
- **Framework:** Express.js
- **Database & ORM:** SQLite, Prisma ORM (`User` -> `ShortUrl` -> `ClickEvent` relational schema)
- **Security & Utilities:** `bcrypt`, `jsonwebtoken` (JWT), Node.js `crypto` module, URL protocol validation

## Database Schema
- **User** (`1:N` with ShortUrl): Authenticated account owner.
- **ShortUrl** (`1:N` with ClickEvent): Stores `originalUrl`, unique `shortCode`, and optional `title`.
- **ClickEvent**: Tracks individual visits with `clickedAt`, `userAgent`, and `referer`.

## API Endpoints

### Authentication
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/auth/register` | Register a new user account |
| `POST` | `/auth/login` | Authenticate and receive a JWT |

### Link Management & Analytics (Protected)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/urls` | Create a shortened URL (auto-generated or custom alias) |
| `GET` | `/urls` | List user-owned short links with total click counts |
| `GET` | `/urls/:code/stats` | Retrieve total clicks and recent access logs (`userAgent`, `referer`, timestamp) |
| `DELETE` | `/urls/:code` | Delete an owned short link and cascade-delete its click history |

### Public Redirect
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/:code` | Log click metadata and issue an HTTP `302 Found` redirect to `originalUrl` |

## Local Setup

```bash
git clone https://github.com/andreafoggiato/link-analytics-api.git
cd link-analytics-api
npm install
npx prisma migrate dev
npx tsx watch src/index.ts
```
