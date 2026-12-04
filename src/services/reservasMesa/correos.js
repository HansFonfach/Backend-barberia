// Correos del módulo de reservas de mesa. Ninguno se envía si la reserva no
// tiene correo, y un fallo de envío nunca deshace la reserva: se registra en
// consola y la operación sigue.
import { sendBaseEmail } from "../../controllers/mailController.js";
import { usuarioInstagram } from "./utilidades.js";

const BASE_URL = "https://www.agendafonfach.cl";

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** "2026-10-23" → "viernes 23 de octubre" */
export const fechaLarga = (fecha) => {
  const [y, m, d] = fecha.split("-").map(Number);
  const dia = new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
  return `${DIAS[dia]} ${d} de ${MESES[m - 1]}`;
};

const layout = (empresa, cuerpo) => `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f5f5"><tr><td align="center" style="padding:32px 16px;">
<table width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="border-radius:8px;max-width:600px;width:100%;">
<tr><td style="background:#1a1a1a;padding:20px 32px;border-radius:8px 8px 0 0;">
<p style="margin:0;color:#fff;font-size:20px;font-weight:bold;">${esc(empresa.nombre)}</p></td></tr>
<tr><td style="padding:32px;color:#333;font-size:15px;line-height:1.6;">${cuerpo}</td></tr>
<tr><td style="background:#f0f0f0;padding:16px 32px;text-align:center;border-radius:0 0 8px 8px;">
<p style="margin:0;font-size:12px;color:#888;">Reservas con Agenda Fonfach · agendafonfach.cl</p></td></tr>
</table></td></tr></table></body></html>`;

const tablaReserva = (r, empresa) => `
<table cellpadding="8" cellspacing="0" border="0" width="100%" style="background:#f9f9f9;border-radius:6px;margin:16px 0;font-size:14px;">
<tr><td style="color:#555;width:40%;">Código</td><td style="font-weight:bold;letter-spacing:1px;">${esc(r.codigo)}</td></tr>
<tr><td style="color:#555;">Fecha</td><td style="font-weight:bold;">${esc(fechaLarga(r.fecha))}</td></tr>
<tr><td style="color:#555;">Hora de llegada</td><td style="font-weight:bold;">${esc(r.hora)}</td></tr>
<tr><td style="color:#555;">Personas</td><td style="font-weight:bold;">${r.personas}</td></tr>
<tr><td style="color:#555;">Sector</td><td style="font-weight:bold;">${esc(r.sector.nombre)}</td></tr>
${r.cumpleanos?.es ? `<tr><td style="color:#555;">Cumpleaños</td><td style="font-weight:bold;">🎂 ${esc(r.cumpleanos.festejado || "Sí")}</td></tr>` : ""}
${empresa.direccion ? `<tr><td style="color:#555;">Dirección</td><td style="font-weight:bold;">${esc(empresa.direccion)}</td></tr>` : ""}
</table>`;

// Contacto para el cliente: el teléfono del local o, si no tiene, su Instagram
const contacto = (empresa) => {
  if (empresa.telefono) {
    return `<p style="font-size:14px;color:#555;">¿Algún cambio? Llámanos al <a href="tel:${esc(empresa.telefono)}" style="color:#1a73e8;">${esc(empresa.telefono)}</a>.</p>`;
  }
  const ig = usuarioInstagram(empresa.redes?.instagram);
  return ig
    ? `<p style="font-size:14px;color:#555;">¿Algún cambio? Escríbenos por Instagram: <a href="https://ig.me/m/${esc(ig)}" style="color:#1a73e8;">@${esc(ig)}</a>.</p>`
    : "";
};

const linkCancelar = (empresa, token) =>
  token
    ? `<p style="font-size:14px;color:#555;">Si no puedes venir, <a href="${BASE_URL}/${esc(empresa.slug)}/cancelar-reserva-mesa?token=${esc(token)}" style="color:#1a73e8;">cancela tu reserva aquí</a> para liberar el lugar.</p>`
    : "";

const enviar = async (to, subject, html) => {
  if (!to) return;
  try {
    const r = await sendBaseEmail({ to, subject, html });
    if (r?.error) console.error("❌ Resend rechazó correo de reserva de mesa:", r.error);
  } catch (e) {
    console.error("❌ Error enviando correo de reserva de mesa:", e.message);
  }
};

/** Al crear (web o panel con correo) y al confirmar una pendiente. */
/** Mensajes que el local quiere que el cliente lea (ej: "todos deben presentar carnet"). */
const avisosDelLocal = (reserva, config) => {
  const parrafo = (texto) =>
    `<p style="background:#f6f1e7;border-radius:8px;padding:12px 14px;font-size:14px;white-space:pre-line;">${esc(texto)}</p>`;
  return [
    config?.mensajePublico ? parrafo(config.mensajePublico) : "",
    reserva.cumpleanos?.es && config?.mensajeCumpleanos ? parrafo(`🎂 ${config.mensajeCumpleanos}`) : "",
  ].join("");
};

