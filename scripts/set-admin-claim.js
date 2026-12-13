require('dotenv').config();

const { admin, isFirebaseReady } = require('../config/firebase');

async function main() {
  const uid = String(process.argv[2] || '').trim();
  if (!uid) {
    console.error('Uso: node scripts/set-admin-claim.js <UID_DE_FIREBASE_AUTH>');
    process.exitCode = 1;
    return;
  }
  if (!isFirebaseReady()) {
    console.error('Firebase Admin no está configurado. Revisa las variables de entorno.');
    process.exitCode = 1;
    return;
  }

  const user = await admin.auth().getUser(uid);
  const claims = { ...(user.customClaims || {}), admin: true };
  await admin.auth().setCustomUserClaims(uid, claims);
  console.log(`Claim admin=true asignado a ${user.email || uid}.`);
  console.log('La persona debe cerrar sesión y volver a entrar en el panel web.');
}

main().catch(error => {
  console.error('No se pudo asignar el claim:', error.message);
  process.exitCode = 1;
});
