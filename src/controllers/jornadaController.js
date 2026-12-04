// controllers/jornadaController.js
//
// Jornadas por fecha (módulo "sucursales"): "el sábado 10 atiendo en Viña de
// 10:00 a 19:00". Ese día reemplazan el horario semanal del profesional.
//
// Para no dejar reservas "colgando": si al crear, cambiar o borrar una
// jornada alguna reserva ya tomada de ese día queda fuera del nuevo horario
// (u en otra sucursal), no se guarda y se devuelven esas reservas para
// moverlas o cancelarlas primero.
import mongoose from "mongoose";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";
import timezone from "dayjs/plugin/timezone.js";
import Empresa from "../models/empresa.model.js";
import Usuario from "../models/usuario.model.js";
import Sucursal from "../models/sucursal.model.js";
import Reserva from "../models/reserva.model.js";
import ExcepcionHorario from "../models/excepcionHorario.model.js";
import JornadaProfesional from "../models/jornadaProfesional.model.js";
import { contextoSucursales, sucursalDe } from "../utils/sucursales.js";

dayjs.extend(utc);
dayjs.extend(timezone);

const TZ = "America/Santiago";
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ESTADOS_ACTIVOS = ["pendiente", "confirmada"];

const fallo = (res, donde, error) => {
  console.error(`❌ Jornadas (${donde}):`, error);
  return res.status(500).json({ message: "Ocurrió un error, intenta de nuevo" });
};

const hoyChile = () => dayjs().tz(TZ).format("YYYY-MM-DD");
const instante = (fecha, hora) => dayjs.tz(`${fecha} ${hora}`, "YYYY-MM-DD HH:mm", TZ);

/** Valida el body de una jornada. */
const leerJornada = (body = {}) => {
  const { fecha, horaInicio, horaFin } = body;
  if (!RE_FECHA.test(fecha || "") || !dayjs(fecha).isValid()) return { error: "Fecha inválida" };
  if (fecha < hoyChile()) return { error: "Esa fecha ya pasó" };
  if (!RE_HORA.test(horaInicio || "") || !RE_HORA.test(horaFin || "")) {
    return { error: "Indica la hora de inicio y de término" };
  }
  if (horaFin <= horaInicio) return { error: "La hora de término debe ser después de la de inicio" };

  let colacionInicio = null;
  let colacionFin = null;
  if (body.colacionInicio || body.colacionFin) {
    if (!RE_HORA.test(body.colacionInicio || "") || !RE_HORA.test(body.colacionFin || "")) {
      return { error: "Revisa el horario de colación" };
    }
    if (body.colacionFin > body.colacionInicio) {
      if (body.colacionInicio < horaInicio || body.colacionFin > horaFin) {
        return { error: "La colación tiene que quedar dentro del horario del día" };
      }
      colacionInicio = body.colacionInicio;
      colacionFin = body.colacionFin;
    }
    // colación de largo cero (ej. 14:00 a 14:00) = sin colación
  }

  const duracionBloque = Number(body.duracionBloque || 30);
  if (!Number.isInteger(duracionBloque) || duracionBloque < 5 || duracionBloque > 240) {
    return { error: "El intervalo debe ser entre 5 y 240 minutos" };
  }
  return {
    datos: {
      fecha,
      horaInicio,
      horaFin,
      colacionInicio,
      colacionFin,
      duracionBloque,
      nota: String(body.nota ?? "").trim().slice(0, 120),
    },
  };
};

/**
 * Reservas activas de ese día del profesional que NO caben en los horarios
 * dados (por hora o por sucursal). Una reserva que empieza en una hora extra
 * de ese día se considera bien (la hora extra sigue vigente).
 */
const reservasQueNoCaben = async ({ ctx, barbero, fecha, horarios }) => {
  const inicioDia = instante(fecha, "00:00").toDate();
  const finDia = instante(fecha, "23:59").toDate();
  const [reservas, extras] = await Promise.all([
    Reserva.find({ barbero, estado: { $in: ESTADOS_ACTIVOS }, fecha: { $gte: inicioDia, $lte: finDia } })
      .populate("cliente", "nombre apellido")
      .populate("servicio", "nombre")
      .lean(),
    ExcepcionHorario.find({ barbero, tipo: "extra", fecha: { $gte: dayjs(inicioDia).subtract(4, "hour").toDate(), $lte: finDia } })
      .select("horaInicio")
      .lean(),
  ]);
  const horasExtra = new Set(extras.map((e) => e.horaInicio));

  return reservas
    .filter((r) => {
      const ini = dayjs(r.fecha).tz(TZ);
      const fin = ini.add(r.duracion || 0, "minute");
      if (horasExtra.has(ini.format("HH:mm"))) return false;
      const suc = sucursalDe(ctx, r);
      const cabe = horarios.some(
        (h) =>
          sucursalDe(ctx, h) === suc &&
          !ini.isBefore(instante(fecha, h.horaInicio)) &&
          !fin.isAfter(instante(fecha, h.horaFin)),
      );
      return !cabe;
    })
    .map((r) => ({
      _id: r._id,
      fecha: r.fecha,
      hora: dayjs(r.fecha).tz(TZ).format("HH:mm"),
      cliente: r.cliente ? `${r.cliente.nombre || ""} ${r.cliente.apellido || ""}`.trim() : r.invitado?.nombre || "Cliente",
      servicio: r.servicio?.nombre || r.servicioSnapshot?.nombre || "Servicio",
      sucursal: r.sucursalSnapshot?.nombre || "",
    }));
};

