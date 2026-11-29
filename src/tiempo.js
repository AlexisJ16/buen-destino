// Hora de Cali: Colombia es UTC-5 todo el año (no hay horario de verano).
const DESFASE_COLOMBIA = -5 * 60 * 60 * 1000;

export const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const DIAS_PLURAL = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];
export const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const dos = (n) => String(n).padStart(2, '0');

/** Fecha y hora de Cali a partir de un timestamp en milisegundos. */
export function partes(ts) {
  const d = new Date(ts + DESFASE_COLOMBIA);
  return {
    anio: d.getUTCFullYear(),
    mes: d.getUTCMonth() + 1,
    dia: d.getUTCDate(),
    semana: d.getUTCDay(), // 0 = domingo ... 6 = sábado
    hora: d.getUTCHours(),
    minuto: d.getUTCMinutes(),
  };
}

/** Timestamp de una fecha y hora de Cali. */
export function aTs(anio, mes, dia, hora = 0, minuto = 0) {
  return Date.UTC(anio, mes - 1, dia, hora, minuto) - DESFASE_COLOMBIA;
}

export function inicioDia(ts) {
  const p = partes(ts);
  return aTs(p.anio, p.mes, p.dia);
}

/** "2026-11-24" */
export function claveDia(ts) {
  const p = partes(ts);
  return `${p.anio}-${dos(p.mes)}-${dos(p.dia)}`;
}

/** "2 p.m." o "2:15 p.m." */
export function hora(ts) {
  const p = partes(ts);
  const h = p.hora % 12 || 12;
  const sufijo = p.hora < 12 ? 'a.m.' : 'p.m.';
  return p.minuto ? `${h}:${dos(p.minuto)} ${sufijo}` : `${h} ${sufijo}`;
}

/** "7:42 a.m." (siempre con minutos, como en la etiqueta) */
export function horaExacta(ts) {
  const p = partes(ts);
  const h = p.hora % 12 || 12;
  return `${h}:${dos(p.minuto)} ${p.hora < 12 ? 'a.m.' : 'p.m.'}`;
}

/** "Martes 24-nov" */
export function fechaCorta(ts) {
  const p = partes(ts);
  const dia = DIAS[p.semana];
  return `${dia[0].toUpperCase()}${dia.slice(1)} ${p.dia}-${MESES_CORTOS[p.mes - 1]}`;
}

/** "23 al 29 de noviembre" */
export function rango(desde, hasta) {
  const a = partes(desde);
  const b = partes(hasta);
  if (a.mes === b.mes) return `${a.dia} al ${b.dia} de ${MESES[b.mes - 1]}`;
  return `${a.dia} de ${MESES[a.mes - 1]} al ${b.dia} de ${MESES[b.mes - 1]}`;
}

export const MINUTO = 60 * 1000;
export const HORA = 60 * MINUTO;
export const DIA = 24 * HORA;