export const correoReservaCliente = (reserva, empresa, { token = null, config } = {}) => {
  const confirmada = reserva.estado === "confirmada";
  const titulo = confirmada ? "¡Tu reserva está confirmada!" : "Recibimos tu solicitud de reserva";
  const intro = confirmada
    ? `Hola ${esc(reserva.cliente.nombre)}, te esperamos.`
    : `Hola ${esc(reserva.cliente.nombre)}, recibimos tu solicitud. Te avisaremos por correo cuando el local la confirme.`;
  const tolerancia =
    confirmada && config?.toleranciaMinutos
      ? `<p style="font-size:14px;color:#555;">Guardamos tu lugar hasta ${config.toleranciaMinutos} minutos después de la hora de llegada.</p>`
      : "";
  const permiteCancelar = config?.cancelacionWeb?.permitida;
  return enviar(
    reserva.cliente.email,
    confirmada ? `✅ Reserva confirmada en ${empresa.nombre}` : `📩 Solicitud de reserva en ${empresa.nombre}`,
    layout(
      empresa,
      `<h2 style="margin:0 0 8px;">${titulo}</h2><p>${intro}</p>${tablaReserva(reserva, empresa)}${avisosDelLocal(reserva, config)}${tolerancia}${permiteCancelar ? linkCancelar(empresa, token) : ""}${contacto(empresa)}`,
    ),
  );
};

// `mensaje` (opcional): explicación del local, por ejemplo cuando un día
// pasa a atenderse solo por orden de llegada.
export const correoReservaCancelada = (reserva, empresa, { mensaje = "" } = {}) =>
  enviar(
    reserva.cliente.email,
    `Reserva cancelada en ${empresa.nombre}`,
    layout(
      empresa,
      `<h2 style="margin:0 0 8px;">Tu reserva fue cancelada</h2>
       <p>Hola ${esc(reserva.cliente.nombre)}, la reserva de abajo quedó cancelada${reserva.cancelacion?.por === "cliente" ? " a tu pedido" : ""}.</p>
       ${mensaje ? `<p style="background:#f6f1e7;border-radius:8px;padding:12px 14px;">${esc(mensaje)}</p>` : ""}
       ${tablaReserva(reserva, empresa)}
       <p><a href="${BASE_URL}/${esc(empresa.slug)}/reservar-mesa" style="color:#1a73e8;">Hacer una nueva reserva</a></p>${contacto(empresa)}`,
    ),
  );

export const correoRecordatorio = (reserva, empresa, { token = null, config } = {}) =>
  enviar(
    reserva.cliente.email,
    `⏰ Recordatorio: tu reserva en ${empresa.nombre}`,
    layout(
      empresa,
      `<h2 style="margin:0 0 8px;">Te esperamos pronto</h2>
       <p>Hola ${esc(reserva.cliente.nombre)}, te recordamos tu reserva:</p>
       ${tablaReserva(reserva, empresa)}
       ${avisosDelLocal(reserva, config)}
       ${config?.cancelacionWeb?.permitida ? linkCancelar(empresa, token) : ""}${contacto(empresa)}`,
    ),
  );

/** Aviso al local de una reserva nueva hecha desde la web. */
export const correoAvisoLocal = (reserva, empresa) =>
  enviar(
    empresa.correo,
    `${reserva.estado === "pendiente" ? "🕒 Reserva por confirmar" : "🆕 Nueva reserva"}: ${reserva.cliente.nombre}, ${reserva.personas} pers., ${reserva.fecha} ${reserva.hora}`,
    layout(
      empresa,
      `<h2 style="margin:0 0 8px;">Nueva reserva desde la web</h2>
       ${reserva.estado === "pendiente" ? "<p><strong>Queda pendiente: confírmala o recházala en el panel.</strong></p>" : ""}
       ${tablaReserva(reserva, empresa)}
       <p style="font-size:14px;">Teléfono: <a href="tel:${esc(reserva.cliente.telefono)}">${esc(reserva.cliente.telefono)}</a></p>
       ${reserva.comentarios ? `<p style="font-size:14px;">Comentarios: ${esc(reserva.comentarios)}</p>` : ""}
       <p><a href="${BASE_URL}/${esc(empresa.slug)}/admin/reservas-mesa-hoy" style="color:#1a73e8;">Abrir el panel</a></p>`,
    ),
  );

/* ─────────── Promociones ─────────── */

const asuntoPromocion = (asunto, empresa) =>
  asunto.toLowerCase().includes(String(empresa.nombre || "").toLowerCase())
    ? asunto
    : `${asunto} · ${empresa.nombre}`;