/** Profesional del negocio (con su horario semanal) o null. */
const profesionalDe = (empresaId, barberoId) =>
  mongoose.isValidObjectId(barberoId)
    ? Usuario.findOne({ _id: barberoId, empresa: empresaId, rol: "barbero" }).populate("horariosDisponibles")
    : null;

const conflicto = (res, reservas) =>
  res.status(409).json({
    code: "RESERVAS_AFECTADAS",
    message: `Hay ${reservas.length} reserva(s) de ese día que quedarían fuera. Muévelas o cancélalas primero.`,
    reservas,
  });

/* ─────────── Endpoints ─────────── */

/** GET /jornadas?barbero=&desde=&hasta= */
export const listarJornadas = async (req, res) => {
  try {
    const empresaId = req.usuario.empresaId;
    const desde = RE_FECHA.test(req.query.desde || "") ? req.query.desde : hoyChile();
    const hasta = RE_FECHA.test(req.query.hasta || "") ? req.query.hasta : dayjs(desde).add(120, "day").format("YYYY-MM-DD");
    const filtro = { empresa: empresaId, fecha: { $gte: desde, $lte: hasta } };
    if (req.query.barbero && mongoose.isValidObjectId(req.query.barbero)) filtro.barbero = req.query.barbero;

    const jornadas = await JornadaProfesional.find(filtro)
      .sort({ fecha: 1 })
      .populate("sucursal", "nombre activa")
      .populate("barbero", "nombre apellido")
      .lean();
    return res.json({ jornadas });
  } catch (error) {
    return fallo(res, "listar", error);
  }
};

/** POST /jornadas  (crea o reemplaza la jornada de ese profesional ese día) */
export const guardarJornada = async (req, res) => {
  try {
    const empresaId = req.usuario.empresaId;
    const empresa = await Empresa.findById(empresaId).select("modulos").lean();
    const ctx = await contextoSucursales(empresa);
    if (!ctx) return res.status(400).json({ message: "Primero crea al menos una sucursal activa" });

    const { datos, error } = leerJornada(req.body);
    if (error) return res.status(400).json({ message: error });

    const barbero = await profesionalDe(empresaId, req.body.barbero);
    if (!barbero) return res.status(404).json({ message: "Profesional no encontrado" });

    if (!mongoose.isValidObjectId(req.body.sucursal)) return res.status(400).json({ message: "Elige la sucursal" });
    const sucursal = await Sucursal.findOne({ _id: req.body.sucursal, empresa: empresaId, activa: true }).lean();
    if (!sucursal) return res.status(400).json({ message: "Esa sucursal no está disponible" });

    // ¿Las reservas ya tomadas ese día caben en la nueva jornada?
    const fueraDeHorario = await reservasQueNoCaben({
      ctx,
      barbero: barbero._id,
      fecha: datos.fecha,
      horarios: [{ ...datos, sucursal: sucursal._id }],
    });
    if (fueraDeHorario.length) return conflicto(res, fueraDeHorario);

    const jornada = await JornadaProfesional.findOneAndUpdate(
      { barbero: barbero._id, fecha: datos.fecha },
      { $set: { ...datos, empresa: empresaId, barbero: barbero._id, sucursal: sucursal._id } },
      { new: true, upsert: true, runValidators: true },
    );
    return res.status(201).json({ jornada });
  } catch (error) {
    return fallo(res, "guardar", error);
  }
};

/** DELETE /jornadas/:id  (ese día vuelve al horario semanal) */
export const eliminarJornada = async (req, res) => {
  try {
    const empresaId = req.usuario.empresaId;
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Jornada inválida" });
    const jornada = await JornadaProfesional.findOne({ _id: req.params.id, empresa: empresaId });
    if (!jornada) return res.status(404).json({ message: "Jornada no encontrada" });

    if (jornada.fecha >= hoyChile()) {
      const empresa = await Empresa.findById(empresaId).select("modulos").lean();
      const ctx = await contextoSucursales(empresa);
      const barbero = await profesionalDe(empresaId, jornada.barbero);
      if (ctx && barbero) {
        const diaSemana = dayjs.tz(`${jornada.fecha} 12:00`, "YYYY-MM-DD HH:mm", TZ).day();
        const semanales = (barbero.horariosDisponibles || []).filter((h) => Number(h.diaSemana) === diaSemana);
        const fueraDeHorario = await reservasQueNoCaben({
          ctx,
          barbero: barbero._id,
          fecha: jornada.fecha,
          horarios: semanales,
        });
        if (fueraDeHorario.length) return conflicto(res, fueraDeHorario);
      }
    }

    await jornada.deleteOne();
    return res.json({ ok: true });
  } catch (error) {
    return fallo(res, "eliminar", error);
  }
};
