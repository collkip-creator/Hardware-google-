# Security Specification — Hardware Retail Management System

## 1. Data Invariants

1. **Tenant Isolation**: Every tenant subcollection document under `/tenants/{tenantId}/...` must carry `ownerUserId` matching the tenant (`ownerUserId.lower() == tenantId`) with `email_verified == true`. Web portal collections require `isTenantOwner(tenantId)`; desktop sync/device subcollections also permit verified `paired_members/{uid}` authorized via an atomic claimed pairing.
2. **Global Credential & Licensing Integrity**: `desktop_licences_global` (which holds customer contact PII and pricing) is readable and writable only by the verified software-owner administrator (`collkip@gmail.com` with `email_verified == true`) or `/admins/{uid}` marker. `licence_activations/{keyHash}` is a non-PII split lookup collection keyed by 64-hex SHA-256 of the licence key; non-admin verified users may only `get` a key hash they know when `status == 'issued'` or `businessUserId == request.auth.uid`, and may never `list` other businesses' licences. `desktop_pairings_global` enforces `expiresAtTs > request.time` on claims and allows creators to list only their own pairings.
3. **Immutable Audit & Ledger Trails**: `audit_logs`, `stock_movements`, `journal_entries`, `expenses`, `cashbook_entries`, `sales`, and `discount_approval_attempts` are append-only (`create` only for the verified tenant owner; `update` and `delete` strictly denied).
4. **Terminal State Locking**: `pos_shifts` cannot be updated once `status == 'CLOSED'`, and `sales_returns` cannot revert once `status == 'REFUNDED'`.
5. **Strict Schema & Volumetric Guards**: Every string property enforces `<= maxLength` bounds, document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), timestamps enforce `request.time`, and shadow/ghost fields are blocked with `keys().hasAll(...)` and `keys().hasOnly(...)`.
6. **PII Isolation**: Business, supplier, customer, staff, and licence contact emails/phones/KRA PINs are restricted to the verified tenant owner or admin, never readable via blanket `isSignedIn()` rules.

---

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Shadow Admin Self-Elevation (`/admins/{uid}`)**:
   `{ "email": "attacker@example.com", "role": "software_owner", "createdAt": "2026-12-09T00:00:00Z" }`
   -> Must fail with `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof (`/desktop_licences_global/lic_1`)**:
   Token claims `{ "email": "collkip@gmail.com", "email_verified": false }` attempting `get` or `create`.
   -> Must fail with `PERMISSION_DENIED`.
3. **Ghost Field Shadow Write (`/tenants/u1/businesses/b1`)**:
   `{ "ownerUserId": "u1", "name": "Test Hardware", "currency": "KES", "isVerifiedAdmin": true }`
   -> Must fail `hasOnly(...)` schema check with `PERMISSION_DENIED`.
4. **Cross-Tenant Ownership Spoof (`/tenants/victim_uid/products/p1`)**:
   Authenticated as `attacker_uid`, writing `{ "ownerUserId": "victim_uid", "name": "Cement", "category": "Cement & masonry", "unit": "Bag" }`.
   -> Must fail `ownerUserId == request.auth.uid` and `isTenantOwner(tenantId)` with `PERMISSION_DENIED`.
5. **1.5KB ID Poisoning Attack (`/tenants/u1/products/<1500_chars>`)**:
   Document ID exceeds 128 chars or contains `/../` characters.
   -> Must fail `isValidId(productId)` with `PERMISSION_DENIED`.
6. **Denial-of-Wallet Oversized String (`/tenants/u1/customers/c1`)**:
   `{ "ownerUserId": "u1", "name": "<10000_char_string>", "phone": "0700000000" }`
   -> Must fail `.size() <= 160` check with `PERMISSION_DENIED`.
7. **Token Theft Attempt (`/desktop_device_tokens_global/tok_1`)**:
   Any signed-in non-server client attempting `get` or `list`.
   -> Must fail with `PERMISSION_DENIED`.
8. **Manager Discount PIN Theft (`/tenants/u1/discount_manager_credentials/cred_1`)**:
   Any signed-in client attempting `get` or `update` to extract/overwrite `pinHash` & `salt`.
   -> Must fail with `PERMISSION_DENIED`.
9. **Terminal State Bypass on Return (`/tenants/u1/sales_returns/ret_1`)**:
   Client attempting to `update` an already `REFUNDED` return back to `REFUND_DUE`.
   -> Must fail terminal-state lock with `PERMISSION_DENIED`.
10. **Immutable Audit Log Tampering (`/tenants/u1/audit_logs/log_1`)**:
    Tenant owner attempting `update` or `delete` on `audit_logs`.
    -> Must fail with `PERMISSION_DENIED`.
11. **Unscoped List Query Scraping (`/desktop_licences_global`)**:
    Non-admin signed-in user issuing `list` query on `desktop_licences_global`.
    -> Must fail with `PERMISSION_DENIED`.
12. **Master Catalogue Poisoning (`/master_catalogue_releases/rel_99`)**:
    Regular authenticated user attempting to publish a fake `PUBLISHED` catalogue release.
    -> Must fail `isAdmin()` check with `PERMISSION_DENIED`.
13. **Unscoped Licence Activation Scraping (`/licence_activations`)**:
    Non-admin user listing all `licence_activations` documents without scoping to `businessUserId == uid`.
    -> Must fail `allow list` check with `PERMISSION_DENIED`.
14. **Forged Paired Member Injection (`/tenants/victim_uid/paired_members/attacker_uid`)**:
    Attacker creating a `paired_members` document without a claimed pairing in `desktop_pairings_global`.
    -> Must fail `get(...)`/`getAfter(...)` Master Gate check with `PERMISSION_DENIED`.
15. **Unlicensed Desktop Device Registration (`/tenants/u1/desktop_devices/dev_1`)**:
    Verified user attempting to create a `desktop_devices` record referencing an inactive, unowned, or non-existent `licence_activations` hash.
    -> Must fail `get(...)`/`getAfter(...)` licence ownership check with `PERMISSION_DENIED`.