/**
 * Promoción a un cliente que aceptó recibirlas. A diferencia de los otros
 * correos, devuelve true/false para llevar la cuenta de enviados y fallidos.
 * `prueba: true` agrega un aviso arriba y deja el link de baja inactivo.
 */
export const correoPromocion = async (cliente, empresa, { asunto, mensaje, prueba = false }) => {
  const nombre = String(cliente.nombre || "").trim().split(/\s+/)[0];
  const baja = prueba
    ? "#"
    : `${BASE_URL}/baja-promociones?token=${encodeURIComponent(cliente.tokenBaja)}`;
  const html = layout(
    empresa,
    `${prueba ? `<p style="background:#fff3cd;border-radius:6px;padding:8px 12px;font-size:13px;">Correo de prueba: así lo verán tus clientes.</p>` : ""}
     <p>Hola${nombre ? ` ${esc(nombre)}` : ""},</p>
     <div style="white-space:pre-line;">${esc(mensaje)}</div>
     <p style="margin:24px 0;"><a href="${BASE_URL}/${esc(empresa.slug)}/reservar-mesa" style="display:inline-block;padding:12px 22px;background:#1a1a1a;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold;">Reservar mesa</a></p>
     ${contacto(empresa)}
     <p style="font-size:12px;color:#888;border-top:1px solid #eee;padding-top:12px;margin-top:24px;">
       Recibes este correo porque aceptaste recibir promociones de ${esc(empresa.nombre)} al hacer una reserva.
       <a href="${baja}" style="color:#888;">Dejar de recibir promociones</a>.
     </p>`,
  );
  try {
    const r = await sendBaseEmail({ to: cliente.email, subject: asuntoPromocion(asunto, empresa), html });
    if (r?.error) {
      console.error("❌ Resend rechazó una promoción:", r.error);
      return false;
    }
    return true;
  } catch (e) {
    console.error("❌ Error enviando promoción:", e.message);
    return false;
  }
};

/* ─────────── Lista de espera ─────────── */

/** Se liberó lugar el día que la persona quería. Devuelve true si se envió. */
export const correoLugarDisponible = async (inscripcion, empresa, horas = []) => {
  const nombre = String(inscripcion.nombre || "").trim().split(/\s+/)[0];
  const link = `${BASE_URL}/${esc(empresa.slug)}/reservar-mesa?fecha=${inscripcion.fecha}&personas=${inscripcion.personas}`;
  const html = layout(
    empresa,
    `<h2 style="margin:0 0 8px;">¡Se liberó un lugar! 🎉</h2>
     <p>Hola${nombre ? ` ${esc(nombre)}` : ""}, te anotaste en la lista de espera de ${esc(empresa.nombre)} y ahora hay lugar
     para <strong>${inscripcion.personas} persona${inscripcion.personas === 1 ? "" : "s"}</strong> el
     <strong>${esc(fechaLarga(inscripcion.fecha))}</strong>${horas.length ? ` (por ejemplo a las ${horas.map(esc).join(", ")})` : ""}.</p>
     <p>Los lugares se asignan a quien reserve primero, así que te recomendamos reservar pronto.</p>
     <p style="margin:24px 0;"><a href="${link}" style="display:inline-block;padding:12px 22px;background:#1a1a1a;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold;">Reservar ahora</a></p>
     ${contacto(empresa)}
     <p style="font-size:12px;color:#888;">Te escribimos solo esta vez por este día. Si ya no alcanzas a reservar, puedes volver a anotarte en la lista de espera.</p>`,
  );
  try {
    const r = await sendBaseEmail({ to: inscripcion.email, subject: `🎉 Se liberó un lugar en ${empresa.nombre}`, html });
    if (r?.error) {
      console.error("❌ Resend rechazó aviso de lista de espera:", r.error);
      return false;
    }
    return true;
  } catch (e) {
    console.error("❌ Error enviando aviso de lista de espera:", e.message);
    return false;
  }
};

/* ─────────── Cumpleaños automáticos ─────────── */

/**
 * Saludo de cumpleaños (es una promoción: solo a quien aceptó recibirlas,
 * con el mismo link para darse de baja). Devuelve true si se envió.
 */
export const correoCumpleanos = (cliente, empresa, { asunto, mensaje, prueba = false }) =>
  correoPromocion(cliente, empresa, {
    asunto: asunto || "🎂 ¡Se acerca tu cumpleaños!",
    mensaje,
    prueba,
  });

/* ─────────── Resumen del mes (al dueño) ─────────── */

