import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { starterCatalogue } from './starterCatalogue';

const SOFTWARE_OWNER_EMAIL = 'collkip@gmail.com';

class ApiError extends Error {
  response: { status: number; data: { error: string } };
  constructor(message: string, status = 400) {
    super(message);
    this.response = { status, data: { error: message } };
  }
}

function tenantIdFor(userId: string): string {
  return userId.trim().toLowerCase();
}

function textField(value: unknown, max = 160): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function normalise(value: unknown, max = 160): string {
  return textField(value, max).toLowerCase().replace(/\s+/g, ' ');
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

function normalizeValue(val: unknown): unknown {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (Array.isArray(val)) {
    return val.map(normalizeValue);
  }
  if (val && typeof val === 'object' && Object.getPrototypeOf(val) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = normalizeValue(v);
    }
    return out;
  }
  return val;
}

function requireCurrentUser() {
  const user = auth.currentUser;
  if (!user) throw new ApiError('Authentication required. Please sign in.', 401);
  if (!user.emailVerified) {
    throw new ApiError('A verified Google email address is required.', 403);
  }
  return user;
}

function isSoftwareOwnerUser(email: string | null | undefined, emailVerified: boolean): boolean {
  return emailVerified && String(email || '').trim().toLowerCase() === SOFTWARE_OWNER_EMAIL;
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (v) => v.toString(16).padStart(2, '0')).join('');
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
}

