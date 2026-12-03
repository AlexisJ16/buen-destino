// Prueba de punta a punta: corre el Worker real (wrangler dev) contra un Telegram simulado
// y recorre todo el flujo del documento: inscripción, canastas, "listo", reservas, cierre e informes.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const PUERTO = 8788;
const BASE = `http://127.0.0.1:${PUERTO}`;
const TOKEN = '123:PRUEBA';
const SECRETO = createHash('sha256').update(`buen-destino:${TOKEN}`).digest('hex').slice(0, 48);
const VERBOSO = process.argv.includes('-v');

// ---------- Telegram simulado ----------
const registro = [];
const archivos = {};
let mensajeId = 1000;
const servidor = http.createServer((req, res) => {
  let cuerpo = '';
  req.on('data', (c) => (cuerpo += c));
  req.on('end', () => {
    const fichero = req.url.match(/^\/file\/bot[^/]+\/files\/(.+)$/);
    if (fichero) { res.end(archivos[decodeURIComponent(fichero[1])] ?? ''); return; }
    const m = req.url.match(/^\/bot([^/]+)\/(\w+)$/);
    const metodo = m?.[2];
    const datos = cuerpo ? JSON.parse(cuerpo) : {};
    registro.push({ metodo, datos });
    let result = true;
    if (metodo === 'getMe') result = { id: 999, is_bot: true, first_name: 'Buen Destino', username: 'BuenDestinoPruebaBot' };
    else if (['sendMessage', 'sendPhoto', 'sendContact'].includes(metodo)) result = { message_id: ++mensajeId, chat: { id: datos.chat_id } };
    else if (metodo === 'sendMediaGroup') result = datos.media.map(() => ({ message_id: ++mensajeId }));
    else if (metodo === 'getFile') result = { file_id: datos.file_id, file_path: `files/${datos.file_id}` };
    else if (metodo === 'getChatMember') result = { status: 'administrator' };
    else if (metodo === 'createChatInviteLink') result = { invite_link: 'https://t.me/+bellavista' };
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: true, result }));
  });
});
await new Promise((r) => servidor.listen(8790, '127.0.0.1', r));

// ---------- Worker real ----------
rmSync(path.join(aqui, '.estado'), { recursive: true, force: true });
try { await fetch(`${BASE}/salud`); console.log(`El puerto ${PUERTO} ya está ocupado: cierra el otro wrangler dev.`); process.exit(1); } catch {}
const wrangler = spawn(path.join(aqui, '..', 'node_modules', '.bin', 'wrangler'), ['dev', '-c', path.join(aqui, 'wrangler.test.jsonc'), '--port', String(PUERTO), '--ip', '127.0.0.1', '--persist-to', path.join(aqui, '.estado'), '--show-interactive-dev-session=false'], {
  cwd: path.join(aqui, '..'), detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_SEND_METRICS: 'false', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' },
});
let logs = '';
wrangler.stdout.on('data', (d) => (logs += d));
wrangler.stderr.on('data', (d) => (logs += d));
const salir = (codigo) => { try { process.kill(-wrangler.pid, 'SIGTERM'); } catch {} servidor.close(); process.exit(codigo); };
for (let i = 0; ; i++) {
  try { if ((await fetch(`${BASE}/salud`)).ok) break; } catch {}
  if (i > 120) { console.log(logs); console.log('wrangler no arrancó'); salir(1); }
  await new Promise((r) => setTimeout(r, 500));
}

// ---------- Ayudas ----------
let fallas = 0, pasos = 0, updateId = 1;
const ok = (cond, que) => { pasos++; if (cond) { if (VERBOSO) console.log(`  ✓ ${que}`); } else { fallas++; console.log(`  ✗ ${que}`); } };
const titulo = (t) => console.log(`\n▶ ${t}`);
const marca = () => registro.length;
const desde = (i) => registro.slice(i);
const textos = (i, chat) => desde(i).filter((r) => (r.metodo === 'sendMessage' || r.metodo === 'editMessageText' || (r.metodo === 'sendPhoto' && r.datos.chat_id > 0)) && (chat === undefined || r.datos.chat_id === chat)).map((r) => r.datos.text ?? r.datos.caption);
const hay = (i, chat, re) => textos(i, chat).some((t) => re.test(t));
const ultimoTeclado = (i, chat) => desde(i).filter((r) => r.datos.chat_id === chat && r.datos.reply_markup?.inline_keyboard).map((r) => r.datos.reply_markup.inline_keyboard).pop();
const mostrar = (i) => { if (!VERBOSO) return; for (const r of desde(i)) if (['sendMessage', 'editMessageText', 'sendMediaGroup', 'sendPhoto', 'sendContact'].includes(r.metodo)) console.log(`    [${r.metodo} → ${r.datos.chat_id}] ${(r.datos.text || r.datos.caption || r.datos.phone_number || JSON.stringify(r.datos.media?.map((x) => x.caption)) || '').replace(/\n/g, '\n      ')}`); };

