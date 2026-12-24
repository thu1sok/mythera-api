/**
 * ¿Alguna ficha guarda algo que ya no está en el compendio? SOLO LEE.
 *
 *   npm run check:sheets
 *
 * Mira la base de MONGODB_URI (la del .env, si no se le pasa otra). Las
 * habilidades y herramientas salen del código de esta rama, así que se puede
 * pasar ANTES de desplegar un cambio del catálogo. Termina con código 1 si
 * encuentra algo.
 *
 * No arranca la API a propósito: al arrancar sincroniza el compendio, y eso
 * escribe.
 */
import 'dotenv/config';
import { createConnection } from 'mongoose';
import { checkSheets, reportLines } from '../src/character-sheets/sheet-check';

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Falta MONGODB_URI');
  const connection = await createConnection(uri, {
    serverSelectionTimeoutMS: 10000,
    family: 4,
    autoCreate: false,
    autoIndex: false,
  }).asPromise();
  try {
    console.log(`Base: ${connection.host}/${connection.name}`);
    const report = await checkSheets(connection);
    for (const line of reportLines(report)) console.log(`- ${line}`);
    console.log(`${report.affected.length} de ${report.total} fichas guardan algo que ya no existe.`);
    if (report.affected.length) process.exitCode = 1;
  } finally {
    await connection.close();
  }
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 2;
});
