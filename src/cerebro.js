// El "cerebro" de Buen Destino: un Durable Object de Cloudflare con su propia base de datos SQLite.
// Todo pasa por aquí en orden, así que "el primero en responder se la lleva" es exacto.

import { DurableObject } from 'cloudflare:workers';
import { Telegram, boton, teclado, quitarTeclado, secretoWebhook } from './telegram.js';
import { leerCanasta, leerCodigo, normalizarCodigo, esListo, esc, kg } from './texto.js';
import { claveDia, inicioDia, horaExacta, DIA } from './tiempo.js';
import * as fruver from './fruver.js';
import * as destinatario from './destinatario.js';
import * as grupo from './grupo.js';
import * as informes from './informes.js';

const ESQUEMA = [
  `CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT)`,
  `CREATE TABLE IF NOT EXISTS zonas (
     id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT, titulo TEXT, chat_id INTEGER UNIQUE,
     invitacion TEXT, activa INTEGER DEFAULT 1, creada_en INTEGER)`,
  `CREATE TABLE IF NOT EXISTS fruvers (
     id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT, codigo TEXT, codigo_norm TEXT UNIQUE,
     direccion TEXT, telefono TEXT, contacto TEXT, dias TEXT, zona_id INTEGER,
     hora_limite INTEGER DEFAULT 14, plan TEXT DEFAULT 'mediana', invitacion TEXT, creado_en INTEGER)`,
  `CREATE TABLE IF NOT EXISTS miembros (
     user_id INTEGER PRIMARY KEY, fruver_id INTEGER, rol TEXT, nombre TEXT, creado_en INTEGER)`,
  `CREATE TABLE IF NOT EXISTS destinatarios (
     user_id INTEGER PRIMARY KEY, nombre TEXT, tipo TEXT, lugar TEXT, transporte INTEGER,
     telefono TEXT, usuario TEXT, creado_en INTEGER)`,
  `CREATE TABLE IF NOT EXISTS canastas (
     id INTEGER PRIMARY KEY AUTOINCREMENT, fruver_id INTEGER, dia TEXT, num INTEGER,
     producto TEXT, producto_clave TEXT, kg REAL, precio INTEGER, foto TEXT, origen TEXT,
     registrado_por INTEGER, creada_en INTEGER, estado TEXT, publicacion_id INTEGER,
     reservado_por INTEGER, reservado_en INTEGER, entrega TEXT, entregada_en INTEGER,
     destino TEXT, destino_detalle TEXT, destino_en INTEGER, demo INTEGER DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS canastas_fruver ON canastas (fruver_id, creada_en)`,
  `CREATE INDEX IF NOT EXISTS canastas_pub ON canastas (publicacion_id)`,
  `CREATE TABLE IF NOT EXISTS publicaciones (
     id INTEGER PRIMARY KEY AUTOINCREMENT, fruver_id INTEGER, zona_id INTEGER, chat_id INTEGER,
     mensaje_id INTEGER, publicada_por INTEGER, publicada_en INTEGER, limite INTEGER, cerrada_en INTEGER)`,
  `CREATE TABLE IF NOT EXISTS estados (user_id INTEGER PRIMARY KEY, datos TEXT, actualizado INTEGER)`,
  `CREATE TABLE IF NOT EXISTS enviados (fruver_id INTEGER, clave TEXT, en INTEGER, PRIMARY KEY (fruver_id, clave))`,
  `CREATE TABLE IF NOT EXISTS precios (fruver_id INTEGER, clave TEXT, precio INTEGER, PRIMARY KEY (fruver_id, clave))`,
  `CREATE TABLE IF NOT EXISTS facturas (id INTEGER PRIMARY KEY AUTOINCREMENT, fruver_id INTEGER, creada_en INTEGER, items TEXT)`,
  `CREATE TABLE IF NOT EXISTS actividad (id INTEGER PRIMARY KEY AUTOINCREMENT, en INTEGER, texto TEXT)`,
  // Mensajes de Telegram ya atendidos: si Telegram reintenta uno, no se registra dos veces.
  `CREATE TABLE IF NOT EXISTS vistos (update_id INTEGER PRIMARY KEY, en INTEGER)`,
];