const MESES_TITULO = MESES.map((m) => m.charAt(0).toUpperCase() + m.slice(1));
const num = (n) => Number(n || 0).toLocaleString("es-CL");
const variacion = (actual, anterior) => {
  if (!anterior) return "";
  const p = Math.round(((actual - anterior) / anterior) * 100);
  if (p === 0) return `<span style="color:#888;">igual que el mes anterior</span>`;
  const color = p > 0 ? "#1b873f" : "#c0392b";
  return `<span style="color:${color};">${p > 0 ? "▲" : "▼"} ${Math.abs(p)}% vs. mes anterior</span>`;
};

/** Resumen del mes del local. `d` viene de datosResumenMensual (automatizaciones.js). */
export const correoResumenMensual = async (to, empresa, d, { prueba = false } = {}) => {
  const [anio, mes] = d.mes.split("-").map(Number);
  const titulo = `${MESES_TITULO[mes - 1]} ${anio}`;
  const tarjeta = (valor, etiqueta, extra = "") =>
    `<td style="padding:6px;width:50%;"><div style="background:#f6f6f6;border-radius:8px;padding:14px;">
      <div style="font-size:24px;font-weight:bold;color:#1a1a1a;">${valor}</div>
      <div style="font-size:13px;color:#555;">${etiqueta}</div>${extra ? `<div style="font-size:12px;margin-top:4px;">${extra}</div>` : ""}
    </div></td>`;
  const filas = (lista, unidad) =>
    lista
      .map(
        (x) =>
          `<tr><td style="padding:6px 0;color:#333;">${esc(x.nombre)}</td><td style="padding:6px 0;text-align:right;font-weight:bold;">${num(x.valor)} ${unidad}</td></tr>`,
      )
      .join("");

  const html = layout(
    empresa,
    `${prueba ? `<p style="background:#fff3cd;border-radius:6px;padding:8px 12px;font-size:13px;">Resumen de prueba.</p>` : ""}
     <h2 style="margin:0 0 4px;font-size:20px;">Tu resumen de ${titulo}</h2>
     <p style="margin:0 0 16px;color:#666;">Así le fue a tus reservas de mesa el mes pasado.</p>
     <table width="100%" cellpadding="0" cellspacing="0" border="0">
       <tr>${tarjeta(num(d.reservas), "reservas", variacion(d.reservas, d.anterior.reservas))}${tarjeta(num(d.personas), "personas reservaron", variacion(d.personas, d.anterior.personas))}</tr>
       <tr>${tarjeta(num(d.llegaron), "reservas llegaron")}${tarjeta(`${d.porcentajeNoLlego}%`, "no llegaron", `${num(d.noLlegaron)} reserva${d.noLlegaron === 1 ? "" : "s"}`)}</tr>
       <tr>${tarjeta(num(d.porWeb), "reservaron por la web", `${d.reservas ? Math.round((d.porWeb / d.reservas) * 100) : 0}% del total`)}${tarjeta(num(d.cumpleanos), "cumpleaños celebrados")}</tr>
     </table>
     ${d.diasFuertes.length ? `<p style="margin:20px 0 6px;font-weight:bold;">Tus días más llenos</p><table width="100%" style="font-size:14px;">${filas(d.diasFuertes, "personas")}</table>` : ""}
     ${d.porSector.length ? `<p style="margin:20px 0 6px;font-weight:bold;">Por sector</p><table width="100%" style="font-size:14px;">${filas(d.porSector, "personas")}</table>` : ""}
     <p style="margin:20px 0 6px;font-weight:bold;">Tus clientes</p>
     <p style="margin:0;font-size:14px;color:#333;">${num(d.clientes)} clientes distintos: <b>${num(d.clientesNuevos)}</b> vinieron por primera vez y <b>${num(d.clientes - d.clientesNuevos)}</b> volvieron.${d.nuevosPromociones ? ` ${num(d.nuevosPromociones)} se sumaron a tu lista de promociones.` : ""}</p>
     ${d.frecuentes.length ? `<p style="margin:16px 0 6px;font-weight:bold;">Los que más reservaron</p><table width="100%" style="font-size:14px;">${filas(d.frecuentes, "reservas")}</table>` : ""}
     ${d.canceladas ? `<p style="margin:16px 0 0;font-size:13px;color:#888;">Además se cancelaron ${num(d.canceladas)} reserva${d.canceladas === 1 ? "" : "s"}.</p>` : ""}
     <p style="margin:24px 0 0;"><a href="${BASE_URL}/${esc(empresa.slug)}/admin/reservas-mesa-agenda" style="display:inline-block;padding:12px 22px;background:#1a1a1a;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold;">Ver mi agenda</a></p>`,
  );
  try {
    const r = await sendBaseEmail({ to, subject: `📊 Tu resumen de ${titulo} · ${empresa.nombre}`, html });
    if (r?.error) {
      console.error("❌ Resend rechazó el resumen mensual:", r.error);
      return false;
    }
    return true;
  } catch (e) {
    console.error("❌ Error enviando resumen mensual:", e.message);
    return false;
  }
};
