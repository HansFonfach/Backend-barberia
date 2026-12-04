// utils/sucursales.js
//
// Reglas del módulo "sucursales", en un solo lugar para disponibilidad,
// reservas y reagendamientos.
//
// Compatibilidad (lo más importante): si el negocio no tiene el módulo
// activo, o no tiene ninguna sucursal activa, `contextoSucursales` devuelve
// null y TODO funciona exactamente como antes. Los horarios, servicios y
// reservas sin sucursal pertenecen a la sucursal principal.
//
// Un profesional atiende en una sola sucursal por día: la del horario de ese
// día de la semana o, si tiene una jornada por fecha, la de esa jornada (la
// jornada reemplaza el horario semanal solo ese día). Las reservas del
// profesional se cruzan entre todas las sucursales (es una sola persona).
import Sucursal from "../models/sucursal.model.js";
import JornadaProfesional from "../models/jornadaProfesional.model.js";

/** { sucursales, activas, principalId } o null si el negocio no usa sucursales. */
export const contextoSucursales = async (empresaDoc) => {
  if (!empresaDoc?.modulos?.sucursales) return null;
  const sucursales = await Sucursal.find({ empresa: empresaDoc._id })
    .sort({ orden: 1, createdAt: 1 })
    .lean();
  const activas = sucursales.filter((s) => s.activa);
  if (!activas.length) return null;
  const principal = sucursales.find((s) => s.principal) || activas[0];
  return { sucursales, activas, principalId: String(principal._id) };
};

/** Sucursal (id string) de un horario, jornada, servicio o reserva. */
export const sucursalDe = (ctx, item) => String(item?.sucursal || ctx.principalId);

export const sucursalActiva = (ctx, id) =>
  ctx?.activas.find((s) => String(s._id) === String(id)) || null;

/**
 * Horarios con los que trabaja el profesional ESE día: su jornada por fecha
 * (si tiene) o su horario semanal. Sin módulo de sucursales, siempre el
 * semanal (no se consulta nada extra).
 * @returns {{ horarios: object[], jornada: object|null }}
 */
export const horariosEfectivosDelDia = async ({ ctx, barberoDoc, fecha, diaSemana }) => {
  const semanales = (barberoDoc?.horariosDisponibles || []).filter(
    (h) => Number(h.diaSemana) === Number(diaSemana),
  );
  if (!ctx) return { horarios: semanales, jornada: null };

  const jornada = await JornadaProfesional.findOne({ barbero: barberoDoc._id, fecha }).lean();
  if (!jornada) return { horarios: semanales, jornada: null };

  return {
    horarios: [
      {
        diaSemana: Number(diaSemana),
        horaInicio: jornada.horaInicio,
        horaFin: jornada.horaFin,
        colacionInicio: jornada.colacionInicio,
        colacionFin: jornada.colacionFin,
        duracionBloque: jornada.duracionBloque || semanales[0]?.duracionBloque || 30,
        horasAncla: [],
        sucursal: jornada.sucursal,
        esJornada: true,
      },
    ],
    jornada,
  };
};

/** Solo los horarios de esa sucursal. */
export const horariosDeSucursal = (ctx, horarios, sucursalId) =>
  (horarios || []).filter((h) => sucursalDe(ctx, h) === String(sucursalId));

/** ¿El servicio se ofrece en esa sucursal? (sin sucursales elegidas = en todas) */
export const servicioEnSucursal = (servicioDoc, sucursalId) => {
  const lista = (servicioDoc?.sucursales || []).map(String);
  return !lista.length || lista.includes(String(sucursalId));
};

/** Precio de lista del servicio en esa sucursal (el general si no tiene uno propio). */
export const precioBaseEnSucursal = (servicioDoc, sucursalId) => {
  const propio = (servicioDoc?.preciosSucursal || []).find(
    (p) => String(p.sucursal) === String(sucursalId),
  );
  return propio && propio.precio != null ? Number(propio.precio) : Number(servicioDoc?.precio ?? 0);
};

/**
 * Precio final del servicio en esa sucursal y fecha: el precio de la
 * sucursal (o el general) con el mismo descuento vigente del servicio.
 */
export const precioFinalEnSucursal = (servicioDoc, sucursalId, fecha = new Date()) => {
  const lista = Number(servicioDoc?.precio ?? 0);
  const final = servicioDoc?.calcularPrecioFinal ? servicioDoc.calcularPrecioFinal(fecha) : lista;
  const base = precioBaseEnSucursal(servicioDoc, sucursalId);
  if (base === lista) return final;
  // Hay descuento vigente: se aplica el mismo porcentaje al precio de la sucursal
  if (final < lista && servicioDoc?.descuento?.porcentaje) {
    return base - Math.round(base * (servicioDoc.descuento.porcentaje / 100));
  }
  return base;
};

/** Datos de la sucursal que se guardan en la reserva (para correos y avisos). */
export const snapshotSucursal = (s) => ({
  nombre: s?.nombre || "",
  direccion: s?.direccion || "",
  comuna: s?.comuna || "",
  ciudad: s?.ciudad || "",
  mapaUrl: s?.mapaUrl || "",
});

/** "Viña del Mar · Av. Libertad 123, Viña del Mar" para mostrar en avisos. */
export const textoSucursal = (snap) => {
  if (!snap?.nombre) return "";
  const lugar = [snap.direccion, snap.comuna || snap.ciudad].filter(Boolean).join(", ");
  return lugar ? `${snap.nombre} · ${lugar}` : snap.nombre;
};

/** Texto para el link de una sucursal ("Viña del Mar" → "vina-del-mar"). */
export const slugSucursal = (texto = "") =>
  String(texto)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "sucursal";
