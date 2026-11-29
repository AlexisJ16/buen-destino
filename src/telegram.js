// Envoltorio mínimo de la API de bots de Telegram (gratis y sin aprobación).

export class Telegram {
  constructor(env) {
    this.token = env.BOT_TOKEN;
    this.base = (env.TELEGRAM_API || 'https://api.telegram.org').replace(/\/$/, '');
  }

  async llamar(metodo, datos = {}) {
    if (!this.token) {
      console.log('Falta el secreto BOT_TOKEN');
      return { ok: false, description: 'Falta BOT_TOKEN' };
    }
    try {
      const r = await fetch(`${this.base}/bot${this.token}/${metodo}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(datos),
      });
      const j = await r.json();
      if (!j.ok && !/not modified/.test(j.description || '')) console.log(`Telegram ${metodo}: ${j.description}`);
      return j;
    } catch (e) {
      console.log(`Telegram ${metodo} falló: ${e}`);
      return { ok: false, description: String(e) };
    }
  }

  enviar(chatId, texto, extra = {}) {
    return this.llamar('sendMessage', {
      chat_id: chatId,
      text: texto,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...extra,
    });
  }

  editar(chatId, mensajeId, texto, extra = {}) {
    return this.llamar('editMessageText', {
      chat_id: chatId,
      message_id: mensajeId,
      text: texto,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...extra,
    });
  }

  responderBoton(id, texto) {
    return this.llamar('answerCallbackQuery', texto ? { callback_query_id: id, text: texto } : { callback_query_id: id });
  }

  contacto(chatId, telefono, nombre) {
    if (!telefono) return null;
    return this.llamar('sendContact', { chat_id: chatId, phone_number: String(telefono), first_name: String(nombre || 'Contacto').slice(0, 60) });
  }

  async descargar(fileId) {
    const f = await this.llamar('getFile', { file_id: fileId });
    if (!f.ok) return null;
    try {
      const r = await fetch(`${this.base}/file/bot${this.token}/${f.result.file_path}`);
      if (!r.ok) return null;
      return new Uint8Array(await r.arrayBuffer());
    } catch (e) {
      console.log(`No se pudo descargar ${fileId}: ${e}`);
      return null;
    }
  }
}

/** Clave que Telegram manda en cada webhook para probar que la llamada es suya. */
export async function secretoWebhook(token) {
  const datos = new TextEncoder().encode(`buen-destino:${token || ''}`);
  const hash = await crypto.subtle.digest('SHA-256', datos);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

// ---------- Botones ----------

export const boton = (text, data) => ({ text, callback_data: data });
export const enlace = (text, url) => ({ text, url });
export const teclado = (filas) => ({ reply_markup: { inline_keyboard: filas } });
export const enFilas = (botones, porFila = 2) => {
  const filas = [];
  for (let i = 0; i < botones.length; i += porFila) filas.push(botones.slice(i, i + porFila));
  return filas;
};
export const pedirContacto = {
  reply_markup: {
    keyboard: [[{ text: '📱 Compartir mi número', request_contact: true }]],
    resize_keyboard: true,
    one_time_keyboard: true,
    input_field_placeholder: 'o escribe tu número',
  },
};
export const quitarTeclado = { reply_markup: { remove_keyboard: true } };