function hexBytes(value: string): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(value.length / 2);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function discountPinHash(pin: string, saltHex: string, iterations = 310000): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexBytes(saltHex), iterations, hash: 'SHA-256' },
    key,
    256
  );
  return Array.from(new Uint8Array(bits), (v) => v.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

function tenantCollectionPath(userId: string, name: string): string {
  return `tenants/${tenantIdFor(userId)}/${name}`;
}

async function listTenant(userId: string, name: string, max = 500): Promise<any[]> {
  const path = tenantCollectionPath(userId, name);
  try {
    const q = query(collection(db, path), limit(max));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(normalizeValue(d.data()) as Record<string, unknown>),
      id: d.id,
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

async function addTenant(
  userId: string,
  name: string,
  record: Record<string, unknown>,
  explicitId?: string
): Promise<any> {
  const id = explicitId || crypto.randomUUID();
  const path = `${tenantCollectionPath(userId, name)}/${id}`;
  const payload = stripUndefined({
    ...record,
    id,
    ownerUserId: userId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, path), payload);
    return {
      ...(normalizeValue(record) as Record<string, unknown>),
      id,
      ownerUserId: userId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

async function addTenantBatch(
  userId: string,
  name: string,
  records: Array<{ id?: string; data: Record<string, unknown> }>
): Promise<string[]> {
  const colPath = tenantCollectionPath(userId, name);
  const ids: string[] = [];
  const CHUNK = 400;
  try {
    for (let i = 0; i < records.length; i += CHUNK) {
      const slice = records.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const item of slice) {
        const id = item.id || crypto.randomUUID();
        ids.push(id);
        batch.set(
          doc(db, colPath, id),
          stripUndefined({
            ...item.data,
            id,
            ownerUserId: userId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
      await batch.commit();
    }
    return ids;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, colPath);
  }
}

async function updateTenantFields(
  userId: string,
  name: string,
  id: string,
  fields: Record<string, unknown>
): Promise<void> {
  const path = `${tenantCollectionPath(userId, name)}/${id}`;
  try {
    await updateDoc(
      doc(db, path),
      stripUndefined({
        ...fields,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

function starterProductList(userId: string): any[] {
  return starterCatalogue.map((item, index) => ({
    id: `starter_${String(index + 1).padStart(4, '0')}`,
    ...item,
    sku: 'HD-' + String(index + 1).padStart(4, '0'),
    brand: '',
    variant: '',
    barcode: '',
    purchaseUnit: item.unit,
    conversionFactor: 1,
    buyingPrice: 0,
    sellingPrice: 0,
    reorderLevel: 0,
    taxCategory: 'Unconfigured',
    active: true,
    source: 'starter_catalogue',
    ownerUserId: userId,
  }));
}

async function listMergedProducts(userId: string): Promise<any[]> {
  const saved = await listTenant(userId, 'products', 500);
  const byId = new Map<string, any>();
  for (const item of starterProductList(userId)) {
    byId.set(item.id, item);
  }
  for (const item of saved) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values());
}

async function ensureProductDoc(userId: string, productId: string): Promise<any | null> {
  const path = `${tenantCollectionPath(userId, 'products')}/${productId}`;
  try {
    const snap = await getDoc(doc(db, path));
    if (snap.exists()) {
      return { ...(normalizeValue(snap.data()) as Record<string, unknown>), id: snap.id };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
  const starter = starterProductList(userId).find((p) => p.id === productId);
  if (!starter) return null;
  const { id: _id, ownerUserId: _owner, ...rest } = starter;
  return addTenant(userId, 'products', rest, productId);
}

const defaultAccounts = [
  { code: '1000', name: 'Cash on Hand', type: 'ASSET', group: 'Cash & cash equivalents' },
  { code: '1010', name: 'M-Pesa Wallet', type: 'ASSET', group: 'Cash & cash equivalents' },
  { code: '1020', name: 'Bank Account', type: 'ASSET', group: 'Cash & cash equivalents' },
  { code: '1200', name: 'Inventory Asset', type: 'ASSET', group: 'Current assets' },
  { code: '1300', name: 'Accounts Receivable', type: 'ASSET', group: 'Current assets' },
  { code: '2000', name: 'Accounts Payable', type: 'LIABILITY', group: 'Current liabilities' },
  { code: '2010', name: 'Customer Refunds Payable', type: 'LIABILITY', group: 'Current liabilities' },
  { code: '3000', name: 'Owner Capital & Opening Balances', type: 'EQUITY', group: 'Equity' },
  { code: '3100', name: 'Inventory Opening / Adjustment Clearing', type: 'EQUITY', group: 'Equity' },
  { code: '4000', name: 'Sales Revenue', type: 'INCOME', group: 'Operating income' },
  { code: '4010', name: 'Sales Returns & Allowances', type: 'EXPENSE', group: 'Contra revenue' },
  { code: '4200', name: 'Other Business Income', type: 'INCOME', group: 'Other income' },
  { code: '5000', name: 'Cost of Goods Sold', type: 'EXPENSE', group: 'Cost of sales' },
  { code: '5100', name: 'Rent Expense', type: 'EXPENSE', group: 'Operating expenses' },
  { code: '5110', name: 'Utilities Expense', type: 'EXPENSE', group: 'Operating expenses' },
  { code: '5120', name: 'Salaries & Wages', type: 'EXPENSE', group: 'Operating expenses' },
  { code: '5130', name: 'Transport & Delivery', type: 'EXPENSE', group: 'Operating expenses' },
  { code: '5140', name: 'Repairs & Maintenance', type: 'EXPENSE', group: 'Operating expenses' },
  { code: '5150', name: 'Licences & Permits', type: 'EXPENSE', group: 'Operating expenses' },
  { code: '5160', name: 'Marketing & Advertising', type: 'EXPENSE', group: 'Operating expenses' },
  { code: '5190', name: 'General Operating Expenses', type: 'EXPENSE', group: 'Operating expenses' },
];

async function ensureAccountingAccounts(userId: string, persistIfMissing = false): Promise<any[]> {
  const existing = await listTenant(userId, 'accounting_accounts', 100);
  const existingCodes = new Set(existing.map((a: any) => a.code));
  const missing = defaultAccounts.filter((a) => !existingCodes.has(a.code));
  if (!missing.length) return existing;
  if (!persistIfMissing) {
    return [
      ...existing,
      ...missing.map((a) => ({ ...a, id: `acct_${a.code}`, active: true, system: true, ownerUserId: userId })),
    ];
  }
  await addTenantBatch(
    userId,
    'accounting_accounts',
    missing.map((a) => ({
      id: `acct_${a.code}`,
      data: { ...a, active: true, system: true },
    }))
  );
  return listTenant(userId, 'accounting_accounts', 100);
}

function cashAccountCode(method: string): string {
  if (method === 'CASH') return '1000';
  if (method === 'MPESA') return '1010';
  return '1020';
}

async function postJournal(
  userId: string,
  entry: {
    sourceType: string;
    sourceId: string;
    reference: string;
    description: string;
    date?: string;
    lines: Array<{ accountCode: string; debit?: number; credit?: number }>;
  }
) {
  const sourceKey = `${entry.sourceType}:${entry.sourceId}`;
  const existing = await listTenant(userId, 'journal_entries', 500);
  const duplicate = existing.find((j: any) => j.sourceKey === sourceKey);
  if (duplicate) return duplicate;
  const accounts = await ensureAccountingAccounts(userId, true);
  const totalDebit = Math.round(entry.lines.reduce((sum, l) => sum + Number(l.debit || 0), 0) * 100) / 100;
  const totalCredit = Math.round(entry.lines.reduce((sum, l) => sum + Number(l.credit || 0), 0) * 100) / 100;
  if (!entry.lines.length || Math.abs(totalDebit - totalCredit) > 0.01 || totalDebit <= 0) {
    throw new ApiError('Accounting entry rejected: journal debits and credits must balance.', 400);
  }
  const lines = entry.lines.map((line) => {
    const account = accounts.find((a: any) => a.code === line.accountCode && a.active !== false);
    if (!account) throw new ApiError(`Accounting account ${line.accountCode} is not configured.`, 400);
    const debit = Math.round(Number(line.debit || 0) * 100) / 100;
    const credit = Math.round(Number(line.credit || 0) * 100) / 100;
    if (debit < 0 || credit < 0 || (debit > 0 && credit > 0)) {
      throw new ApiError('Accounting journal lines must contain a non-negative debit or credit, not both.', 400);
    }
    return { accountCode: account.code, accountName: account.name, debit, credit };
  });
  return addTenant(userId, 'journal_entries', {
    sourceType: entry.sourceType,
    sourceId: entry.sourceId,
    sourceKey,
    reference: entry.reference,
    description: entry.description,
    date: entry.date ? new Date(entry.date + 'T00:00:00.000Z').toISOString() : new Date().toISOString(),
    status: 'POSTED',
    totalDebit,
    totalCredit,
    lines,
  });
}

function licenceIsUsable(licence: any): boolean {
  return Boolean(
    licence &&
      licence.status === 'active' &&
      (!licence.startsAt || Date.parse(licence.startsAt) <= Date.now()) &&
      (!licence.expiresAt || Date.parse(licence.expiresAt) > Date.now())
  );
}

export async function handleFirestoreApiRequest(
  method: string,
  url: string,
  rawBody?: unknown
): Promise<{ data: any }> {
  const user = requireCurrentUser();
  const userId = user.uid;
  const body = (rawBody || {}) as Record<string, any>;
  const route = `${method.toUpperCase()} ${url.split('?')[0]}`;

  // --- Software Owner Licensing ---
  if (route === 'GET /api/software-owner/summary') {
    if (!isSoftwareOwnerUser(user.email, user.emailVerified)) {
      throw new ApiError('Access is restricted to the Collkip Software Owner administrator.', 403);
    }
    const path = 'desktop_licences_global';
    const actPath = 'licence_activations';
    let items: any[] = [];
    try {
      const [licSnap, actSnap] = await Promise.all([
        getDocs(query(collection(db, path), limit(500))),
        getDocs(query(collection(db, actPath), limit(500))),
      ]);
      const activationByKeyHash = new Map<string, Record<string, any>>();
      for (const d of actSnap.docs) {
        activationByKeyHash.set(d.id, normalizeValue(d.data()) as Record<string, any>);
      }

      // Backfill any legacy desktop_licences_global entries missing from licence_activations
      const missingActivations: Array<{ keyHash: string; payload: Record<string, unknown> }> = [];
      items = licSnap.docs.map((d) => {
        const item = normalizeValue(d.data()) as Record<string, any>;
        const keyHash = typeof item.keyHash === 'string' ? item.keyHash : '';
        const act = keyHash ? activationByKeyHash.get(keyHash) : undefined;
        if (keyHash && /^[a-f0-9]{64}$/.test(keyHash) && !act) {
          missingActivations.push({
            keyHash,
            payload: stripUndefined({
              id: keyHash,
              licenceId: d.id,
              businessName: item.businessName,
              plan: item.plan,
              deviceLimit: Number(item.deviceLimit || 1),
              branchLimit: Number(item.branchLimit || 1),
              startsAt: item.startsAt ?? null,
              expiresAt: item.expiresAt ?? null,
              status: item.status || 'issued',
              businessUserId: item.businessUserId ?? null,
              businessId: item.businessId ?? null,
              primaryDeviceId: item.primaryDeviceId ?? null,
              activatedAt: item.activatedAt ?? null,
              createdBy: item.createdBy || userId,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
          });
        }
        return {
          id: d.id,
          businessName: item.businessName,
          contactName: item.contactName,
          contactEmail: item.contactEmail,
          contactPhone: item.contactPhone,
          plan: act?.plan ?? item.plan,
          status: act?.status ?? item.status,
          price: item.price,
          currency: item.currency,
          startsAt: item.startsAt,
          expiresAt: act?.expiresAt !== undefined ? act.expiresAt : item.expiresAt,
          deviceLimit: act?.deviceLimit ?? item.deviceLimit,
          branchLimit: act?.branchLimit ?? item.branchLimit,
          activatedAt: act?.activatedAt ?? item.activatedAt,
          businessUserId: act?.businessUserId ?? item.businessUserId ?? null,
          primaryDeviceId: act?.primaryDeviceId ?? item.primaryDeviceId ?? null,
          createdAt: item.createdAt,
        };
      });

      if (missingActivations.length > 0) {
        try {
          const batch = writeBatch(db);
          for (const m of missingActivations.slice(0, 400)) {
            batch.set(doc(db, actPath, m.keyHash), m.payload);
          }
          await batch.commit();
        } catch {
          // Do not block software-owner summary view if legacy backfill is skipped
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
    return {
      data: {
        items,
        total: items.length,
        active: items.filter((x) => licenceIsUsable(x)).length,
        suspended: items.filter((x) => x.status === 'suspended').length,
      },
    };
  }

  if (route === 'POST /api/software-owner/licences') {
    if (!isSoftwareOwnerUser(user.email, user.emailVerified)) {
      throw new ApiError('Access is restricted to the Collkip Software Owner administrator.', 403);
    }
    const businessName = textField(body.businessName, 160);
    const contactName = textField(body.contactName, 120);
    const contactEmail = textField(body.contactEmail, 160).toLowerCase();
    const contactPhone = textField(body.contactPhone, 50);
    const plan = ['monthly', 'annual', 'lifetime'].includes(body.plan) ? body.plan : '';
    const price = Number(body.price || 0);
    const deviceLimit = Math.floor(Number(body.deviceLimit || 1));
    const branchLimit = Math.floor(Number(body.branchLimit || 1));
    if (
      !businessName ||
      !contactName ||
      !plan ||
      !Number.isFinite(price) ||
      price < 0 ||
      deviceLimit < 1 ||
      deviceLimit > 100 ||
      branchLimit < 1 ||
      branchLimit > 100
    ) {
      throw new ApiError(
        'Enter a business, contact, valid plan, non-negative price, and device/branch limits between 1 and 100.',
        400
      );
    }
    const now = new Date();
    const startsAt = body.startsAt ? new Date(String(body.startsAt)).toISOString() : now.toISOString();
    const expiresAt = body.expiresAt
      ? new Date(String(body.expiresAt)).toISOString()
      : plan === 'monthly'
        ? new Date(now.getTime() + 30 * 86400000).toISOString()
        : plan === 'annual'
          ? new Date(now.getTime() + 365 * 86400000).toISOString()
          : null;
    if (expiresAt && (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.parse(startsAt))) {
      throw new ApiError('The expiry date must be after the start date.', 400);
    }
    const key = 'HRMS-' + randomHex(16).toUpperCase().match(/.{1,4}/g)!.join('-');
    const keyHash = await sha256(key);
    const id = crypto.randomUUID();
    const path = `desktop_licences_global/${id}`;
    const actPath = `licence_activations/${keyHash}`;
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, path), {
        id,
        businessName,
        contactName,
        contactEmail,
        contactPhone,
        plan,
        price,
        currency: textField(body.currency, 8) || 'KES',
        deviceLimit,
        branchLimit,
        startsAt,
        expiresAt,
        status: 'issued',
        keyHash,
        businessUserId: null,
        businessId: null,
        activatedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: userId,
      });
      batch.set(doc(db, actPath), {
        id: keyHash,
        licenceId: id,
        businessName,
        plan,
        deviceLimit,
        branchLimit,
        startsAt,
        expiresAt,
        status: 'issued',
        businessUserId: null,
        businessId: null,
        primaryDeviceId: null,
        activatedAt: null,
        createdBy: userId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
    return {
      data: {
        id,
        licenceKey: key,
        businessName,
        plan,
        status: 'issued',
        expiresAt,
        deviceLimit,
        branchLimit,
      },
    };
  }

  if (route.startsWith('PATCH /api/software-owner/licences/')) {
    if (!isSoftwareOwnerUser(user.email, user.emailVerified)) {
      throw new ApiError('Access is restricted to the Collkip Software Owner administrator.', 403);
    }
    const licenceId = route.slice('PATCH /api/software-owner/licences/'.length);
    const path = `desktop_licences_global/${licenceId}`;
    let current: Record<string, any> | null = null;
    try {
      const snap = await getDoc(doc(db, path));
      if (snap.exists()) current = snap.data();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
    if (!current) throw new ApiError('Licence not found.', 404);
    const status = body.status === undefined ? current.status : body.status;
    if (!['active', 'suspended', 'revoked', 'issued'].includes(status)) {
      throw new ApiError('Invalid licence status.', 400);
    }
    const deviceLimit = body.deviceLimit === undefined ? current.deviceLimit : Math.floor(Number(body.deviceLimit));
    const branchLimit = body.branchLimit === undefined ? current.branchLimit : Math.floor(Number(body.branchLimit));
    if (
      !Number.isFinite(deviceLimit) ||
      deviceLimit < 1 ||
      deviceLimit > 100 ||
      !Number.isFinite(branchLimit) ||
      branchLimit < 1 ||
      branchLimit > 100
    ) {
      throw new ApiError('Device and branch limits must be between 1 and 100.', 400);
    }
    let expiresAt = current.expiresAt ?? null;
    if (body.expiresAt !== undefined) {
      expiresAt = body.expiresAt ? new Date(String(body.expiresAt)).toISOString() : null;
      if (expiresAt && !Number.isFinite(Date.parse(expiresAt))) {
        throw new ApiError('Enter a valid expiry date.', 400);
      }
    }
    const keyHash = typeof current.keyHash === 'string' ? current.keyHash : '';
    try {
      const actSnap = keyHash ? await getDoc(doc(db, 'licence_activations', keyHash)) : null;
      const batch = writeBatch(db);
      batch.update(doc(db, path), {
        status,
        deviceLimit,
        branchLimit,
        expiresAt,
        updatedAt: serverTimestamp(),
      });
      if (keyHash && /^[a-f0-9]{64}$/.test(keyHash)) {
        if (actSnap && actSnap.exists()) {
          batch.update(doc(db, 'licence_activations', keyHash), {
            status,
            deviceLimit,
            branchLimit,
            expiresAt,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, 'licence_activations', keyHash), {
            id: keyHash,
            licenceId,
            businessName: current.businessName || 'Hardware Business',
            plan: current.plan || 'annual',
            deviceLimit: Math.max(1, Math.floor(Number(deviceLimit || 1))),
            branchLimit: Math.max(1, Math.floor(Number(branchLimit || 1))),
            startsAt: current.startsAt ?? null,
            expiresAt,
            status,
            businessUserId: current.businessUserId ?? null,
            businessId: current.businessId ?? null,
            primaryDeviceId: current.primaryDeviceId ?? null,
            activatedAt: current.activatedAt ?? null,
            createdBy: current.createdBy || userId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
    return {
      data: {
        ok: true,
        licence: { id: licenceId, status, expiresAt, deviceLimit, branchLimit },
      },
    };
  }

  // --- Desktop Pairing ---
  if (route === 'POST /api/desktop/pairings') {
    const devices = await listTenant(userId, 'desktop_devices', 100);
    const activeDevices = devices.filter((item: any) => item.status === 'active');
    const ownerDevice = activeDevices.length === 0;
    let activeLicence: Record<string, any> | null = null;
    try {
      const licSnap = await getDocs(
        query(collection(db, 'licence_activations'), where('businessUserId', '==', userId), limit(20))
      );
      activeLicence = licSnap.docs.map((d) => d.data()).find((x) => licenceIsUsable(x)) || null;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'licence_activations');
    }
    const code = String((crypto.getRandomValues(new Uint32Array(1))[0] % 90000000) + 10000000);
    const codeHash = await sha256(code);
    const expiresMs = Date.now() + 10 * 60 * 1000;
    const expiresAt = new Date(expiresMs).toISOString();
    const path = `desktop_pairings_global/${codeHash}`;
    try {
      await setDoc(doc(db, path), stripUndefined({
        id: codeHash,
        userId,
        tenantId: tenantIdFor(userId),
        codeHash,
        licenceId: activeLicence?.licenceId ?? null,
        licenceKeyHash: activeLicence?.id ?? null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        expiresAt,
        expiresAtTs: Timestamp.fromMillis(expiresMs),
        claimedAt: null,
        status: 'pending',
        ownerDevice,
        createdByUserId: userId,
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
    return { data: { code, expiresAt, ownerDevice } };
  }

  // --- Business, Branches, Warehouses, Team ---
  if (route === 'GET /api/business') {
    const items = await listTenant(userId, 'businesses', 10);
    return { data: { business: items[0] || null } };
  }

  if (route === 'POST /api/business') {
    const name = textField(body.name, 160);
    if (!name) throw new ApiError('Business name is required.', 400);
    const existing = await listTenant(userId, 'businesses', 10);
    const record = {
      name,
      tradingName: textField(body.tradingName, 160),
      kraPin: textField(body.kraPin, 24),
      phone: textField(body.phone, 40),
      email: textField(body.email, 160),
      address: textField(body.address, 240),
      county: textField(body.county, 100),
      town: textField(body.town, 100),
      currency: textField(body.currency, 8) || 'KES',
      timezone: textField(body.timezone, 80) || 'Africa/Nairobi',
      taxStatus: textField(body.taxStatus, 80) || 'Not yet configured',
      financialYearStart: textField(body.financialYearStart, 10) || '01-01',
    };
    if (existing.length) {
      const id = existing[0].id;
      await updateTenantFields(userId, 'businesses', id, record);
      return { data: { business: { ...existing[0], ...record, id } } };
    }
    const saved = await addTenant(userId, 'businesses', record);
    return { data: { business: saved } };
  }

  if (route === 'GET /api/branches') {
    return { data: { items: await listTenant(userId, 'branches', 100) } };
  }

  if (route === 'POST /api/branches') {
    const name = textField(body.name, 120);
    const code = textField(body.code, 32).toUpperCase();
    if (!name || !code) throw new ApiError('Branch name and code are required.', 400);
    const branches = await listTenant(userId, 'branches', 100);
    if (branches.some((b: any) => b.code === code)) {
      throw new ApiError('A branch with this code already exists.', 409);
    }
    const saved = await addTenant(userId, 'branches', {
      name,
      code,
      phone: textField(body.phone, 40),
      address: textField(body.address, 240),
      isDefault: Boolean(body.isDefault) || branches.length === 0,
    });
    return { data: { branch: saved } };
  }

  if (route === 'GET /api/warehouses') {
    return { data: { items: await listTenant(userId, 'warehouses', 100) } };
  }

  if (route === 'POST /api/warehouses') {
    const name = textField(body.name, 120);
    const code = textField(body.code, 32).toUpperCase();
    const branchId = textField(body.branchId, 100);
    if (!name || !code || !branchId) {
      throw new ApiError('Warehouse name, code and branch are required.', 400);
    }
    const branches = await listTenant(userId, 'branches', 100);
    if (!branches.some((b: any) => b.id === branchId)) {
      throw new ApiError('Select a valid branch belonging to this business.', 400);
    }
    const warehouses = await listTenant(userId, 'warehouses', 100);
    if (warehouses.some((w: any) => w.code === code)) {
      throw new ApiError('A warehouse with this code already exists.', 409);
    }
    const saved = await addTenant(userId, 'warehouses', {
      name,
      code,
      branchId,
      isDefault: Boolean(body.isDefault) || warehouses.length === 0,
    });
    return { data: { warehouse: saved } };
  }

  if (route === 'GET /api/team') {
    return { data: { items: await listTenant(userId, 'team', 200) } };
  }

  if (route === 'POST /api/team') {
    const name = textField(body.name, 120);
    const email = textField(body.email, 160).toLowerCase();
    const role = textField(body.role, 80);
    const branchId = textField(body.branchId, 100);
    const allowedRoles = [
      'Branch Manager',
      'Accountant',
      'Cashier',
      'Salesperson',
      'Storekeeper',
      'Delivery Personnel',
    ];
    if (!name || !email || !allowedRoles.includes(role)) {
      throw new ApiError('Provide a name, email and valid staff role.', 400);
    }
    if (branchId) {
      const branches = await listTenant(userId, 'branches', 100);
      if (!branches.some((b: any) => b.id === branchId)) {
        throw new ApiError('Select a valid branch belonging to this business.', 400);
      }
    }
    const saved = await addTenant(userId, 'team', {
      name,
      email,
      role,
      branchId,
      status: 'profile_only',
    });
    return { data: { member: saved } };
  }

  if (method.toUpperCase() === 'PUT' && /^\/api\/team\/[^/]+\/discount-pin$/.test(url.split('?')[0])) {
    const memberId = url.split('/')[3];
    const pin = textField(body.pin, 64);
    const limitVal = Number(body.discountLimitPercent);
    if (!/^\d{6}$/.test(pin)) throw new ApiError('Enter a six-digit manager approval PIN.', 400);
    if (!Number.isFinite(limitVal) || limitVal <= 0 || limitVal > 100) {
      throw new ApiError('Set a discount limit greater than 0% and no more than 100%.', 400);
    }
    const team = await listTenant(userId, 'team', 200);
    const member = team.find((item: any) => item.id === memberId);
    if (!member) throw new ApiError('Staff member not found.', 404);
    const roundedLimit = Math.round(limitVal * 100) / 100;
    const salt = randomHex(16);
    const iterations = 310000;
    const pinHash = await discountPinHash(pin, salt, iterations);
    const now = new Date().toISOString();
    const records = await listTenant(userId, 'discount_manager_credentials', 200);
    const current = records.find((item: any) => item.managerStaffId === member.id);
    const credRecord = {
      managerStaffId: member.id,
      managerName: textField(member.name, 120),
      role: textField(member.role, 80) || 'Branch Manager',
      discountLimitPercent: roundedLimit,
      salt,
      pinHash,
      iterations,
      active: true,
    };
    if (current) {
      await updateTenantFields(userId, 'discount_manager_credentials', current.id, credRecord);
    } else {
      await addTenant(userId, 'discount_manager_credentials', credRecord);
    }
    await updateTenantFields(userId, 'team', member.id, {
      discountPinConfigured: true,
      discountLimitPercent: roundedLimit,
    });
    await addTenant(userId, 'audit_logs', {
      action: 'DISCOUNT_MANAGER_CONFIGURED',
      entityType: 'STAFF_ACCOUNT',
      entityId: member.id,
      managerName: credRecord.managerName,
      discountLimitPercent: roundedLimit,
      verifiedAt: now,
    });
    return {
      data: {
        manager: {
          id: member.id,
          name: credRecord.managerName,
          role: credRecord.role,
          discountPinConfigured: true,
          discountLimitPercent: roundedLimit,
        },
      },
    };
  }

  // --- Products & Stock ---
  if (route === 'GET /api/products') {
    const items = await listMergedProducts(userId);
    return { data: { items, starterCount: starterCatalogue.length } };
  }

  if (route === 'POST /api/products') {
    const name = textField(body.name, 160);
    const category = textField(body.category, 100);
    const unit = textField(body.unit, 40);
    if (!name || !category || !unit) {
      throw new ApiError('Product name, category and stock unit are required.', 400);
    }
    const items = await listMergedProducts(userId);
    const duplicate = items.find(
      (p: any) =>
        p.active !== false &&
        normalise(p.name) === normalise(name) &&
        normalise(p.variant) === normalise(body.variant) &&
        normalise(p.brand) === normalise(body.brand)
    );
    if (duplicate) {
      throw new ApiError('A matching product already exists. Select it from the catalogue instead.', 409);
    }
    const saved = await addTenant(userId, 'products', {
      name,
      category,
      unit,
      brand: textField(body.brand, 100),
      variant: textField(body.variant, 100),
      sku: textField(body.sku, 60) || 'HD-' + Date.now().toString(36).toUpperCase(),
      barcode: textField(body.barcode, 80),
      purchaseUnit: textField(body.purchaseUnit, 40) || unit,
      conversionFactor: Math.max(0.000001, Number(body.conversionFactor) || 1),
      buyingPrice: Math.max(0, Number(body.buyingPrice) || 0),
      sellingPrice: Math.max(0, Number(body.sellingPrice) || 0),
      reorderLevel: Math.max(0, Number(body.reorderLevel) || 0),
      taxCategory: textField(body.taxCategory, 60) || 'Unconfigured',
      active: true,
      source: 'business_custom',
    });
    return { data: { product: saved } };
  }

  if (route === 'POST /api/products/import') {
    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 500) {
      throw new ApiError('Upload a CSV containing between 1 and 500 product rows.', 400);
    }
    const existing = await listMergedProducts(userId);
    const seen = new Set(
      existing.map((p: any) => [normalise(p.name), normalise(p.brand), normalise(p.variant)].join('|'))
    );
    const accepted: Array<{ data: Record<string, unknown> }> = [];
    let skipped = 0;
    for (const raw of body.items) {
      const item = (raw || {}) as Record<string, unknown>;
      const name = textField(item.name, 160);
      const category = textField(item.category, 100);
      const unit = textField(item.unit, 40);
      if (!name || !category || !unit) {
        skipped++;
        continue;
      }
      const brand = textField(item.brand, 100);
      const variant = textField(item.variant, 100);
      const key = [normalise(name), normalise(brand), normalise(variant)].join('|');
      if (seen.has(key)) {
        skipped++;
        continue;
      }
      seen.add(key);
      accepted.push({
        data: {
          name,
          category,
          unit,
          brand,
          variant,
          sku: textField(item.sku, 60) || 'HD-IMP-' + (accepted.length + 1).toString().padStart(4, '0'),
          barcode: textField(item.barcode, 80),
          purchaseUnit: textField(item.purchaseUnit, 40) || unit,
          conversionFactor: Math.max(0.000001, Number(item.conversionFactor) || 1),
          buyingPrice: Math.max(0, Number(item.buyingPrice) || 0),
          sellingPrice: Math.max(0, Number(item.sellingPrice) || 0),
          reorderLevel: Math.max(0, Number(item.reorderLevel) || 0),
          taxCategory: textField(item.taxCategory, 60) || 'Unconfigured',
          active: true,
          source: 'csv_import',
        },
      });
    }
    if (accepted.length) {
      await addTenantBatch(userId, 'products', accepted);
    }
    return { data: { imported: accepted.length, skipped, totalRows: body.items.length } };
  }

  if (method.toUpperCase() === 'PUT' && /^\/api\/products\/[^/]+$/.test(url.split('?')[0])) {
    const productId = url.split('/')[3];
    const items = await listMergedProducts(userId);
    const current = items.find((p: any) => p.id === productId);
    if (!current) throw new ApiError('Product not found in this business catalogue.', 404);
    const name = textField(body.name, 160);
    const category = textField(body.category, 100);
    const unit = textField(body.unit, 40);
    if (!name || !category || !unit) {
      throw new ApiError('Product name, category and stock unit are required.', 400);
    }
    const duplicate = items.find(
      (p: any) =>
        p.id !== current.id &&
        normalise(p.name) === normalise(name) &&
        normalise(p.variant) === normalise(body.variant) &&
        normalise(p.brand) === normalise(body.brand)
    );
    if (duplicate) {
      throw new ApiError('Another catalogue item already has the same name, brand and variation.', 409);
    }
    await ensureProductDoc(userId, productId);
    const updates = {
      name,
      category,
      unit,
      brand: textField(body.brand, 100),
      variant: textField(body.variant, 100),
      sku: textField(body.sku, 60),
      barcode: textField(body.barcode, 80),
      purchaseUnit: textField(body.purchaseUnit, 40) || unit,
      conversionFactor: Math.max(0.000001, Number(body.conversionFactor) || 1),
      buyingPrice: Math.max(0, Number(body.buyingPrice) || 0),
      sellingPrice: Math.max(0, Number(body.sellingPrice) || 0),
      reorderLevel: Math.max(0, Number(body.reorderLevel) || 0),
      taxCategory: textField(body.taxCategory, 60) || 'Unconfigured',
    };
    await updateTenantFields(userId, 'products', productId, updates);
    return { data: { product: { ...current, ...updates, id: productId } } };
  }

  if (route === 'GET /api/stock' || route === 'GET /api/pos/stock') {
    return { data: { items: await listTenant(userId, 'stock_movements', 500) } };
  }

  if (route === 'POST /api/stock/receive') {
    const productId = textField(body.productId, 120);
    const branchId = textField(body.branchId, 120);
    const warehouseId = textField(body.warehouseId, 120);
    const quantity = Number(body.quantity);
    const unitCost = Number(body.unitCost);
    if (
      !productId ||
      !branchId ||
      !warehouseId ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(unitCost) ||
      unitCost < 0
    ) {
      throw new ApiError('Select a product, branch and warehouse, then enter a valid quantity and unit cost.', 400);
    }
    const products = await listMergedProducts(userId);
    if (!products.some((p: any) => p.id === productId && p.active !== false)) {
      throw new ApiError('Select an active product from this business catalogue.', 400);
    }
    await ensureProductDoc(userId, productId);
    const branches = await listTenant(userId, 'branches', 100);
    if (!branches.some((b: any) => b.id === branchId)) throw new ApiError('Select a valid business branch.', 400);
    const warehouses = await listTenant(userId, 'warehouses', 100);
    if (!warehouses.some((w: any) => w.id === warehouseId && w.branchId === branchId)) {
      throw new ApiError('The selected warehouse does not belong to the selected branch.', 400);
    }
    const saved = await addTenant(userId, 'stock_movements', {
      type: 'RECEIPT',
      productId,
      branchId,
      warehouseId,
      quantity,
      unitCost,
      totalCost: quantity * unitCost,
      reference: textField(body.reference, 100),
      note: textField(body.note, 300),
    });
    if (quantity * unitCost > 0) {
      await postJournal(userId, {
        sourceType: 'STOCK_RECEIPT',
        sourceId: saved.id,
        reference: textField(body.reference, 100) || saved.id,
        description: 'Manual stock receipt: ' + (textField(body.note, 180) || productId),
        lines: [
          { accountCode: '1200', debit: quantity * unitCost },
          { accountCode: '3100', credit: quantity * unitCost },
        ],
      });
    }
    return { data: { movement: saved } };
  }

  // --- POS Shifts, Sales, Returns ---
  if (route === 'GET /api/pos/shifts') {
    return { data: { items: await listTenant(userId, 'pos_shifts', 200) } };
  }

  if (route === 'POST /api/pos/shifts/open') {
    const branchId = textField(body.branchId, 120);
    const openingFloat = Number(body.openingFloat);
    const branches = await listTenant(userId, 'branches', 100);
    if (!branches.some((b: any) => b.id === branchId) || !Number.isFinite(openingFloat) || openingFloat < 0) {
      throw new ApiError('Select a valid branch and enter a non-negative opening float.', 400);
    }
    const shifts = await listTenant(userId, 'pos_shifts', 200);
    if (shifts.some((s: any) => s.status === 'OPEN' && s.branchId === branchId)) {
      throw new ApiError('There is already an open cashier shift for this branch.', 409);
    }
    const shift = await addTenant(userId, 'pos_shifts', {
      branchId,
      openingFloat,
      closingCash: null,
      status: 'OPEN',
      openedAt: new Date().toISOString(),
      closedAt: null,
    });
    return { data: { shift } };
  }

  if (method.toUpperCase() === 'POST' && /^\/api\/pos\/shifts\/[^/]+\/close$/.test(url.split('?')[0])) {
    const shiftId = url.split('/')[4];
    const shifts = await listTenant(userId, 'pos_shifts', 200);
    const shift = shifts.find((s: any) => s.id === shiftId && s.status === 'OPEN');
    if (!shift) throw new ApiError('Open cashier shift not found.', 404);
    const closingCash = Number(body.closingCash);
    const closingMpesa = Number(body.closingMpesa);
    if (!Number.isFinite(closingCash) || closingCash < 0 || !Number.isFinite(closingMpesa) || closingMpesa < 0) {
      throw new ApiError('Enter valid non-negative closing cash and M-Pesa totals.', 400);
    }
    const sales = await listTenant(userId, 'sales', 500);
    const returns = await listTenant(userId, 'sales_returns', 500);
    const shiftSales = sales.filter((s: any) => s.shiftId === shift.id && s.status === 'COMPLETED');
    const shiftRefunds = returns.filter((r: any) => r.status === 'REFUNDED' && r.refundShiftId === shift.id);
    const sumPayments = (rows: any[], payMethod: string) =>
      rows.reduce(
        (sum: number, row: any) =>
          sum +
          (row.payments || [])
            .filter((p: any) => p.method === payMethod)
            .reduce((ps: number, p: any) => ps + Number(p.amount || 0), 0),
        0
      );
    const cashRefunds = shiftRefunds
      .filter((r: any) => r.refundMethod === 'CASH')
      .reduce((sum: number, r: any) => sum + Number(r.refundAmount || 0), 0);
    const mpesaRefunds = shiftRefunds
      .filter((r: any) => r.refundMethod === 'MPESA')
      .reduce((sum: number, r: any) => sum + Number(r.refundAmount || 0), 0);
    const expectedCash = Math.round((Number(shift.openingFloat || 0) + sumPayments(shiftSales, 'CASH') - cashRefunds) * 100) / 100;
    const expectedMpesa = Math.round((sumPayments(shiftSales, 'MPESA') - mpesaRefunds) * 100) / 100;
    const cashVariance = Math.round((closingCash - expectedCash) * 100) / 100;
    const mpesaVariance = Math.round((closingMpesa - expectedMpesa) * 100) / 100;
    const reconciliation = {
      salesCount: shiftSales.length,
      refundsCount: shiftRefunds.length,
      openingFloat: Number(shift.openingFloat || 0),
      cashSales: Math.round(sumPayments(shiftSales, 'CASH') * 100) / 100,
      mpesaSales: Math.round(sumPayments(shiftSales, 'MPESA') * 100) / 100,
      cashRefunds: Math.round(cashRefunds * 100) / 100,
      mpesaRefunds: Math.round(mpesaRefunds * 100) / 100,
      expectedCash,
      expectedMpesa,
      closingCash,
      closingMpesa,
      cashVariance,
      mpesaVariance,
      totalVariance: Math.round((cashVariance + mpesaVariance) * 100) / 100,
    };
    const closedAt = new Date().toISOString();
    const { openingFloat: _openingFloat, ...reconciliationUpdates } = reconciliation;
    const shiftUpdates = {
      ...reconciliationUpdates,
      status: 'CLOSED',
      closedAt,
      reconciliationStatus:
        Math.abs(cashVariance) < 0.01 && Math.abs(mpesaVariance) < 0.01 ? 'BALANCED' : 'VARIANCE',
    };
    await updateTenantFields(userId, 'pos_shifts', shift.id, shiftUpdates);
    await addTenant(userId, 'audit_logs', {
      action: 'CASHIER_SHIFT_RECONCILED',
      entityType: 'POS_SHIFT',
      entityId: shift.id,
      reconciliation,
    });
    return { data: { shift: { ...shift, ...shiftUpdates, id: shift.id }, reconciliation } };
  }

  if (route === 'GET /api/sales') {
    return { data: { items: await listTenant(userId, 'sales', 500) } };
  }

  if (route === 'POST /api/sales') {
    const branchId = textField(body.branchId, 120);
    const warehouseId = textField(body.warehouseId, 120);
    if (!branchId || !warehouseId || !Array.isArray(body.items) || !body.items.length || body.items.length > 100) {
      throw new ApiError('Select a branch and warehouse and add at least one product.', 400);
    }
    const branches = await listTenant(userId, 'branches', 100);
    if (!branches.some((b: any) => b.id === branchId)) throw new ApiError('Invalid branch.', 400);
    const warehouses = await listTenant(userId, 'warehouses', 100);
    if (!warehouses.some((w: any) => w.id === warehouseId && w.branchId === branchId)) {
      throw new ApiError('The warehouse does not belong to the selected branch.', 400);
    }
    const shifts = await listTenant(userId, 'pos_shifts', 200);
    const shift = shifts.find(
      (s: any) => s.id === textField(body.shiftId, 120) && s.status === 'OPEN' && s.branchId === branchId
    );
    if (!shift) throw new ApiError('Open a cashier shift for this branch before processing a sale.', 409);
    const products = await listMergedProducts(userId);
    const movements = await listTenant(userId, 'stock_movements', 500);
    const saleItems: any[] = [];
    for (const raw of body.items) {
      const line = raw as Record<string, any>;
      const product = products.find((p: any) => p.id === textField(line.productId, 120) && p.active !== false);
      const quantity = Number(line.quantity);
      const unitPrice = Number(line.unitPrice);
      const discountPercent = Number(line.discountPercent || 0);
      if (
        !product ||
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        !Number.isFinite(unitPrice) ||
        unitPrice < 0 ||
        !Number.isFinite(discountPercent) ||
        discountPercent < 0 ||
        discountPercent > 100
      ) {
        throw new ApiError('A sale line contains an invalid product, quantity or price.', 400);
      }
      const available = movements
        .filter((m: any) => m.productId === product.id && m.branchId === branchId && m.warehouseId === warehouseId)
        .reduce(
          (sum: number, m: any) =>
            sum + (m.type === 'RECEIPT' || m.type === 'RETURN' ? Number(m.quantity) : m.type === 'SALE' ? -Number(m.quantity) : 0),
          0
        );
      const alreadyInCart = saleItems.filter((x) => x.productId === product.id).reduce((sum, x) => sum + x.quantity, 0);
      if (quantity + alreadyInCart > available) {
        throw new ApiError(
          `Insufficient stock for ${product.name}. Available: ${Math.max(0, available - alreadyInCart)}.`,
          409
        );
      }
      const lineSubtotal = quantity * unitPrice;
      const discountAmount = Math.round(lineSubtotal * discountPercent) / 100;
      const receiptRows = movements.filter(
        (m: any) => m.productId === product.id && m.branchId === branchId && m.warehouseId === warehouseId && m.type === 'RECEIPT'
      );
      const receivedQuantity = receiptRows.reduce((sum: number, m: any) => sum + Number(m.quantity || 0), 0);
      const receivedValue = receiptRows.reduce(
        (sum: number, m: any) => sum + Number(m.totalCost || Number(m.quantity || 0) * Number(m.unitCost || 0)),
        0
      );
      const unitCost = receivedQuantity > 0 ? Math.max(0, receivedValue / receivedQuantity) : 0;
      saleItems.push({
        productId: product.id,
        name: product.name,
        sku: product.sku || '',
        unit: product.unit,
        quantity,
        unitPrice,
        unitCost,
        discountPercent,
        discountAmount,
        lineTotal: Math.round((lineSubtotal - discountAmount) * 100) / 100,
      });
    }
    const total = Math.round(saleItems.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
    const hasDiscount = saleItems.some((item) => item.discountPercent > 0);
    const approval = body.discountApproval || {};
    let verifiedApproval: any = null;
    if (hasDiscount) {
      const managerStaffId = textField(approval.managerStaffId || approval.managerId, 120);
      const pin = textField(approval.pin, 64);
      const reason = textField(approval.reason, 300);
      if (!managerStaffId || pin.length < 6 || !reason) {
        throw new ApiError('Discounted sales require an active manager account, approval PIN and reason.', 400);
      }
      const webTeam = await listTenant(userId, 'team', 200);
      const webManager = webTeam.find(
        (item: any) =>
          item.id === managerStaffId && ['Branch Manager', 'Manager', 'Business Owner'].includes(item.role)
      );
      if (!webManager) {
        throw new ApiError('The selected manager account is inactive or not authorised for discounts.', 403);
      }
      const credentials = await listTenant(userId, 'discount_manager_credentials', 200);
      const credential = credentials.find((item: any) => item.managerStaffId === managerStaffId && item.active !== false);
      if (!credential) {
        throw new ApiError('This manager has not been configured for discount approval by the Business Owner.', 403);
      }
      const attempts = await listTenant(userId, 'discount_approval_attempts', 200);
      const recentFailures = attempts.filter(
        (item: any) =>
          item.managerStaffId === managerStaffId &&
          item.success !== true &&
          Date.now() - Date.parse(String(item.createdAt || '')) < 15 * 60 * 1000
      );
      if (recentFailures.length >= 5) {
        throw new ApiError('Too many incorrect approval attempts. Try again after 15 minutes.', 429);
      }
      const candidate = await discountPinHash(pin, credential.salt, Number(credential.iterations || 310000));
      if (!constantTimeEqual(candidate, String(credential.pinHash || ''))) {
        await addTenant(userId, 'discount_approval_attempts', { managerStaffId, success: false });
        throw new ApiError('Manager approval PIN is incorrect.', 401);
      }
      const limitPercent = Number(credential.discountLimitPercent || 0);
      const requestedMaximum = Math.max(...saleItems.map((item) => Number(item.discountPercent || 0)));
      if (requestedMaximum > limitPercent + 0.000001) {
        throw new ApiError(
          `This manager can approve discounts up to ${limitPercent}%. The requested discount is ${requestedMaximum}%.`,
          403
        );
      }
      verifiedApproval = {
        managerStaffId,
        managerName: textField(webManager.name, 120),
        managerRole: webManager.role,
        discountLimitPercent: limitPercent,
        reason,
        verifiedAt: new Date().toISOString(),
      };
    }
    if (!Array.isArray(body.payments) || !body.payments.length) {
      throw new ApiError('Enter at least one payment method.', 400);
    }
    const payments = body.payments.map((p: any) => ({
      method: textField(p.method, 20).toUpperCase(),
      amount: Number(p.amount),
      reference: textField(p.reference, 80),
    }));
    if (payments.some((p: any) => !['CASH', 'MPESA'].includes(p.method) || !Number.isFinite(p.amount) || p.amount <= 0)) {
      throw new ApiError('Payment entries must be positive cash or M-Pesa amounts.', 400);
    }
    const paid = payments.reduce((sum: number, p: any) => sum + p.amount, 0);
    if (Math.abs(paid - total) > 0.01) {
      throw new ApiError('Payment total must equal the sale total. Credit sales are not enabled in this phase.', 400);
    }
    if (payments.some((p: any) => p.method === 'MPESA' && !p.reference)) {
      throw new ApiError('Enter the M-Pesa transaction code.', 400);
    }
    const receiptNumber = 'HD-' + Date.now().toString(36).toUpperCase();
    const sale = await addTenant(userId, 'sales', {
      receiptNumber,
      branchId,
      warehouseId,
      shiftId: shift.id,
      customerName: textField(body.customerName, 120) || 'Walk-in customer',
      customerPhone: textField(body.customerPhone, 40),
      items: saleItems,
      payments,
      total,
      discountApproval: verifiedApproval,
      status: 'COMPLETED',
    });
    if (hasDiscount) {
      await addTenant(userId, 'audit_logs', {
        action: 'SALE_DISCOUNT_APPROVED',
        entityType: 'SALE',
        entityId: sale.id,
        reference: receiptNumber,
        ...verifiedApproval,
        discountTotal: saleItems.reduce((sum, item) => sum + item.discountAmount, 0),
      });
    }
    await addTenantBatch(
      userId,
      'stock_movements',
      saleItems.map((item) => ({
        data: {
          type: 'SALE',
          productId: item.productId,
          branchId,
          warehouseId,
          quantity: item.quantity,
          unitCost: Number(item.unitCost || 0),
          totalCost: Math.round(Number(item.unitCost || 0) * Number(item.quantity || 0) * 100) / 100,
          reference: receiptNumber,
          note: 'POS sale',
        },
      }))
    );
    const paymentLines = payments.map((payment: any) => ({
      accountCode: cashAccountCode(payment.method),
      debit: payment.amount,
    }));
    const costOfGoodsSold =
      Math.round(saleItems.reduce((sum, item) => sum + Number(item.unitCost || 0) * Number(item.quantity || 0), 0) * 100) /
      100;
    const saleJournalLines: Array<{ accountCode: string; debit?: number; credit?: number }> = [
      ...paymentLines,
      { accountCode: '4000', credit: total },
    ];
    if (costOfGoodsSold > 0) {
      saleJournalLines.push({ accountCode: '5000', debit: costOfGoodsSold });
      saleJournalLines.push({ accountCode: '1200', credit: costOfGoodsSold });
    }
    await postJournal(userId, {
      sourceType: 'SALE',
      sourceId: sale.id,
      reference: receiptNumber,
      description: 'POS sale ' + receiptNumber,
      lines: saleJournalLines,
    });
    return { data: { sale } };
  }

  if (route === 'GET /api/returns') {
    return { data: { items: await listTenant(userId, 'sales_returns', 500) } };
  }

  if (route === 'POST /api/returns') {
    const saleId = textField(body.saleId, 120);
    const productId = textField(body.productId, 120);
    const quantity = Number(body.quantity);
    const condition = textField(body.condition, 20).toUpperCase();
    const refundMethod = textField(body.refundMethod, 20).toUpperCase();
    const reason = textField(body.reason, 300);
    if (
      !saleId ||
      !productId ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      !['RESTOCK', 'DAMAGED'].includes(condition) ||
      !['CASH', 'MPESA'].includes(refundMethod) ||
      !reason
    ) {
      throw new ApiError('Enter a valid sale, product, quantity, condition, refund method and reason.', 400);
    }
    const sales = await listTenant(userId, 'sales', 500);
    const sale = sales.find((s: any) => s.id === saleId && s.status === 'COMPLETED');
    if (!sale) throw new ApiError('Original completed sale was not found.', 404);
    const soldItem = (sale.items || []).find((item: any) => item.productId === productId);
    if (!soldItem) throw new ApiError('This product was not part of the selected sale.', 400);
    const priorReturns = await listTenant(userId, 'sales_returns', 500);
    const alreadyReturned = priorReturns
      .filter((r: any) => r.saleId === saleId && r.productId === productId)
      .reduce((sum: number, r: any) => sum + Number(r.quantity), 0);
    if (quantity > Number(soldItem.quantity) - alreadyReturned + 0.000001) {
      throw new ApiError('Return quantity exceeds the unreturned quantity from the original sale.', 409);
    }
    const unitPaid = Number(soldItem.lineTotal) / Number(soldItem.quantity);
    const refundAmount = Math.round(unitPaid * quantity * 100) / 100;
    const returnNumber = 'RT-' + Date.now().toString(36).toUpperCase();
    const returnRecord = await addTenant(userId, 'sales_returns', {
      returnNumber,
      saleId,
      receiptNumber: sale.receiptNumber,
      productId,
      productName: soldItem.name,
      branchId: sale.branchId,
      warehouseId: sale.warehouseId,
      quantity,
      condition,
      refundMethod,
      refundAmount,
      reason,
      status: 'REFUND_DUE',
      stockRestored: condition === 'RESTOCK',
    });
    const returnCost = Math.round(Number(soldItem.unitCost || 0) * quantity * 100) / 100;
    if (condition === 'RESTOCK') {
      await addTenant(userId, 'stock_movements', {
        type: 'RETURN',
        productId,
        branchId: sale.branchId,
        warehouseId: sale.warehouseId,
        quantity,
        unitCost: Number(soldItem.unitCost || 0),
        totalCost: returnCost,
        reference: returnNumber,
        note: 'Resalable customer return against ' + sale.receiptNumber,
      });
    }
    const returnLines: Array<{ accountCode: string; debit?: number; credit?: number }> = [
      { accountCode: '4010', debit: refundAmount },
      { accountCode: '2010', credit: refundAmount },
    ];
    if (condition === 'RESTOCK' && returnCost > 0) {
      returnLines.push({ accountCode: '1200', debit: returnCost });
      returnLines.push({ accountCode: '5000', credit: returnCost });
    }
    await postJournal(userId, {
      sourceType: 'RETURN',
      sourceId: returnRecord.id,
      reference: returnNumber,
      description: 'Customer return ' + returnNumber,
      lines: returnLines,
    });
    return { data: { returnRecord } };
  }

  if (method.toUpperCase() === 'POST' && /^\/api\/returns\/[^/]+\/refund$/.test(url.split('?')[0])) {
    const returnId = url.split('/')[3];
    const returns = await listTenant(userId, 'sales_returns', 500);
    const record = returns.find((item: any) => item.id === returnId);
    if (!record) throw new ApiError('Return record not found.', 404);
    if (record.status !== 'REFUND_DUE') {
      throw new ApiError('This return is not awaiting a refund. It may already have been settled.', 409);
    }
    const paymentMethod = textField(body.paymentMethod, 20).toUpperCase();
    const reference = textField(body.reference, 100);
    if (!['CASH', 'MPESA'].includes(paymentMethod)) {
      throw new ApiError('Choose Cash or M-Pesa as the refund method.', 400);
    }
    if (paymentMethod === 'MPESA' && !reference) {
      throw new ApiError('Enter the M-Pesa refund transaction code.', 400);
    }
    const now = new Date().toISOString();
    const openShifts = await listTenant(userId, 'pos_shifts', 200);
    const refundShift = openShifts.find((item: any) => item.status === 'OPEN' && item.branchId === record.branchId);
    const updates = {
      status: 'REFUNDED',
      refundMethod: paymentMethod,
      refundReference: reference,
      refundedAt: now,
      refundSettledBy: userId,
      refundShiftId: refundShift?.id || null,
    };
    await updateTenantFields(userId, 'sales_returns', record.id, updates);
    await postJournal(userId, {
      sourceType: 'RETURN_REFUND',
      sourceId: record.id,
      reference: reference || record.returnNumber,
      description: 'Refund paid for ' + record.returnNumber,
      lines: [
        { accountCode: '2010', debit: Number(record.refundAmount) },
        { accountCode: cashAccountCode(paymentMethod), credit: Number(record.refundAmount) },
      ],
    });
    await addTenant(userId, 'audit_logs', {
      action: 'CUSTOMER_REFUND_SETTLED',
      entityType: 'SALES_RETURN',
      entityId: record.id,
      reference: record.returnNumber,
      paymentMethod,
      refundAmount: record.refundAmount,
      refundReference: reference,
    });
    return { data: { returnRecord: { ...record, ...updates, id: record.id } } };
  }

  // --- Suppliers, Purchases, Customers ---
  if (route === 'GET /api/suppliers') {
    return { data: { items: await listTenant(userId, 'suppliers', 200) } };
  }

  if (route === 'POST /api/suppliers') {
    const name = textField(body.name, 160);
    if (!name) throw new ApiError('Supplier or company name is required.', 400);
    const existing = await listTenant(userId, 'suppliers', 200);
    const phone = textField(body.phone, 40);
    if (existing.some((s: any) => normalise(s.name) === normalise(name) && normalise(s.phone) === normalise(phone))) {
      throw new ApiError('A supplier with this name and phone already exists.', 409);
    }
    const supplier = await addTenant(userId, 'suppliers', {
      name,
      contactName: textField(body.contactName, 120),
      phone,
      email: textField(body.email, 160),
      kraPin: textField(body.kraPin, 24),
      address: textField(body.address, 240),
      active: true,
    });
    return { data: { supplier } };
  }

  if (method.toUpperCase() === 'PUT' && /^\/api\/suppliers\/[^/]+$/.test(url.split('?')[0])) {
    const supplierId = url.split('/')[3];
    const items = await listTenant(userId, 'suppliers', 200);
    const current = items.find((x: any) => x.id === supplierId);
    if (!current) throw new ApiError('Supplier not found.', 404);
    const name = textField(body.name, 160);
    if (!name) throw new ApiError('Supplier name is required.', 400);
    const updates = {
      name,
      contactName: textField(body.contactName, 120),
      phone: textField(body.phone, 40),
      email: textField(body.email, 160),
      kraPin: textField(body.kraPin, 24),
      address: textField(body.address, 240),
    };
    await updateTenantFields(userId, 'suppliers', current.id, updates);
    return { data: { supplier: { ...current, ...updates, id: current.id } } };
  }

  if (route === 'GET /api/purchases') {
    return { data: { items: await listTenant(userId, 'purchases', 200) } };
  }

  if (route === 'POST /api/purchases') {
    const supplierId = textField(body.supplierId, 120);
    const branchId = textField(body.branchId, 120);
    const warehouseId = textField(body.warehouseId, 120);
    if (!supplierId || !branchId || !warehouseId || !Array.isArray(body.items) || !body.items.length || body.items.length > 100) {
      throw new ApiError('Select a supplier, branch, warehouse and at least one product.', 400);
    }
    const suppliers = await listTenant(userId, 'suppliers', 200);
    const supplier = suppliers.find((s: any) => s.id === supplierId && s.active !== false);
    if (!supplier) throw new ApiError('Select a valid supplier.', 400);
    const branches = await listTenant(userId, 'branches', 100);
    if (!branches.some((b: any) => b.id === branchId)) throw new ApiError('Select a valid branch.', 400);
    const warehouses = await listTenant(userId, 'warehouses', 100);
    if (!warehouses.some((w: any) => w.id === warehouseId && w.branchId === branchId)) {
      throw new ApiError('The warehouse does not belong to the selected branch.', 400);
    }
    const products = await listMergedProducts(userId);
    const items: any[] = [];
    for (const raw of body.items) {
      const line = raw as Record<string, any>;
      const product = products.find((p: any) => p.id === textField(line.productId, 120) && p.active !== false);
      const quantity = Number(line.quantity);
      const unitCost = Number(line.unitCost);
      if (!product || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitCost) || unitCost < 0) {
        throw new ApiError('Each purchase line needs a valid product, positive quantity and non-negative unit cost.', 400);
      }
      await ensureProductDoc(userId, product.id);
      items.push({
        productId: product.id,
        productName: product.name,
        sku: product.sku || '',
        unit: product.unit,
        quantity,
        receivedQuantity: 0,
        unitCost,
        lineTotal: Math.round(quantity * unitCost * 100) / 100,
      });
    }
    const total = Math.round(items.reduce((sum, x) => sum + x.lineTotal, 0) * 100) / 100;
    const orderNumber = 'PO-' + Date.now().toString(36).toUpperCase();
    const purchase = await addTenant(userId, 'purchases', {
      orderNumber,
      supplierId,
      supplierName: supplier.name,
      branchId,
      warehouseId,
      invoiceNumber: textField(body.invoiceNumber, 100),
      expectedDate: textField(body.expectedDate, 20),
      notes: textField(body.notes, 400),
      items,
      total,
      paidAmount: 0,
      payments: [],
      status: 'ORDERED',
      receivedAt: null,
    });
    return { data: { purchase } };
  }

  if (method.toUpperCase() === 'POST' && /^\/api\/purchases\/[^/]+\/receive$/.test(url.split('?')[0])) {
    const purchaseId = url.split('/')[3];
    const purchases = await listTenant(userId, 'purchases', 200);
    const purchase = purchases.find((x: any) => x.id === purchaseId);
    if (!purchase) throw new ApiError('Purchase order not found.', 404);
    const pending = (purchase.items || []).filter((x: any) => Number(x.receivedQuantity || 0) < Number(x.quantity));
    if (!pending.length) throw new ApiError('All quantities on this purchase order have already been received.', 409);
    const requested = Array.isArray(body.items)
      ? body.items
      : pending.map((x: any) => ({ productId: x.productId, quantity: Number(x.quantity) - Number(x.receivedQuantity || 0) }));
    if (!requested.length || requested.length > 100) {
      throw new ApiError('Enter at least one item quantity to receive.', 400);
    }
    const seen = new Set<string>();
    const receiptLines: any[] = [];
    for (const raw of requested) {
      const productId = textField(raw?.productId, 120);
      const quantity = Number(raw?.quantity);
      const line = pending.find((x: any) => x.productId === productId);
      if (!line || seen.has(productId) || !Number.isFinite(quantity) || quantity <= 0) {
        throw new ApiError('Each receipt line must identify a pending product and a positive quantity.', 400);
      }
      const remaining = Number(line.quantity) - Number(line.receivedQuantity || 0);
      if (quantity > remaining + 0.000001) {
        throw new ApiError(`Received quantity cannot exceed the outstanding quantity for ${line.productName}.`, 409);
      }
      seen.add(productId);
      receiptLines.push({ ...line, receiveNow: quantity, remainingBefore: remaining });
    }
    const now = new Date().toISOString();
    await addTenantBatch(
      userId,
      'stock_movements',
      receiptLines.map((x: any) => ({
        data: {
          type: 'RECEIPT',
          productId: x.productId,
          branchId: purchase.branchId,
          warehouseId: purchase.warehouseId,
          quantity: x.receiveNow,
          unitCost: Number(x.unitCost),
          totalCost: x.receiveNow * Number(x.unitCost),
          reference: purchase.orderNumber,
          supplierId: purchase.supplierId,
          supplierInvoice: purchase.invoiceNumber,
          note: 'Purchase order partial goods receipt',
        },
      }))
    );
    const receivedByProduct = new Map(receiptLines.map((x: any) => [x.productId, x.receiveNow]));
    const items = (purchase.items || []).map((x: any) => ({
      ...x,
      receivedQuantity: Math.min(
        Number(x.quantity),
        Number(x.receivedQuantity || 0) + Number(receivedByProduct.get(x.productId) || 0)
      ),
    }));
    const complete = items.every((x: any) => Number(x.receivedQuantity || 0) >= Number(x.quantity));
    const nextStatus = complete ? 'RECEIVED' : 'PART_RECEIVED';
    const updates = {
      items,
      status: nextStatus,
      receivedAt: complete ? now : purchase.receivedAt || null,
      lastReceiptAt: now,
    };
    await updateTenantFields(userId, 'purchases', purchase.id, updates);
    const receivedValue =
      Math.round(receiptLines.reduce((sum: number, item: any) => sum + item.receiveNow * Number(item.unitCost || 0), 0) * 100) / 100;
    if (receivedValue > 0) {
      await postJournal(userId, {
        sourceType: 'PURCHASE_RECEIPT',
        sourceId: purchase.id + ':' + now,
        reference: purchase.orderNumber,
        description: 'Goods received for ' + purchase.orderNumber,
        lines: [
          { accountCode: '1200', debit: receivedValue },
          { accountCode: '2000', credit: receivedValue },
        ],
      });
    }
    await addTenant(userId, 'audit_logs', {
      action: 'PURCHASE_GOODS_RECEIVED',
      entityType: 'PURCHASE',
      entityId: purchase.id,
      reference: purchase.orderNumber,
      receivedLines: receiptLines.map((x: any) => ({ productId: x.productId, quantity: x.receiveNow })),
      receivedValue,
    });
    return {
      data: {
        purchase: { ...purchase, ...updates, id: purchase.id },
        receivedLines: receiptLines.length,
        receivedQuantity: receiptLines.reduce((sum: number, x: any) => sum + x.receiveNow, 0),
        status: nextStatus,
      },
    };
  }

  if (method.toUpperCase() === 'POST' && /^\/api\/purchases\/[^/]+\/payments$/.test(url.split('?')[0])) {
    const purchaseId = url.split('/')[3];
    const purchases = await listTenant(userId, 'purchases', 200);
    const purchase = purchases.find((x: any) => x.id === purchaseId);
    if (!purchase) throw new ApiError('Purchase order not found.', 404);
    const amount = Number(body.amount);
    const balance = Math.max(0, Number(purchase.total) - Number(purchase.paidAmount || 0));
    const paymentMethod = textField(body.paymentMethod, 20).toUpperCase() || 'BANK';
    if (!Number.isFinite(amount) || amount <= 0 || amount > balance + 0.01 || !['CASH', 'MPESA', 'BANK'].includes(paymentMethod)) {
      throw new ApiError(
        'Enter a positive payment not exceeding the outstanding supplier balance and choose Cash, M-Pesa or Bank.',
        400
      );
    }
    const paymentReference = textField(body.reference, 100);
    if (paymentMethod === 'MPESA' && !paymentReference) {
      throw new ApiError('Enter the M-Pesa transaction code for this supplier payment.', 400);
    }
    const now = new Date().toISOString();
    const payments = [...(purchase.payments || []), { amount, paymentMethod, reference: paymentReference, paidAt: now }];
    const paidAmount = Math.round((Number(purchase.paidAmount || 0) + amount) * 100) / 100;
    const payStatus = paidAmount >= Number(purchase.total) - 0.01 ? 'PAID' : 'PART_PAID';
    const updates = {
      payments,
      paidAmount,
      status: purchase.status === 'RECEIVED' ? payStatus : purchase.status,
      paymentStatus: payStatus,
    };
    await updateTenantFields(userId, 'purchases', purchase.id, updates);
    await postJournal(userId, {
      sourceType: 'SUPPLIER_PAYMENT',
      sourceId: purchase.id + ':' + String(payments.length),
      reference: paymentReference || purchase.orderNumber,
      description: 'Supplier payment for ' + purchase.orderNumber,
      lines: [
        { accountCode: '2000', debit: amount },
        { accountCode: cashAccountCode(paymentMethod), credit: amount },
      ],
    });
    return { data: { purchase: { ...purchase, ...updates, id: purchase.id } } };
  }

  if (route === 'GET /api/customers') {
    return { data: { items: await listTenant(userId, 'customers', 300) } };
  }

  if (route === 'POST /api/customers') {
    const name = textField(body.name, 160);
    const phone = textField(body.phone, 40);
    if (!name || !phone) throw new ApiError('Customer name and phone number are required.', 400);
    const existing = await listTenant(userId, 'customers', 300);
    if (existing.some((c: any) => normalise(c.phone) === normalise(phone))) {
      throw new ApiError('A customer with this phone number already exists.', 409);
    }
    const customer = await addTenant(userId, 'customers', {
      name,
      phone,
      email: textField(body.email, 160),
      address: textField(body.address, 240),
      kraPin: textField(body.kraPin, 30),
      notes: textField(body.notes, 1000),
      active: true,
    });
    return { data: { customer } };
  }

  if (method.toUpperCase() === 'PUT' && /^\/api\/customers\/[^/]+$/.test(url.split('?')[0])) {
    const customerId = url.split('/')[3];
    const items = await listTenant(userId, 'customers', 300);
    const current = items.find((x: any) => x.id === customerId);
    if (!current) throw new ApiError('Customer not found.', 404);
    const name = textField(body.name, 160);
    const phone = textField(body.phone, 40);
    if (!name || !phone) throw new ApiError('Customer name and phone number are required.', 400);
    if (items.some((x: any) => x.id !== current.id && normalise(x.phone) === normalise(phone))) {
      throw new ApiError('Another customer already uses this phone number.', 409);
    }
    const updates = {
      name,
      phone,
      email: textField(body.email, 160),
      address: textField(body.address, 240),
      kraPin: textField(body.kraPin, 30),
      notes: textField(body.notes, 1000),
    };
    await updateTenantFields(userId, 'customers', current.id, updates);
    return { data: { customer: { ...current, ...updates, id: current.id } } };
  }

  // --- Accounting ---
  if (route === 'GET /api/accounting') {
    const accounts = await ensureAccountingAccounts(userId, false);
    const journals = await listTenant(userId, 'journal_entries', 500);
    const totals = new Map<string, { debit: number; credit: number }>();
    for (const journal of journals as any[]) {
      for (const line of journal.lines || []) {
        const current = totals.get(line.accountCode) || { debit: 0, credit: 0 };
        current.debit += Number(line.debit || 0);
        current.credit += Number(line.credit || 0);
        totals.set(line.accountCode, current);
      }
    }
    const trialBalance = accounts.map((account: any) => {
      const value = totals.get(account.code) || { debit: 0, credit: 0 };
      return {
        ...account,
        debitTotal: value.debit,
        creditTotal: value.credit,
        debitBalance: Math.max(0, value.debit - value.credit),
        creditBalance: Math.max(0, value.credit - value.debit),
      };
    });
    const amountFor = (type: string) =>
      trialBalance
        .filter((a: any) => a.type === type)
        .reduce(
          (sum: number, a: any) =>
            sum + (type === 'ASSET' || type === 'EXPENSE' ? a.debitBalance - a.creditBalance : a.creditBalance - a.debitBalance),
          0
        );
    const income = amountFor('INCOME');
    const expenses = amountFor('EXPENSE');
    const assets = amountFor('ASSET');
    const liabilities = amountFor('LIABILITY');
    const equity = amountFor('EQUITY');
    const cashBalance = ['1000', '1010', '1020'].reduce((sum, code) => {
      const account = trialBalance.find((item: any) => item.code === code);
      return sum + (account ? account.debitBalance - account.creditBalance : 0);
    }, 0);
    return {
      data: {
        accounts,
        journals: journals.slice().sort((a: any, b: any) => String(b.date).localeCompare(String(a.date))).slice(0, 100),
        trialBalance,
        profitAndLoss: { income, expenses, netProfit: income - expenses },
        balanceSheet: { assets, liabilities, equity: equity + income - expenses },
        cashbook: { cashBalance },
        openingBalance: journals.find((j: any) => j.sourceType === 'OPENING_BALANCE') || null,
        postedJournalCount: journals.length,
      },
    };
  }

  if (route === 'POST /api/accounting/opening-balances') {
    const existingJournals = await listTenant(userId, 'journal_entries', 500);
    if (existingJournals.some((j: any) => j.sourceType === 'OPENING_BALANCE')) {
      throw new ApiError(
        'Opening balances have already been posted. Contact an authorised accountant to arrange a correction journal.',
        409
      );
    }
    const effectiveDate = textField(body.effectiveDate, 10);
    const parsedOpeningDate = new Date(effectiveDate + 'T00:00:00.000Z');
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) ||
      Number.isNaN(parsedOpeningDate.getTime()) ||
      parsedOpeningDate.toISOString().slice(0, 10) !== effectiveDate
    ) {
      throw new ApiError('Enter a valid opening balance date.', 400);
    }
    if (!Array.isArray(body.balances)) throw new ApiError('Enter opening balances for at least one account.', 400);
    const accounts = await ensureAccountingAccounts(userId, true);
    const seen = new Set<string>();
    const lines: Array<{ accountCode: string; debit?: number; credit?: number }> = [];
    let totalAssets = 0;
    let totalLiabilities = 0;
    for (const raw of body.balances as Array<Record<string, unknown>>) {
      const accountCode = textField(raw.accountCode, 10);
      const amount = Number(raw.amount);
      if (!accountCode || !Number.isFinite(amount) || amount < 0) {
        throw new ApiError('Each opening balance must have a valid account and a non-negative amount.', 400);
      }
      if (seen.has(accountCode)) throw new ApiError('An account appears more than once in the opening balance list.', 400);
      seen.add(accountCode);
      if (amount === 0) continue;
      const account = accounts.find((item: any) => item.code === accountCode && item.active !== false);
      if (!account || !['ASSET', 'LIABILITY'].includes(account.type)) {
        throw new ApiError('Opening balances can only be entered for active asset and liability accounts.', 400);
      }
      const rounded = Math.round(amount * 100) / 100;
      if (account.type === 'ASSET') {
        totalAssets += rounded;
        lines.push({ accountCode, debit: rounded });
      } else {
        totalLiabilities += rounded;
        lines.push({ accountCode, credit: rounded });
      }
    }
    totalAssets = Math.round(totalAssets * 100) / 100;
    totalLiabilities = Math.round(totalLiabilities * 100) / 100;
    if (lines.length === 0) throw new ApiError('Enter at least one non-zero asset or liability balance.', 400);
    const ownerEquity = Math.round((totalAssets - totalLiabilities) * 100) / 100;
    if (ownerEquity > 0) lines.push({ accountCode: '3000', credit: ownerEquity });
    if (ownerEquity < 0) lines.push({ accountCode: '3000', debit: Math.abs(ownerEquity) });
    const journal = await postJournal(userId, {
      sourceType: 'OPENING_BALANCE',
      sourceId: 'initial',
      reference: 'OPENING-' + effectiveDate.replace(/-/g, ''),
      description: 'Business opening balances as at ' + effectiveDate,
      date: effectiveDate,
      lines,
    });
    return { data: { openingBalance: journal } };
  }

  if (route === 'POST /api/accounting/expenses') {
    const description = textField(body.description, 180);
    const amount = Number(body.amount);
    const accountCode = textField(body.accountCode, 10);
    const paymentMethod = textField(body.paymentMethod, 20).toUpperCase();
    if (
      !description ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !['5100', '5110', '5120', '5130', '5140', '5150', '5160', '5190'].includes(accountCode) ||
      !['CASH', 'MPESA', 'BANK'].includes(paymentMethod)
    ) {
      throw new ApiError('Enter a description, positive amount, expense category and valid payment account.', 400);
    }
    const expense = await addTenant(userId, 'expenses', {
      description,
      amount: Math.round(amount * 100) / 100,
      accountCode,
      paymentMethod,
      reference: textField(body.reference, 100),
      notes: textField(body.notes, 300),
      date: textField(body.date, 20) || new Date().toISOString().slice(0, 10),
      status: 'POSTED',
    });
    await postJournal(userId, {
      sourceType: 'EXPENSE',
      sourceId: expense.id,
      reference: expense.reference || expense.id,
      description: 'Expense: ' + description,
      lines: [
        { accountCode, debit: expense.amount },
        { accountCode: cashAccountCode(paymentMethod), credit: expense.amount },
      ],
    });
    return { data: { expense } };
  }

  if (route === 'POST /api/accounting/cashbook') {
    const direction = textField(body.direction, 20).toUpperCase();
    const description = textField(body.description, 180);
    const amount = Number(body.amount);
    const cashMethod = textField(body.paymentMethod, 20).toUpperCase();
    const offsetCode = textField(body.accountCode, 10);
    if (
      !['RECEIPT', 'PAYMENT'].includes(direction) ||
      !description ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !['CASH', 'MPESA', 'BANK'].includes(cashMethod)
    ) {
      throw new ApiError('Enter a valid cashbook direction, description, amount and cash/bank account.', 400);
    }
    const accounts = await ensureAccountingAccounts(userId, true);
    const offset = accounts.find(
      (a: any) => a.code === offsetCode && a.active !== false && a.code !== cashAccountCode(cashMethod)
    );
    if (!offset) throw new ApiError('Select a valid offset account different from the cash/bank account.', 400);
    const record = await addTenant(userId, 'cashbook_entries', {
      direction,
      description,
      amount: Math.round(amount * 100) / 100,
      paymentMethod: cashMethod,
      accountCode: offsetCode,
      reference: textField(body.reference, 100),
      date: textField(body.date, 20) || new Date().toISOString().slice(0, 10),
    });
    const cashCode = cashAccountCode(cashMethod);
    await postJournal(userId, {
      sourceType: 'CASHBOOK',
      sourceId: record.id,
      reference: record.reference || record.id,
      description: `Cashbook ${direction.toLowerCase()}: ${description}`,
      lines:
        direction === 'RECEIPT'
          ? [
              { accountCode: cashCode, debit: record.amount },
              { accountCode: offsetCode, credit: record.amount },
            ]
          : [
              { accountCode: offsetCode, debit: record.amount },
              { accountCode: cashCode, credit: record.amount },
            ],
    });
    return { data: { entry: record } };
  }

  throw new ApiError(`Unsupported route: ${route}`, 404);
}