const NOMBRE_TIPO = { cocina: 'cocina', fundacion: 'fundación', finca: 'finca', restaurante: 'restaurante', hogar: 'cliente' };

const limpiar = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

export class Cerebro extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.sql = ctx.storage.sql;
    this.tg = new Telegram(env);
    for (const s of ESQUEMA) this.sql.exec(s);
  }

  // ---------- Base de datos ----------
  q(s, ...p) { return this.sql.exec(s, ...p.map(limpiar)).toArray(); }
  uno(s, ...p) { return this.q(s, ...p)[0] ?? null; }
  run(s, ...p) { return this.sql.exec(s, ...p.map(limpiar)); }

  ajuste(clave) { return this.uno('SELECT valor FROM ajustes WHERE clave=?', clave)?.valor ?? null; }
  guardarAjuste(clave, valor) { this.run('INSERT OR REPLACE INTO ajustes (clave, valor) VALUES (?, ?)', clave, String(valor)); }

  ahora() {
    const desfase = this.env.MODO_PRUEBA === '1' ? Number(this.ajuste('reloj_desfase') || 0) : 0;
    return Date.now() + desfase;
  }

  estado(uid) {
    const e = this.uno('SELECT datos FROM estados WHERE user_id=?', uid);
    return e ? JSON.parse(e.datos) : null;
  }
  guardarEstado(uid, datos) { this.run('INSERT OR REPLACE INTO estados (user_id, datos, actualizado) VALUES (?, ?, ?)', uid, JSON.stringify(datos), this.ahora()); }
  borrarEstado(uid) { this.run('DELETE FROM estados WHERE user_id=?', uid); }

  actividad(texto) {
    this.run('INSERT INTO actividad (en, texto) VALUES (?, ?)', this.ahora(), texto);
    this.run('DELETE FROM actividad WHERE id NOT IN (SELECT id FROM actividad ORDER BY id DESC LIMIT 50)');
  }

  miembro(uid) { return this.uno('SELECT * FROM miembros WHERE user_id=?', uid); }
  fruver(id) { return this.uno('SELECT * FROM fruvers WHERE id=?', id); }
  fruverPorCodigo(codigo) { return this.uno('SELECT * FROM fruvers WHERE codigo_norm=?', normalizarCodigo(codigo)); }
  destinatario(uid) { return this.uno('SELECT * FROM destinatarios WHERE user_id=?', uid); }
  zona(id) { return this.uno('SELECT * FROM zonas WHERE id=?', id); }
  zonasActivas() { return this.q('SELECT * FROM zonas WHERE activa=1 AND chat_id IS NOT NULL ORDER BY id'); }
  canasta(id) { return this.uno('SELECT * FROM canastas WHERE id=?', id); }
  publicacion(id) { return this.uno('SELECT * FROM publicaciones WHERE id=?', id); }
  botUsuario() { return this.ajuste('bot_usuario') || this.env.BOT_USERNAME || null; }

  admins() {
    const fijos = String(this.env.ADMIN_IDS || '').split(',');
    const guardados = String(this.ajuste('admin') || '').split(',');
    return [...new Set([...fijos, ...guardados].map((s) => s.trim()).filter(Boolean))];
  }
  esAdmin(uid) { return this.admins().includes(String(uid)); }
  agregarAdmin(uid) { this.guardarAjuste('admin', [...new Set([...String(this.ajuste('admin') || '').split(',').filter(Boolean), String(uid)])].join(',')); }

  // ---------- Entrada desde Telegram ----------
  async procesar(update) {
    if (Number.isInteger(update.update_id)) {
      const r = this.run('INSERT OR IGNORE INTO vistos (update_id, en) VALUES (?, ?)', update.update_id, Date.now());
      if (r.rowsWritten !== 1) return;
    }
    try {
      if (update.callback_query) return await this.alBoton(update.callback_query);
      if (update.my_chat_member) return await grupo.cambioDelBot(this, update.my_chat_member);
      const m = update.message;
      if (!m || !m.from) return;
      if (m.chat.type === 'private') return await this.alMensajePrivado(m);
      return await grupo.alMensajeDeGrupo(this, m);
    } catch (e) {
      console.log(`Error procesando update ${update.update_id}: ${e.stack || e}`);
    }
  }

  async alMensajePrivado(m) {
    const uid = m.from.id;
    const texto = (m.text || '').trim();

    if (texto.startsWith('/')) {
      const [primero, ...resto] = texto.split(/\s+/);
      const cmd = primero.slice(1).split('@')[0].toLowerCase();
      return this.comando(m, cmd, resto.join(' ').trim());
    }

    const est = this.estado(uid);
    if (est && (await this.continuar(m, est))) return;

    const miembro = this.miembro(uid);
    if (m.photo) {
      if (miembro) return fruver.fotoDeCanasta(this, m, miembro);
      return this.tg.enviar(uid, 'Las fotos son para que las fruterías registren sus canastas. Si tienes una frutería, inscríbela con /fruver.');
    }
    if (m.voice || m.audio) {
      if (miembro) return fruver.vozDeCanasta(this, m, miembro, null);
      return this.tg.enviar(uid, 'Las notas de voz son para que las fruterías registren sus canastas. Para reservar, escríbeme el código, por ejemplo: <code>QAP 3</code>');
    }
    if (texto) {
      const cod = leerCodigo(texto);
      const f = cod ? this.fruverPorCodigo(cod.codigo) : null;
      if (f) return destinatario.reservarPorCodigo(this, m.from, f, cod.num);
      if (miembro) {
        if (esListo(texto)) return fruver.publicar(this, m.from, miembro);
        const c = leerCanasta(texto);
        if (c) return fruver.crearCanasta(this, m.from, miembro, c, null, 'texto');
      }
      if (cod && !miembro) {
        return this.tg.enviar(uid, `No encuentro ninguna frutería con el código <b>${esc(cod.codigo.toUpperCase())}</b>. Revisa el código en el grupo de tu zona.`);
      }
    }
    return this.ayuda(uid);
  }

  /** Respuestas a preguntas pendientes. Devuelve true si el mensaje ya quedó atendido. */
  async continuar(m, est) {
    const uid = m.from.id;
    const t = (m.text || '').trim().toLowerCase();
    switch (est.tipo) {
      case 'reg_fruver': return fruver.pasoDeRegistro(this, m, est);
      case 'reg_dest': return destinatario.pasoDeRegistro(this, m, est);
      case 'factura': return informes.recibirFactura(this, m, est);
      case 'foto': return fruver.completarFoto(this, m, est);
      case 'entrega':
        if (/^(1|voy yo|yo voy|recojo|la recojo)\.?$/.test(t)) { await destinatario.elegirEntrega(this, uid, est.canasta, 'recoge'); return true; }
        if (/^(2|domicilio)\.?$/.test(t)) { await destinatario.elegirEntrega(this, uid, est.canasta, 'domicilio'); return true; }
        return false;
      case 'destino':
        if (m.text && !esListo(m.text) && !leerCanasta(m.text) && !leerCodigo(m.text)) {
          await fruver.registrarDestino(this, uid, est.pub, m.text.trim());
          return true;
        }
        return false;
      default:
        this.borrarEstado(uid);
        return false;
    }
  }

  async comando(m, cmd, arg) {
    const uid = m.from.id;
    const miembro = this.miembro(uid);
    const soloFruver = async (fn) => (miembro ? fn() : this.tg.enviar(uid, 'Este comando es para fruterías inscritas. Inscribe la tuya con /fruver.'));

    switch (cmd) {
      case 'start': {
        this.borrarEstado(uid);
        if (/^r\d+$/.test(arg)) return destinatario.reservarPorId(this, m.from, parseInt(arg.slice(1), 10));
        if (arg === 'fruver') return fruver.iniciarRegistro(this, m.from);
        if (/^a[a-z0-9]+$/i.test(arg)) return this.aceptarAdmin(m.from, arg.slice(1));
        if (/^e[a-z0-9]+$/i.test(arg)) return fruver.unirseAlEquipo(this, m.from, arg.slice(1));
        if (arg === 'recibir' || /^g\d+$/.test(arg)) {
          if (this.destinatario(uid)) return destinatario.ayuda(this, uid);
          return destinatario.iniciarRegistro(this, m.from, null);
        }
        return this.bienvenida(m.from);
      }
      case 'ayuda': case 'help': return this.ayuda(uid);
      case 'fruver': case 'inscribir': case 'fruteria': return fruver.iniciarRegistro(this, m.from);
      case 'recibir': case 'destinatario': return destinatario.iniciarRegistro(this, m.from, null);
      case 'informe': return soloFruver(() => informes.informePedido(this, uid, miembro, arg));
      case 'factura': return soloFruver(() => informes.iniciarFactura(this, uid));
      case 'cierre': case 'cerrar': return soloFruver(() => fruver.cierreManual(this, uid, miembro));
      case 'equipo': return soloFruver(() => fruver.equipo(this, uid, miembro));
      case 'codigo': return soloFruver(() => fruver.cambiarCodigo(this, uid, miembro, arg));
      case 'hora': return soloFruver(() => fruver.cambiarHora(this, uid, miembro, arg));
      case 'precio': return soloFruver(() => fruver.cambiarPrecio(this, uid, miembro, arg));
      case 'demo': return soloFruver(() => informes.cargarDemo(this, uid, miembro));
      case 'borrardemo': return soloFruver(() => informes.borrarDemo(this, uid, miembro));
      case 'perfil': return this.perfil(uid);
      case 'admin': return /^invitar/i.test(arg) ? this.invitarAdmin(uid) : this.panelAdmin(m.from);
      case 'plan': return this.cambiarPlan(uid, arg);
      case 'borrarme': case 'borrar': case 'olvidame': return this.pedirBorrado(uid);
      case 'cancelar':
        this.borrarEstado(uid);
        return this.tg.enviar(uid, 'Listo, cancelado.', quitarTeclado);
      default:
        return this.ayuda(uid);
    }
  }

  async alBoton(cb) {
    const uid = cb.from.id;
    const [accion, a, b] = String(cb.data || '').split(':');
    const n = (x) => parseInt(x, 10);
    let aviso = null;
    try {
      switch (accion) {
        case 'rol':
          if (a === 'fruver') await fruver.iniciarRegistro(this, cb.from);
          else await destinatario.iniciarRegistro(this, cb.from, null);
          break;
        case 'dia': aviso = await fruver.marcarDia(this, cb, a); break;
        case 'zona': await fruver.elegirZona(this, cb.from, n(a)); break;
        case 'tipo': await destinatario.elegirTipo(this, cb.from, a); break;
        case 'trans': await destinatario.elegirTransporte(this, cb.from, a === 'si'); break;
        case 'ent': await destinatario.elegirEntrega(this, uid, n(a), b === '2' ? 'domicilio' : 'recoge'); break;
        case 'soltar': await destinatario.soltar(this, uid, n(a)); break;
        case 'entregada': aviso = await fruver.marcarEntregada(this, cb, n(a)); break;
        case 'anular': aviso = await fruver.anular(this, cb, n(a)); break;
        case 'cerrar': await fruver.cierreManual(this, uid, this.miembro(uid), n(a)); break;
        case 'destino': await fruver.registrarDestino(this, uid, n(a), b); break;
        case 'borrar':
          await this.tg.llamar('editMessageReplyMarkup', { chat_id: cb.message?.chat?.id ?? uid, message_id: cb.message?.message_id, reply_markup: { inline_keyboard: [] } });
          if (a === 'si') await this.borrarUsuario(uid);
          else await this.tg.enviar(uid, 'Listo, no borré nada.');
          break;
        case 'informe': {
          const miembro = this.miembro(uid);
          if (!miembro) break;
          if (a === 'demo') await informes.cargarDemo(this, uid, miembro);
          else await informes.informePedido(this, uid, miembro, a === 'mes' ? 'mes' : '');
          break;
        }
        default: break;
      }
    } finally {
      await this.tg.responderBoton(cb.id, aviso);
    }
  }

  // ---------- Mensajes generales ----------
  async bienvenida(from) {
    const uid = from.id;
    if (this.miembro(uid)) return fruver.ayuda(this, uid);
    if (this.destinatario(uid)) return destinatario.ayuda(this, uid);
    const texto = `¡Hola, ${esc(from.first_name || '')}! Soy <b>Buen Destino</b> 🧺\n\n` +
      'Ayudo a las fruterías a registrar en segundos lo que dan de baja, y aviso a cocinas, fundaciones y fincas cercanas para que lo aprovechen en vez de que termine en la basura.\n\n' +
      '¿Qué quieres hacer?';
    const botones = teclado([[boton('🧺 Tengo una frutería', 'rol:fruver')], [boton('🙌 Quiero recibir canastas', 'rol:dest')]]);
    // El saludo va con la imagen de la marca; si Telegram no la puede traer, va solo el texto.
    const foto = this.ajuste('foto_marca') || this.ajuste('webhook')?.replace(/\/telegram$/, '/marca/compartir.jpg');
    if (foto) {
      const r = await this.tg.llamar('sendPhoto', { chat_id: uid, photo: foto, caption: texto, parse_mode: 'HTML', ...botones });
      if (r.ok) {
        const id = r.result?.photo?.at?.(-1)?.file_id;
        if (id) this.guardarAjuste('foto_marca', id);
        return r;
      }
      if (this.ajuste('foto_marca')) this.guardarAjuste('foto_marca', '');
    }
    return this.tg.enviar(uid, texto, botones);
  }

  async ayuda(uid) {
    if (this.miembro(uid)) return fruver.ayuda(this, uid);
    if (this.destinatario(uid)) return destinatario.ayuda(this, uid);
    return this.bienvenida({ id: uid, first_name: '' });
  }

  async perfil(uid) {
    const partes = [];
    const miembro = this.miembro(uid);
    if (miembro) partes.push(fruver.textoPerfil(this, this.fruver(miembro.fruver_id), miembro));
    const d = this.destinatario(uid);
    if (d) partes.push(destinatario.textoPerfil(d));
    if (!partes.length) return this.bienvenida({ id: uid, first_name: '' });
    const botones = [];
    if (miembro?.rol === 'dueño') botones.push([boton('✏️ Actualizar datos de la frutería', 'rol:fruver')]);
    if (d) botones.push([boton('✏️ Actualizar mis datos de destinatario', 'rol:dest')]);
    return this.tg.enviar(uid, partes.join('\n\n'), botones.length ? teclado(botones) : {});
  }

  // ---------- Borrar mis datos (/borrarme) ----------
  async pedirBorrado(uid) {
    this.borrarEstado(uid);
    const miembro = this.miembro(uid);
    const d = this.destinatario(uid);
    if (!miembro && !d) return this.tg.enviar(uid, 'No tengo datos tuyos guardados. Escribe /start para empezar.', quitarTeclado);
    const partes = [];
    if (miembro) {
      const f = this.fruver(miembro.fruver_id);
      partes.push(miembro.rol === 'dueño'
        ? `tu frutería <b>${esc(f?.nombre || '')}</b> con sus canastas, informes y equipo`
        : `tu lugar en el equipo de <b>${esc(f?.nombre || '')}</b>`);
    }
    if (d) partes.push('tus datos de destinatario');
    return this.tg.enviar(uid, `🗑️ Voy a borrar ${partes.join(' y ')}. No se puede deshacer.\n¿Seguro?`,
      teclado([[boton('Sí, borrar', 'borrar:si'), boton('Cancelar', 'borrar:no')]]));
  }

  async borrarUsuario(uid) {
    const miembro = this.miembro(uid);
    const f = miembro ? this.fruver(miembro.fruver_id) : null;
    if (miembro?.rol === 'dueño' && f) {
      // Lo que esté publicado en el grupo queda como retirado antes de borrar.
      for (const p of this.q('SELECT id FROM publicaciones WHERE fruver_id=? AND cerrada_en IS NULL', f.id)) {
        this.run(`UPDATE canastas SET estado='anulada' WHERE publicacion_id=? AND estado IN ('publicada','registrada')`, p.id);
        this.run('UPDATE publicaciones SET cerrada_en=? WHERE id=?', this.ahora(), p.id);
        await grupo.actualizarListado(this, p.id);
      }
      for (const m of this.q('SELECT user_id FROM miembros WHERE fruver_id=?', f.id)) this.borrarEstado(m.user_id);
      for (const t of ['canastas', 'publicaciones', 'enviados', 'precios', 'facturas', 'miembros']) this.run(`DELETE FROM ${t} WHERE fruver_id=?`, f.id);
      this.run('DELETE FROM fruvers WHERE id=?', f.id);
      this.run(`DELETE FROM actividad WHERE texto=? OR texto LIKE ? OR texto LIKE ? OR texto LIKE ?`,
        `Se inscribió una frutería: ${f.nombre}`, `${f.codigo} %`, `${f.codigo}:%`, `% del ${f.codigo} (%`);
    } else if (miembro) {
      this.run('DELETE FROM miembros WHERE user_id=?', uid);
    }
    if (this.destinatario(uid)) {
      // Sus reservas activas quedan como "va él" para que la frutería conserve el contacto que ya recibió.
      this.run(`UPDATE canastas SET entrega=COALESCE(entrega, 'recoge') WHERE reservado_por=? AND estado='reservada'`, uid);
      this.run('DELETE FROM destinatarios WHERE user_id=?', uid);
    }
    this.borrarEstado(uid);
    return this.tg.enviar(uid, '✅ Listo, borré tus datos de Buen Destino. Cuando quieras empezar de cero escribe /start.', quitarTeclado);
  }

  // ---------- Administración (Andrés) ----------
  async panelAdmin(from) {
    const uid = from.id;
    if (!this.admins().length) {
      this.agregarAdmin(uid);
      await this.tg.enviar(uid, '🛠️ Quedaste como administrador de Buen Destino. Para sumar a otra persona usa <code>/admin invitar</code>.');
    }
    if (!this.esAdmin(uid)) return this.tg.enviar(uid, 'Este comando es solo para el administrador de Buen Destino.');

    const ahora = this.ahora();
    const semana = inicioDia(ahora) - 6 * DIA;
    const zonas = this.zonasActivas();
    const fruvers = this.q(`SELECT f.*, z.nombre AS zona,
        (SELECT COALESCE(SUM(kg),0) FROM canastas c WHERE c.fruver_id=f.id AND c.creada_en>=? AND c.estado<>'anulada' AND c.demo=0) AS kg_semana
        FROM fruvers f LEFT JOIN zonas z ON z.id=f.zona_id ORDER BY f.id`, semana);
    const dests = this.q('SELECT tipo, COUNT(*) n FROM destinatarios GROUP BY tipo');
    const totalDest = dests.reduce((s, d) => s + d.n, 0);
    const sem = this.uno(`SELECT COALESCE(SUM(kg),0) kg, COALESCE(SUM(CASE WHEN destino='destinatario' THEN kg END),0) kg_dest
        FROM canastas WHERE creada_en>=? AND estado<>'anulada' AND demo=0`, semana);

    const lineasF = fruvers.map((f) => `- <b>${esc(f.codigo)}</b> ${esc(f.nombre)} - ${esc(f.zona || 'sin zona')} - ${f.plan} - ${kg(f.kg_semana)} kg esta semana`);
    const texto =
      '🛠️ <b>Panel de Buen Destino</b>\n\n' +
      `<b>Zonas:</b> ${zonas.length ? zonas.map((z) => esc(z.nombre)).join(', ') : 'ninguna (agrega el bot a un grupo)'}\n\n` +
      `<b>Fruterías:</b> ${fruvers.length}\n${lineasF.join('\n') || '-'}\n\n` +
      `<b>Destinatarios:</b> ${totalDest}${totalDest ? ` (${dests.map((d) => `${d.n} ${NOMBRE_TIPO[d.tipo] || esc(d.tipo)}`).join(', ')})` : ''}\n\n` +
      `<b>Últimos 7 días:</b> ${kg(sem.kg)} kg registrados${sem.kg ? `, ${Math.round((sem.kg_dest / sem.kg) * 100)}% llegó a destinatarios` : ''}.\n\n` +
      'Para cambiar la tarifa: <code>/plan QAP grande</code> (mediana $30.000, grande $60.000).\n' +
      `Administradores: ${this.admins().length}. Para sumar otro: <code>/admin invitar</code>`;
    return this.tg.enviar(uid, texto);
  }

  async invitarAdmin(uid) {
    if (!this.esAdmin(uid)) return this.tg.enviar(uid, 'Este comando es solo para el administrador de Buen Destino.');
    const token = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join('');
    this.guardarAjuste('admin_invitacion', token);
    const bot = this.botUsuario();
    return this.tg.enviar(uid, `🛠️ Mándale este enlace a la persona que quieres sumar como administrador. Sirve una sola vez:\nhttps://t.me/${bot}?start=a${token}`);
  }

  async aceptarAdmin(from, token) {
    const esperado = this.ajuste('admin_invitacion');
    if (!esperado || esperado !== token.toLowerCase()) return this.tg.enviar(from.id, 'Ese enlace de administrador ya se usó o no es válido.');
    this.guardarAjuste('admin_invitacion', '');
    this.agregarAdmin(from.id);
    for (const a of this.admins()) {
      if (a !== String(from.id)) await this.tg.enviar(Number(a), `🛠️ ${esc(from.first_name || 'Alguien')} ahora también es administrador de Buen Destino.`);
    }
    await this.tg.enviar(from.id, '🛠️ Ya eres administrador de Buen Destino.');
    return this.panelAdmin(from);
  }

  async cambiarPlan(uid, arg) {
    if (!this.esAdmin(uid)) return this.tg.enviar(uid, 'Este comando es solo para el administrador de Buen Destino.');
    const [codigo, plan] = arg.split(/\s+/);
    const f = this.fruverPorCodigo(codigo || '');
    if (!f || !['mediana', 'grande'].includes((plan || '').toLowerCase())) {
      return this.tg.enviar(uid, 'Escríbelo así: <code>/plan QAP grande</code> o <code>/plan QAP mediana</code>');
    }
    this.run('UPDATE fruvers SET plan=? WHERE id=?', plan.toLowerCase(), f.id);
    return this.tg.enviar(uid, `Listo: ${esc(f.nombre)} queda con tarifa ${plan.toLowerCase()}.`);
  }

  // ---------- Tareas programadas (cada 5 minutos) ----------
  async tick() {
    const ahora = this.ahora();
    let envios = 0;
    const tope = 20; // el plan gratis permite 50 llamadas externas por ejecución

    // 1. Cierre de las 2 p.m.: lo que nadie reservó pregunta su destino final.
    for (const p of this.q('SELECT id FROM publicaciones WHERE cerrada_en IS NULL AND limite<=? ORDER BY id LIMIT 5', ahora)) {
      await fruver.cerrarPublicacion(this, p.id);
      envios += 3;
    }

    // 2. Si un destinatario reservó y no dijo cómo recoge en 15 minutos, se asume que va él.
    for (const c of this.q(`SELECT id, reservado_por FROM canastas WHERE estado='reservada' AND entrega IS NULL AND reservado_en<? LIMIT 3`, ahora - 15 * 60 * 1000)) {
      await destinatario.elegirEntrega(this, c.reservado_por, c.id, 'recoge');
      envios += 4;
    }

    // 3. Canastas de días anteriores que nunca se publicaron: nada pasa la noche en la tienda.
    this.run(`UPDATE canastas SET estado='cerrada', destino_en=? WHERE estado='registrada' AND dia<?`, ahora, claveDia(ahora));
    this.run('DELETE FROM vistos WHERE en<?', Date.now() - 2 * DIA);

    // 4. Recordatorios de día de abastecimiento y los informes del sábado y de fin de mes.
    for (const f of this.q('SELECT * FROM fruvers ORDER BY id')) {
      if (envios >= tope) break;
      envios += await informes.programados(this, f, ahora);
    }
  }

  // ---------- Página web y configuración ----------
  estadisticas() {
    const ahora = this.ahora();
    const hoy = claveDia(ahora);
    const total = this.uno(`SELECT COUNT(*) n, COALESCE(SUM(kg),0) kg,
        COALESCE(SUM(CASE WHEN destino='destinatario' THEN kg END),0) kg_dest,
        COALESCE(SUM(CASE WHEN destino IS NOT NULL THEN kg END),0) kg_con_destino
        FROM canastas WHERE estado<>'anulada' AND demo=0`);
    const deHoy = this.uno(`SELECT COUNT(*) n, COALESCE(SUM(kg),0) kg FROM canastas WHERE estado<>'anulada' AND demo=0 AND dia=?`, hoy);
    const abiertas = this.uno(`SELECT COUNT(*) n FROM canastas c JOIN publicaciones p ON p.id=c.publicacion_id
        WHERE c.estado='publicada' AND p.cerrada_en IS NULL`);
    return {
      bot: this.botUsuario(),
      configurado: !!this.ajuste('webhook'),
      zonas: this.zonasActivas().map((z) => ({ nombre: z.nombre, invitacion: z.invitacion || null })),
      fruvers: this.uno('SELECT COUNT(*) n FROM fruvers').n,
      destinatarios: this.uno('SELECT COUNT(*) n FROM destinatarios').n,
      canastas: total.n,
      kg: Math.round(total.kg * 10) / 10,
      kg_destinatarios: Math.round(total.kg_dest * 10) / 10,
      pct_destinatarios: total.kg_con_destino ? Math.round((total.kg_dest / total.kg_con_destino) * 100) : null,
      hoy: { canastas: deHoy.n, kg: Math.round(deHoy.kg * 10) / 10 },
      disponibles: abiertas.n,
      actividad: this.q('SELECT en, texto FROM actividad ORDER BY id DESC LIMIT 12').map((a) => ({ hora: horaExacta(a.en), en: a.en, texto: a.texto })),
      ahora,
    };
  }

  async configurar(origen, forzar = false) {
    const url = `${origen}/telegram`;
    const conectado = this.ajuste('webhook') === url && this.botUsuario();
    if (!forzar && conectado) return { ok: true, bot: this.botUsuario(), ya: true };
    if (!this.env.BOT_TOKEN) return { ok: false, error: 'Falta el secreto BOT_TOKEN en Cloudflare.' };
    // /setup es público: como mucho una reconexión cada 30 segundos, para que nadie sature a Telegram.
    const ultimo = Number(this.ajuste('config_en') || 0);
    if (Date.now() - ultimo < 30_000) {
      return conectado ? { ok: true, bot: this.botUsuario(), ya: true } : { ok: false, error: 'Estoy conectando el bot. Espera unos segundos y recarga la página.' };
    }
    this.guardarAjuste('config_en', Date.now());
    const yo = await this.tg.llamar('getMe');
    if (!yo.ok) return { ok: false, error: `Telegram no aceptó el token: ${yo.description}` };
    const wh = await this.tg.llamar('setWebhook', {
      url,
      secret_token: await secretoWebhook(this.env.BOT_TOKEN),
      allowed_updates: ['message', 'callback_query', 'my_chat_member'],
      drop_pending_updates: false,
    });
    if (!wh.ok) return { ok: false, error: `No se pudo conectar el webhook: ${wh.description}` };
    await this.tg.llamar('setMyCommands', {
      commands: [
        { command: 'start', description: 'Empezar' },
        { command: 'informe', description: 'Tu informe de la semana (o /informe mes)' },
        { command: 'factura', description: 'Comparar la factura del mayorista con tus bajas' },
        { command: 'cierre', description: 'Cerrar ya las canastas publicadas' },
        { command: 'equipo', description: 'Invitar a tus empleados' },
        { command: 'perfil', description: 'Ver tus datos' },
        { command: 'demo', description: 'Cargar 4 semanas de ejemplo' },
        { command: 'ayuda', description: 'Cómo funciona' },
      ],
    });
    await this.tg.llamar('setMyDescription', {
      description: 'Buen Destino registra en segundos lo que cada frutería da de baja y avisa a cocinas, fundaciones y fincas cercanas para que lo reserven y lo recojan. Gratis para quien recibe.',
    });
    await this.tg.llamar('setMyShortDescription', { short_description: 'Lo que sale de la estantería encuentra quién lo aproveche.' });
    this.guardarAjuste('bot_usuario', yo.result.username);
    this.guardarAjuste('webhook', url);
    return { ok: true, bot: yo.result.username };
  }

  /** Solo en pruebas automáticas: mover el reloj. */
  moverReloj(ms) {
    if (this.env.MODO_PRUEBA !== '1') return null;
    this.guardarAjuste('reloj_desfase', Number(ms) || 0);
    return this.ahora();
  }
}
