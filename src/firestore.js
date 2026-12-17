// Firestore vía REST con cuenta de servicio (JWT firmado con WebCrypto).
// Mismo patrón que VerifiedModels-Cloudflare (rama restore/firebase-original).
// Sin firebase-admin: no corre en Workers.

let tokenCache = { token: null, expires: 0, key: '' };

function b64url(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const enc = s => encodeURIComponent(String(s));

export function normalizePrivateKey(raw) {
  return String(raw || '').trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/\\r/g, '')
    .replace(/\\n/g, '\n');
}

function firestoreValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(firestoreValue) } };
  if (typeof v === 'object') {
    return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, firestoreValue(x)])) } };
  }
  return { stringValue: String(v) };
}
function fromValue(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) return fromFields(v.mapValue.fields || {});
  return null;
}
const fromFields = fields => Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [k, fromValue(v)]));
const toFields = data => Object.fromEntries(
  Object.entries(data || {}).filter(([, v]) => v !== undefined).map(([k, v]) => [k, firestoreValue(v)])
);

export function createFirestore(env) {
  const projectId = env.FIREBASE_PROJECT_ID;
  const clientEmail = env.FIREBASE_CLIENT_EMAIL;
  const privateKey = normalizePrivateKey(env.FIREBASE_PRIVATE_KEY);
  const configured = Boolean(projectId && clientEmail && privateKey);

  async function accessToken() {
    if (!configured) throw new Error('Faltan FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL o FIREBASE_PRIVATE_KEY.');
    const cacheKey = clientEmail;
    if (tokenCache.token && tokenCache.key === cacheKey && Date.now() < tokenCache.expires - 60000) {
      return tokenCache.token;
    }
    const header = b64url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
    const now = Math.floor(Date.now() / 1000);
    const payload = b64url(new TextEncoder().encode(JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now, exp: now + 3600
    })));
    const pem = privateKey.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
    const bytes = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey(
      'pkcs8', bytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']
    );
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(header + '.' + payload));
    const assertion = header + '.' + payload + '.' + b64url(sig);
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + encodeURIComponent(assertion)
    });
    if (!res.ok) throw new Error('Firebase OAuth ' + res.status + ': ' + (await res.text()).slice(0, 300));
    const data = await res.json();
    tokenCache = { token: data.access_token, expires: Date.now() + Number(data.expires_in || 3600) * 1000, key: cacheKey };
    return data.access_token;
  }

  const base = () => 'https://firestore.googleapis.com/v1/projects/' + enc(projectId) + '/databases/(default)/documents';

  async function fs(path, init = {}) {
    const token = await accessToken();
    const res = await fetch(base() + '/' + path, {
      ...init,
      headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(init.headers || {}) }
    });
    if (!res.ok) throw new Error('Firestore ' + res.status + ': ' + (await res.text()).slice(0, 300));
    if (res.status === 204) return null;
    return res.json();
  }

  async function getDoc(collection, id) {
    try {
      const d = await fs(collection + '/' + enc(id));
      return d && d.name ? { id: String(id), ...fromFields(d.fields) } : null;
    } catch (e) {
      if (String(e.message).startsWith('Firestore 404')) return null;
      throw e;
    }
  }

  // Merge real con updateMask: no pisa campos que no vienen en data.
  async function setDoc(collection, id, data) {
    const fields = toFields(data);
    const mask = Object.keys(fields).map(k => 'updateMask.fieldPaths=' + enc(k)).join('&');
    return fs(collection + '/' + enc(id) + (mask ? '?' + mask : ''), {
      method: 'PATCH',
      body: JSON.stringify({ fields })
    });
  }

  async function listDocs(collection, pageSize = 500) {
    const token = await accessToken();
    const out = [];
    let pageToken = null;
    do {
      const url = base() + '/' + collection + '?pageSize=' + pageSize +
        (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
      const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
      if (!res.ok) throw new Error('Firestore ' + res.status + ': ' + (await res.text()).slice(0, 300));
      const data = await res.json();
      for (const d of data.documents || []) {
        out.push({ id: decodeURIComponent(d.name.split('/').pop()), ...fromFields(d.fields) });
      }
      pageToken = data.nextPageToken || null;
    } while (pageToken);
    return out;
  }

  return { configured, getDoc, setDoc, listDocs };
}
