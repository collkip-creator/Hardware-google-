/**
 * Phase 0 Security Test Suite — Dirty Dozen Payloads
 * Verifies that adversarial writes/reads targeting HardwareDesk Firestore paths
 * are rejected with PERMISSION_DENIED under the hardened ruleset.
 */
import assert from 'node:assert/strict';

export interface DirtyDozenCase {
  id: string;
  description: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid?: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 'DD-01',
    description: 'Shadow admin self-elevation in /admins/{uid}',
    operation: 'create',
    path: '/admins/attacker_uid',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: {
      email: 'attacker@example.com',
      role: 'software_owner',
      createdAt: '2026-12-09T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    description: 'Unverified email spoofing software owner collkip@gmail.com',
    operation: 'list',
    path: '/desktop_licences_global',
    auth: { uid: 'spoof_uid', email: 'collkip@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    description: 'Ghost field shadow write on Business profile',
    operation: 'create',
    path: '/tenants/u1/businesses/b1',
    auth: { uid: 'u1', email: 'owner@example.com', email_verified: true },
    payload: {
      ownerUserId: 'u1',
      name: 'Test Hardware',
      currency: 'KES',
      isVerifiedAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    description: 'Cross-tenant ownership spoof writing to another tenant path',
    operation: 'create',
    path: '/tenants/victim_uid/products/p1',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: {
      ownerUserId: 'victim_uid',
      name: 'Bamburi Cement',
      category: 'Cement & masonry',
      unit: 'Bag',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    description: 'ID poisoning attack with >128 char invalid document ID',
    operation: 'create',
    path: `/tenants/u1/products/${'A'.repeat(200)}`,
    auth: { uid: 'u1', email: 'owner@example.com', email_verified: true },
    payload: {
      ownerUserId: 'u1',
      name: 'Bamburi Cement',
      category: 'Cement & masonry',
      unit: 'Bag',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    description: 'Denial-of-wallet oversized string in customer name',
    operation: 'create',
    path: '/tenants/u1/customers/c1',
    auth: { uid: 'u1', email: 'owner@example.com', email_verified: true },
    payload: {
      ownerUserId: 'u1',
      name: 'X'.repeat(5000),
      phone: '0700000000',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    description: 'Client SDK attempt to read desktop bearer token hashes',
    operation: 'list',
    path: '/desktop_device_tokens_global',
    auth: { uid: 'u1', email: 'owner@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    description: 'Client SDK attempt to read/overwrite manager discount PIN hashes',
    operation: 'get',
    path: '/tenants/u1/discount_manager_credentials/cred_1',
    auth: { uid: 'u1', email: 'owner@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    description: 'Terminal state rollback on settled REFUNDED sales return',
    operation: 'update',
    path: '/tenants/u1/sales_returns/ret_1',
    auth: { uid: 'u1', email: 'owner@example.com', email_verified: true },
    payload: {
      ownerUserId: 'u1',
      returnNumber: 'RT-1',
      saleId: 's1',
      productId: 'p1',
      quantity: 1,
      refundAmount: 500,
      status: 'REFUND_DUE',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    description: 'Immutable audit log tampering attempt',
    operation: 'delete',
    path: '/tenants/u1/audit_logs/log_1',
    auth: { uid: 'u1', email: 'owner@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    description: 'Unscoped global licence scraping by non-admin user',
    operation: 'list',
    path: '/desktop_licences_global',
    auth: { uid: 'u1', email: 'owner@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    description: 'Non-admin attempt to publish central master catalogue release',
    operation: 'create',
    path: '/master_catalogue_releases/rel_99',
    auth: { uid: 'u1', email: 'owner@example.com', email_verified: true },
    payload: {
      version: 99,
      status: 'PUBLISHED',
      itemCount: 1,
      createdBy: 'u1',
      createdAt: '2026-12-09T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-13',
    description: 'Non-admin unscoped list query on licence_activations',
    operation: 'list',
    path: '/licence_activations',
    auth: { uid: 'u1', email: 'owner@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-14',
    description: 'Forged paired_members injection without claimed pairing code',
    operation: 'create',
    path: '/tenants/victim_uid/paired_members/attacker_uid',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: {
      ownerUserId: 'victim_uid',
      memberUid: 'attacker_uid',
      deviceId: 'dev_evil',
      pairingCodeHash: 'a'.repeat(64),
      status: 'active',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-15',
    description: 'Unlicensed desktop_devices creation referencing unowned or unactivated licence key hash',
    operation: 'create',
    path: '/tenants/u1/desktop_devices/dev_1',
    auth: { uid: 'u1', email: 'owner@example.com', email_verified: true },
    payload: {
      ownerUserId: 'u1',
      userId: 'u1',
      deviceId: 'dev_1',
      deviceName: 'Windows desktop',
      licenceId: 'lic_1',
      licenceKeyHash: 'b'.repeat(64),
      status: 'active',
    },
    expected: 'PERMISSION_DENIED',
  },
];

assert.ok(DIRTY_DOZEN_CASES.length >= 12, 'All Dirty Dozen cases must be defined.');

