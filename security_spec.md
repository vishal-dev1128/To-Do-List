# Security Specification — Vela Sync Spaces

## 1. Security Model (Zero-Login Capability Key)
Vela requires zero sign-up or login. Cross-device cloud sync uses a cryptographically random capability key (`spaceId`) matching `^vela_[a-zA-Z0-9_-]{24,48}$` (minimum 144 bits of entropy).

- **No Enumeration**: `allow list` on `/syncSpaces` is strictly `false`.
- **No PII**: No emails, phone numbers, names, addresses, or auth tokens are stored in Firestore.
- **Master Gate**: All operations on `/tasks` and `/categories` verify the parent `syncSpace` exists (`exists(...)`) and validate `spaceId`.
- **Schema & Size Hardening**: Every write passes `isValidSyncSpace`, `isValidTask`, or `isValidCategory` with strict `hasAll`, `hasOnly`, `affectedKeys().hasOnly(...)`, enum validation, string length limits, bounded subtask lists (`<= 50`), and server-time (`request.time`) enforcement.

## 2. Data Invariants
1. `spaceId` must match `^vela_[a-zA-Z0-9_-]{24,48}$` and match the document path.
2. `taskId` and `categoryId` must match `^[a-zA-Z0-9_-]{1,64}$` and match the document `id`.
3. `createdAt` is immutable and must equal `request.time` on creation.
4. `updatedAt` must equal `request.time` on every create and update.
5. `subtasks` array is strictly capped at 50 items and validated for map structure when non-empty.
6. Tasks and categories cannot be orphaned without an existing parent `syncSpace`.

## 3. Dirty Dozen Adversarial Payloads
1. Listing `/syncSpaces` collection to scrape other users' workspaces -> `PERMISSION_DENIED`.
2. Creating a space with a short guessable ID (`vela_123`) -> `PERMISSION_DENIED`.
3. Creating a space with extra shadow field (`isAdmin: true`) -> `PERMISSION_DENIED`.
4. Updating a task with a shadow field (`role: "owner"`) -> `PERMISSION_DENIED`.
5. Creating a task with a 10,000-character title -> `PERMISSION_DENIED`.
6. Creating a task with invalid priority enum (`"critical"`) -> `PERMISSION_DENIED`.
7. Creating a task with spoofed client `createdAt` timestamp -> `PERMISSION_DENIED`.
8. Mutating `createdAt` on an existing task -> `PERMISSION_DENIED`.
9. Injecting a 1.5KB malformed `taskId` -> `PERMISSION_DENIED`.
10. Creating a task under a non-existent `spaceId` -> `PERMISSION_DENIED`.
11. Passing 100 subtasks to cause payload exhaustion -> `PERMISSION_DENIED`.
12. Passing an invalid hex color string (`"red; drop"`) on a category -> `PERMISSION_DENIED`.
