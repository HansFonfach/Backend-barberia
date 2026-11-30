// Fechas especiales de las reservas de mesa (pura, sin base de datos).
//
// Una fecha especial reemplaza el horario semanal SOLO ese día:
//  - abierto: true  → se reciben reservas con su propio horario de llegadas
//                     (ej. abrir los lunes 14, 21 y 28 de diciembre).
//  - abierto: false → ese día no se reciben reservas aunque el horario
//                     semanal diga que se abre (ej. cerrar un feriado).
// Los bloqueos siguen funcionando igual por encima de esto (un tramo
// cerrado dentro de un día especial abierto sigue cerrado).
import { esFechaValida, esHoraValida, minutosDeHora, diaSemana } from "./tiempo.js";
import { limpiarTexto } from "./utilidades.js";

/** La fecha especial de ese día (o null). */
export const fechaEspecialDe = (config, fecha) =>
  (config?.fechasEspeciales || []).find((f) => f.fecha === fecha) || null;

/** Horario semanal de ese día de la semana (o null). */
export const horarioSemanalDe = (config, fecha) =>
  (config?.horario || []).find((h) => h.dia === diaSemana(fecha)) || null;

/**
 * Cómo queda un día: { abierto, desde, hasta, especial, abiertoNormal }.
 * `abiertoNormal` es lo que diría el horario semanal sin la fecha especial.
 */
export const estadoDelDia = (config, fecha) => {
  const semanal = horarioSemanalDe(config, fecha);
  const especial = fechaEspecialDe(config, fecha);
  const fuente = especial || semanal;
  return {
    abierto: !!fuente?.abierto,
    desde: fuente?.abierto ? fuente.desde : null,
    hasta: fuente?.abierto ? fuente.hasta : null,
    especial,
    abiertoNormal: !!semanal?.abierto,
    desdeNormal: semanal?.abierto ? semanal.desde : null,
    hastaNormal: semanal?.abierto ? semanal.hasta : null,
  };
};

/** @returns {{datos:object} | {error:string}} */
export const validarFechaEspecial = (fecha, body = {}) => {
  if (!esFechaValida(fecha)) return { error: "Fecha inválida" };
  const abierto = body.abierto === true || body.abierto === "true";
  const motivo = limpiarTexto(body.motivo, 120);

  if (!abierto) return { datos: { fecha, abierto: false, desde: null, hasta: null, motivo } };

  if (!esHoraValida(body.desde) || !esHoraValida(body.hasta)) {
    return { error: "Indica la primera y la última hora de llegada de ese día" };
  }
  if (minutosDeHora(body.hasta) < minutosDeHora(body.desde)) {
    return { error: "La última llegada no puede ser antes de la primera" };
  }
  return { datos: { fecha, abierto: true, desde: body.desde, hasta: body.hasta, motivo } };
};