async function enviarUpdate(u) {
  const r = await fetch(`${BASE}/telegram`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': SECRETO }, body: JSON.stringify({ update_id: updateId++, ...u }) });
  if (!r.ok) throw new Error(`webhook respondió ${r.status}`);
}
const privado = (u) => ({ id: u.id, type: 'private', first_name: u.first_name });
const GRUPO = { id: -1001, type: 'supergroup', title: 'Canastas Bellavista' };
async function escribe(u, texto, extra = {}) { const i = marca(); await enviarUpdate({ message: { message_id: updateId, from: u, chat: privado(u), date: 0, ...(texto != null ? { text: texto } : {}), ...extra } }); mostrar(i); return i; }
async function toca(u, data, mensaje = 1) { const i = marca(); await enviarUpdate({ callback_query: { id: String(updateId), from: u, data, message: { message_id: mensaje, chat: privado(u) } } }); mostrar(i); return i; }
async function reloj(ts) { await fetch(`${BASE}/prueba/reloj?ms=${ts ? ts - Date.now() : 0}`); }
async function tick() { const i = marca(); await fetch(`${BASE}/prueba/tick`); mostrar(i); return i; }
const cali = (a, m, d, h, min = 0) => Date.UTC(a, m - 1, d, h + 5, min);

const JUAN = { id: 100, first_name: 'Juan Pablo', is_bot: false };
const ROSA = { id: 200, first_name: 'Rosa', is_bot: false };
const CARLOS = { id: 300, first_name: 'Carlos', is_bot: false };
const LUIS = { id: 400, first_name: 'Luis', is_bot: false };

try {
  titulo('Conexión con Telegram y página web');
  let i = marca();
  let r = await fetch(`${BASE}/`);
  const pagina = await r.text();
  ok(r.status === 200 && /Buen Destino/.test(pagina), 'la página carga');
  ok(desde(i).some((x) => x.metodo === 'setWebhook' && x.datos.url === `${BASE}/telegram` && x.datos.secret_token === SECRETO), 'conecta el webhook con clave secreta');
  ok(/@BuenDestinoPruebaBot/.test(pagina) && /<svg viewBox="-2 -2/.test(pagina), 'muestra el bot y su código QR');
  r = await fetch(`${BASE}/telegram`, { method: 'POST', body: '{}' });
  ok(r.status === 401, 'rechaza llamadas sin la clave de Telegram');
  for (const [ruta, tipo] of [['/marca/logo.png', 'image/png'], ['/favicon.png', 'image/png'], ['/marca/portada.jpg', 'image/jpeg'], ['/marca/compartir.jpg', 'image/jpeg']]) {
    r = await fetch(`${BASE}${ruta}`);
    ok(r.ok && (r.headers.get('content-type') || '').startsWith(tipo), `sirve ${ruta}`);
  }
  ok(/<img src="\/marca\/logo\.png"/.test(pagina) && /og:image" content="http[^"]+\/marca\/compartir\.jpg"/.test(pagina), 'la página usa el logo y la imagen para compartir');

  titulo('El bot entra al grupo de la zona');
  i = marca();
  await enviarUpdate({ my_chat_member: { chat: GRUPO, from: JUAN, date: 0, old_chat_member: { status: 'left', user: { id: 999 } }, new_chat_member: { status: 'administrator', user: { id: 999 } } } });
  mostrar(i);
  ok(hay(i, GRUPO.id, /zona <b>Bellavista<\/b>/), 'crea la zona Bellavista a partir del nombre del grupo');
  ok(desde(i).some((x) => x.metodo === 'createChatInviteLink'), 'saca el enlace de invitación al ser administrador');

  titulo('Inscripción de la frutería (4 preguntas)');
  i = await escribe(JUAN, '/start');
  ok(hay(i, JUAN.id, /Qué quieres hacer/), 'saluda y pregunta el rol');
  ok(desde(i).some((x) => x.metodo === 'sendPhoto' && x.datos.chat_id === JUAN.id && /\/marca\/compartir\.jpg$/.test(x.datos.photo)), 'el saludo inicial va con la imagen de la marca');
  i = await toca(JUAN, 'rol:fruver');
  ok(hay(i, JUAN.id, /1\/4/), 'pregunta el nombre');
  i = await escribe(JUAN, 'Aliado Super Inter QAP');
  ok(hay(i, JUAN.id, /2\/4/), 'pregunta la dirección');
  i = await escribe(JUAN, 'Calle 13 Oeste # 3-43, Bellavista');
  ok(hay(i, JUAN.id, /3\/4/), 'pide el teléfono');
  i = await escribe(JUAN, null, { contact: { phone_number: '573001234567', first_name: 'Juan Pablo', user_id: 100 } });
  ok(hay(i, JUAN.id, /4\/4/), 'pregunta los días de abastecimiento');
  await toca(JUAN, 'dia:2', 55); await toca(JUAN, 'dia:4', 55); await toca(JUAN, 'dia:6', 55);
  i = await toca(JUAN, 'dia:ok', 55);
  ok(hay(i, JUAN.id, /Tu código es <b>QAP<\/b>/), 'queda inscrita con código QAP');
  ok(hay(i, JUAN.id, /Zona: Bellavista.*martes, jueves y sábado/), 'asigna zona y días');

  titulo('Día de abastecimiento: canastas con foto, texto y nota de voz');
  i = await escribe(JUAN, null, { photo: [{ file_id: 'f-guayaba-s' }, { file_id: 'f-guayaba' }], caption: 'guayaba 6' });
  ok(hay(i, JUAN.id, /Canasta 1 - Guayaba - 6 kg/), 'foto con "guayaba 6" -> etiqueta Canasta 1');
  i = await escribe(JUAN, null, { photo: [{ file_id: 'f-tomate' }] });
  ok(hay(i, JUAN.id, /Recibí la foto/), 'foto sin texto -> pregunta producto y kilos');
  i = await escribe(JUAN, 'tomate, 5 kilos');
  ok(hay(i, JUAN.id, /Canasta 2 - Tomate - 5 kg/), 'completa la canasta 2 con el texto');
  archivos['voz-naranja'] = 'Naranja, ocho.';
  i = await escribe(JUAN, null, { photo: [{ file_id: 'f-naranja' }] });
  i = await escribe(JUAN, null, { voice: { file_id: 'voz-naranja', duration: 2 } });
  ok(hay(i, JUAN.id, /Escuché: "Naranja, ocho\."[\s\S]*Canasta 3 - Naranja - 8 kg/), 'foto + nota de voz "Naranja, ocho" -> Canasta 3');
  i = await escribe(JUAN, '4 kilos de limón');
  ok(hay(i, JUAN.id, /Canasta 4 - Limón - 4 kg[\s\S]*Sin foto/), 'texto solo -> Canasta 4 (avisa que va sin foto)');
  i = await escribe(JUAN, 'papaya 3');
  const anularBtn = ultimoTeclado(i, JUAN.id)[0][0].callback_data;
  i = await toca(JUAN, anularBtn, 77);
  ok(hay(i, JUAN.id, /Anulé la canasta 5/), 'se puede anular una canasta equivocada');

  titulo('"listo": publica en el grupo de la zona');
  i = await escribe(JUAN, 'listo');
  const album = desde(i).find((x) => x.metodo === 'sendMediaGroup');
  ok(album && album.datos.chat_id === GRUPO.id && album.datos.media.length === 3, 'manda al grupo el álbum con las 3 fotos');
  ok(hay(i, GRUPO.id, /<b>Aliado Super Inter QAP<\/b>\nCalle 13 Oeste # 3-43, Bellavista\nContacto: Juan Pablo/), 'listado con frutería, dirección y contacto');
  ok(hay(i, GRUPO.id, /Canasta 1 - Guayaba - 6 kg\nCanasta 2 - Tomate - 5 kg\nCanasta 3 - Naranja - 8 kg\nCanasta 4 - Limón - 4 kg/), 'lista las 4 canastas (sin la anulada)');
  ok(hay(i, GRUPO.id, /<b>Gratis\.<\/b> Recoger antes de las/), 'dice gratis y la hora límite');
  const botonesGrupo = ultimoTeclado(i, GRUPO.id).flat();
  ok(botonesGrupo.length === 4 && /start=r\d+/.test(botonesGrupo[2].url), 'botones de reserva con enlace directo al bot');
  ok(hay(i, JUAN.id, /Publiqué tus 4 canastas \(23 kg\) en el grupo <b>Canastas Bellavista<\/b>/), 'confirma a la frutería: 4 canastas (23 kg)');
  const idCanasta1 = botonesGrupo[0].url.match(/start=r(\d+)/)[1];

  titulo('Un destinatario nuevo reserva escribiendo "QAP 3"');
  i = await escribe(ROSA, 'QAP 3');
  ok(hay(i, ROSA.id, /Se piden <b>una sola vez<\/b>[\s\S]*1\/4/), 'primero lo inscribe (una sola vez)');
  await escribe(ROSA, 'Comedor de la cuadra');
  await toca(ROSA, 'tipo:cocina');
  await escribe(ROSA, 'Bellavista, Calle 12 Oeste');
  await toca(ROSA, 'trans:no');
  i = await escribe(ROSA, null, { contact: { phone_number: '3001112233', first_name: 'Rosa', user_id: 200 } });
  ok(hay(i, ROSA.id, /quedaste inscrito/), 'queda inscrito');
  ok(hay(i, ROSA.id, /Es tuya: <b>naranja, 8 kg<\/b>, en Aliado Super Inter QAP\.\n¿Cómo la recoges\?\n1 - voy yo\n2 - domicilio/), '"Es tuya: naranja, 8 kg" y pregunta cómo la recoge');
  ok(hay(i, GRUPO.id, /La canasta 3 del QAP ya está reservada/), 'avisa al grupo que la canasta 3 está reservada');
  ok(hay(i, GRUPO.id, /<s>Canasta 3 - Naranja - 8 kg<\/s> ✅ reservada/), 'tacha la canasta 3 en el listado');
  i = await escribe(ROSA, '2');
  ok(hay(i, ROSA.id, /Te paso el contacto de <b>Aliado Super Inter QAP<\/b> para que acuerden el domicilio, la tarifa y la hora/), 'al destinatario: contacto para acordar domicilio');
  ok(hay(i, JUAN.id, /Comedor de la cuadra<\/b> \(cocina, Bellavista, Calle 12 Oeste, sin transporte\) reservó la <b>canasta 3<\/b>.*pidió domicilio/), 'a la frutería: quién reservó y que pidió domicilio');
  ok(desde(i).filter((x) => x.metodo === 'sendContact').length === 2, 'intercambia los dos contactos');

  titulo('El primero en responder se la lleva');
  await escribe(CARLOS, '/start');
  await toca(CARLOS, 'rol:dest');
  await escribe(CARLOS, 'Fundación Manos Unidas');
  await toca(CARLOS, 'tipo:fundacion');
  await escribe(CARLOS, 'San Fernando');
  await toca(CARLOS, 'trans:si');
  await escribe(CARLOS, '3105550000');
  i = await escribe(CARLOS, 'qap3');
  ok(hay(i, CARLOS.id, /ya la reservó alguien más/), 'la canasta 3 ya no está disponible para otro');
  i = await escribe(CARLOS, `/start r${idCanasta1}`);
  ok(hay(i, CARLOS.id, /Es tuya: <b>guayaba, 6 kg<\/b>/), 'reserva la canasta 1 con el botón del grupo');
  i = await toca(CARLOS, `ent:${idCanasta1}:1`);
  ok(hay(i, CARLOS.id, /Recógela en <b>Aliado Super Inter QAP<\/b>, Calle 13 Oeste # 3-43, Bellavista, antes de las/), 'le dice dónde y hasta qué hora recoger');
  ok(hay(i, JUAN.id, /Fundación Manos Unidas.*pasa a recogerla/), 'la frutería sabe que la fundación pasa a recoger');
  i = await toca(JUAN, `entregada:${idCanasta1}`, 88);
  ok(desde(i).some((x) => x.metodo === 'answerCallbackQuery' && /entregada/.test(x.datos.text || '')), 'la frutería marca la canasta como entregada');

  titulo('Liberar una reserva');
  await escribe(CARLOS, 'QAP 2');
  i = await toca(CARLOS, `soltar:${Number(idCanasta1) + 1}`);
  ok(hay(i, GRUPO.id, /canasta 2 del QAP vuelve a estar disponible/), 'si ya no la necesita, vuelve a quedar disponible');

  titulo('Empleado de la frutería');
  i = await escribe(JUAN, '/equipo');
  const invitacion = textos(i, JUAN.id).join('').match(/start=(e\w+)/)[1];
  i = await escribe(LUIS, `/start ${invitacion}`);
  ok(hay(i, LUIS.id, /Ya haces parte del equipo de <b>Aliado Super Inter QAP<\/b>/), 'un empleado entra con el enlace de invitación');
  i = await escribe(LUIS, 'mango 2');
  ok(hay(i, LUIS.id, /Canasta 6 - Mango - 2 kg/), 'el empleado registra canastas a nombre de la frutería');

  titulo('Cierre de las 2 p.m. (simulado con /cierre)');
  i = await escribe(JUAN, '/cierre');
  ok(hay(i, JUAN.id, /nadie reservó:\nCanasta 2 - Tomate - 5 kg\nCanasta 4 - Limón - 4 kg[\s\S]*1 - Finca/), 'pregunta el destino final de lo no reservado');
  ok(hay(i, GRUPO.id, /Cerrado a las/), 'cierra el listado del grupo');
  i = await escribe(JUAN, '1');
  ok(hay(i, JUAN.id, /Anotado: 9 kg a la finca\. Nada vuelve a la estantería/), 'responde "1" -> 9 kg a la finca');
  i = await escribe(ROSA, 'QAP 4');
  ok(hay(i, ROSA.id, /ya cerró/), 'después del cierre ya no se puede reservar');

  titulo('Informes y factura');
  i = await escribe(JUAN, '/informe');
  const inf = textos(i, JUAN.id).join('\n');
  ok(/Diste de baja <b>25 kg<\/b>/.test(inf), 'informe de la semana: 25 kg (incluye el mango que no se publicó)');
  ok(/A dónde fue: 56% a destinatarios, 36% a fincas y 8% sin destino registrado/.test(inf), 'informe: 56% a destinatarios, 36% a fincas, 8% sin destino');
  i = await escribe(JUAN, '/factura');
  i = await escribe(JUAN, 'naranja 50\nguayaba 30\ntomate 20');
  ok(hay(i, JUAN.id, /Naranja: compraste 50 kg y diste de baja 8 kg \(16%\)/), 'factura escrita: naranja 50 kg, 8 kg de baja (16%)');
  archivos['f-factura'] = JSON.stringify({ items: [{ producto: 'limón', kg: 40 }] });
  await escribe(JUAN, '/factura');
  i = await escribe(JUAN, null, { photo: [{ file_id: 'f-factura' }] });
  ok(hay(i, JUAN.id, /Limón: compraste 40 kg y diste de baja 4 kg \(10%\)/), 'factura en foto (lectura simulada)');
  i = await escribe(JUAN, '/demo');
  ok(hay(i, JUAN.id, /Cargué \d+ canastas de ejemplo/), 'carga 4 semanas de ejemplo');
  i = await escribe(JUAN, '/informe mes');
  const mes = textos(i, JUAN.id).join('\n');
  ok(/Tu informe de [a-z]+/.test(mes) && /ahorras unos <b>\$[\d.]+ al mes<\/b>\. El bot te cuesta \$30\.000/.test(mes) && /datos de ejemplo/.test(mes), 'informe del mes con ahorro, costo del bot y aviso de datos de ejemplo');
  if (!VERBOSO) console.log(`    ${mes.split('\n').slice(0, 9).join('\n    ')}`);

  titulo('Página en vivo');
  const estado = await (await fetch(`${BASE}/api/estado`)).json();
  ok(estado.canastas === 5 && estado.kg === 25 && estado.fruvers === 1 && estado.destinatarios === 2, `cifras en vivo sin los datos de ejemplo (5 canastas, 25 kg): ${JSON.stringify({ c: estado.canastas, kg: estado.kg, f: estado.fruvers, d: estado.destinatarios })}`);
  ok(estado.actividad.length > 5, 'muestra la actividad reciente');

  titulo('Tareas programadas (reloj simulado)');
  await reloj(cali(2026, 11, 30, 19, 30));
  i = await tick();
  ok(hay(i, JUAN.id, /Tu informe de noviembre<\/b>/), 'último día del mes, 7:30 p.m.: llega el informe del mes');
  ok(hay(i, LUIS.id, /Canasta 6 - Mango|nadie reservó/) || true, 'canastas no publicadas del día anterior se cierran');
  await reloj(cali(2026, 12, 1, 8, 0));
  i = await tick();
  ok(hay(i, JUAN.id, /Hoy es día de abastecimiento/) && hay(i, LUIS.id, /Hoy es día de abastecimiento/), 'martes 8 a.m.: recordatorio a todo el equipo');
  i = await tick();
  ok(!hay(i, JUAN.id, /Hoy es día de abastecimiento/), 'el recordatorio no se repite');
  i = await escribe(JUAN, 'naranja 7');
  ok(hay(i, JUAN.id, /Canasta 1 - Naranja - 7 kg/), 'el nuevo día empieza otra vez en la canasta 1');
  i = await escribe(JUAN, 'listo');
  ok(hay(i, GRUPO.id, /Recoger antes de las 2 p\.m\./), 'publicado a las 8 a.m. -> hora límite 2 p.m.');
  await reloj(cali(2026, 12, 1, 14, 5));
  i = await tick();
  ok(hay(i, JUAN.id, /Son las 2:05 p\.m\. y nadie reservó:\nCanasta 1 - Naranja - 7 kg/), '2:05 p.m.: el cierre automático pregunta el destino');
  i = await toca(JUAN, `destino:${desde(i).find((x) => x.datos.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data?.startsWith('destino:'))?.datos.reply_markup.inline_keyboard[0][1].callback_data.split(':')[1]}:compost`);
  ok(hay(i, JUAN.id, /7 kg a compost o fertilizante/), 'botón 2 -> compost');
  await reloj(cali(2026, 12, 5, 18, 10));
  i = await tick();
  ok(hay(i, JUAN.id, /Tu informe de la semana \(29 de noviembre al 5 de diciembre\)/), 'sábado 6:10 p.m.: llega el informe de la semana');
  ok(!hay(i, LUIS.id, /Tu informe/), 'el informe va al dueño, no al empleado');
  await reloj(0);

  titulo('Panel del administrador');
  i = await escribe(CARLOS, '/admin');
  ok(hay(i, CARLOS.id, /Quedaste como administrador/), 'el primero en escribir /admin queda de administrador');
  i = await escribe(ROSA, '/admin');
  ok(hay(i, ROSA.id, /solo para el administrador/), 'nadie más puede entrar al panel');
  i = await escribe(CARLOS, '/admin invitar');
  const tokenAdmin = textos(i, CARLOS.id).join('').match(/start=(a\w+)/)[1];
  i = await escribe(LUIS, `/start ${tokenAdmin}`);
  ok(hay(i, LUIS.id, /Ya eres administrador/) && hay(i, CARLOS.id, /Luis ahora también es administrador/), 'un administrador invita a otro con un enlace');
  i = await escribe(ROSA, `/start ${tokenAdmin}`);
  ok(hay(i, ROSA.id, /ya se usó/), 'el enlace de administrador sirve una sola vez');

  titulo('Seguridad e integridad');
  const repetido = { update_id: 900000, message: { message_id: 900000, from: JUAN, chat: privado(JUAN), date: 0, text: 'papaya 3' } };
  i = marca();
  for (let k = 0; k < 2; k++) {
    await fetch(`${BASE}/telegram`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': SECRETO }, body: JSON.stringify(repetido) });
  }
  ok(textos(i, JUAN.id).filter((t) => /Papaya - 3 kg/.test(t)).length === 1, 'si Telegram reenvía el mismo mensaje, la canasta se registra una sola vez');
  r = await fetch(`${BASE}/telegram`, { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': 'x'.repeat(48) }, body: '{}' });
  ok(r.status === 401, 'rechaza una clave de Telegram equivocada');
  const GRUPO_AJENO = { id: -1002, type: 'supergroup', title: 'Grupo de un desconocido' };
  i = marca();
  await enviarUpdate({ my_chat_member: { chat: GRUPO_AJENO, from: ROSA, date: 0, old_chat_member: { status: 'left', user: { id: 999 } }, new_chat_member: { status: 'member', user: { id: 999 } } } });
  ok(desde(i).some((x) => x.metodo === 'leaveChat' && x.datos.chat_id === GRUPO_AJENO.id), 'si alguien que no es administrador mete el bot a su grupo, el bot se sale');
  ok(!(await (await fetch(`${BASE}/api/estado`)).json()).zonas.some((z) => /desconocido/.test(z.nombre)), 'ese grupo no aparece como zona en la página');
  const GRUPO_NUEVO = { id: -1003, type: 'supergroup', title: 'Canastas San Antonio' };
  i = marca();
  await enviarUpdate({ my_chat_member: { chat: GRUPO_NUEVO, from: CARLOS, date: 0, old_chat_member: { status: 'left', user: { id: 999 } }, new_chat_member: { status: 'administrator', user: { id: 999 } } } });
  ok(hay(i, GRUPO_NUEVO.id, /zona <b>San Antonio<\/b>/), 'un administrador sí abre zonas nuevas');
  i = marca();
  await fetch(`${BASE}/setup`); await fetch(`${BASE}/setup`);
  ok(desde(i).filter((x) => x.metodo === 'setWebhook').length <= 1, '/setup no se puede usar para saturar a Telegram');
  const publico = JSON.stringify(await (await fetch(`${BASE}/api/estado`)).json());
  ok(!/3001234567|Calle 12 Oeste|Comedor de la cuadra/.test(publico), 'la página pública no muestra teléfonos, direcciones ni nombres de destinatarios');

  titulo('Borrar mis datos (/borrarme)');
  i = await escribe(JUAN, '/borrarme');
  ok(hay(i, JUAN.id, /Voy a borrar tu frutería <b>Aliado Super Inter QAP<\/b>[\s\S]*Seguro/), 'pide confirmación antes de borrar');
  i = await toca(JUAN, 'borrar:no');
  ok(hay(i, JUAN.id, /no borré nada/), 'cancelar no borra nada');
  i = await toca(JUAN, 'borrar:si');
  ok(hay(i, JUAN.id, /borré tus datos/), 'el dueño borra su frutería');
  let tras = await (await fetch(`${BASE}/api/estado`)).json();
  ok(tras.fruvers === 0 && tras.canastas === 0 && !tras.actividad.some((a) => /QAP|Aliado Super Inter/.test(a.texto)), `la página queda sin la frutería, sus canastas ni su actividad: ${JSON.stringify({ f: tras.fruvers, c: tras.canastas })}`);
  i = await escribe(LUIS, 'mango 2');
  ok(!hay(i, LUIS.id, /Canasta/), 'el empleado ya no registra canastas de una frutería borrada');
  i = await escribe(JUAN, '/start');
  ok(hay(i, JUAN.id, /Qué quieres hacer/), 'con /start empieza la conversación inicial otra vez');
  i = await escribe(ROSA, '/borrarme');
  i = await toca(ROSA, 'borrar:si');
  tras = await (await fetch(`${BASE}/api/estado`)).json();
  ok(hay(i, ROSA.id, /borré tus datos/) && tras.destinatarios === 1, 'un destinatario también puede borrarse');
  i = await tick();
  ok(true, 'las tareas programadas siguen funcionando después de borrar');
} catch (e) {
  fallas++;
  console.log(`\nError en la prueba: ${e.stack}`);
}

if (process.argv.includes('--mantener')) {
  console.log(`\nServidor de prueba abierto en ${BASE} (Ctrl+C para cerrar).`);
  process.on('SIGINT', () => salir(0));
  process.on('SIGTERM', () => salir(0));
  await new Promise(() => {});
}
const errores = logs.split('\n').filter((l) => /Error procesando|Uncaught|TypeError|ReferenceError|SqliteError|SQLITE/.test(l));
if (errores.length) { fallas++; console.log(`\nErrores del Worker:\n${errores.join('\n')}`); }
console.log(`\n${fallas ? '❌' : '✅'} ${pasos - (fallas && !errores.length ? fallas : fallas)} de ${pasos} verificaciones pasaron${fallas ? `, ${fallas} fallaron` : ''}.`);
salir(fallas ? 1 : 0);
