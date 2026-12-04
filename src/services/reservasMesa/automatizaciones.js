// Automatizaciones del módulo de reservas de mesa:
//  - Saludo de cumpleaños por correo, X días antes, a los clientes que
//    dejaron su cumpleaños (día y mes) y aceptaron promociones.
//  - Resumen del mes al dueño (el día 1, con los números del mes anterior).
// Las corre cron/automatizacionesMesaCron.js. Cada envío se marca antes de
// mandarlo (atómico), así un reinicio o dos instancias no lo repiten.
import mongoose from "mongoose";
import Empresa from "../../models/empresa.model.js";
import ConfiguracionReservasMesa from "../../models/configuracionReservasMesa.model.js";
import ClienteReservaMesa from "../../models/clienteReservaMesa.model.js";
import ReservaMesa from "../../models/reservaMesa.model.js";
import { correoCumpleanos, correoResumenMensual } from "./correos.js";
import { hoyChile, sumarDias, diaSemana } from "./tiempo.js";

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const ESTADOS_LLEGARON = ["llego", "completada"];
const PAUSA_ENTRE_CORREOS_MS = 600; // límite de envíos por segundo de Resend
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

const empresaActiva = async (id) => {
  const empresa = await Empresa.findById(id)
    .select("nombre slug telefono direccion redes correo estado estadoSuscripcion modulos")
    .lean();
  if (!empresa?.modulos?.reservasMesas || empresa.estado === "inactivo") return null;
  if (["suspendido", "cancelado"].includes(empresa.estadoSuscripcion)) return null;
  return empresa;
};

const esBisiesto = (anio) => (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0;

/* ─────────── Cumpleaños ─────────── */

/**
 * Manda el saludo a quienes cumplen años en `diasAntes` días. Quien nació un
 * 29 de febrero recibe el saludo como si fuera el 28 en los años no bisiestos.
 * @returns cantidad de saludos enviados
 */
export const enviarSaludosCumpleanos = async (ahora = new Date()) => {
  const configs = await ConfiguracionReservasMesa.find({ "cumpleanosAuto.activo": true }).lean();
  let enviados = 0;

  for (const config of configs) {
    const empresa = await empresaActiva(config.empresa);
    if (!empresa || !config.cumpleanosAuto?.mensaje) continue;

    const objetivo = sumarDias(hoyChile(ahora), Number(config.cumpleanosAuto.diasAntes) || 0);
    const [anio, mes, dia] = objetivo.split("-").map(Number);
    const dias = mes === 2 && dia === 28 && !esBisiesto(anio) ? [28, 29] : [dia];

    const clientes = await ClienteReservaMesa.find({
      empresa: empresa._id,
      "promociones.acepta": true,
      email: { $ne: "" },
      "cumpleanos.mes": mes,
      "cumpleanos.dia": { $in: dias },
      "cumpleanos.saludadoAnio": { $ne: anio },
    })
      .select("_id")
      .lean();

    for (const { _id } of clientes) {
      // Se marca antes de enviar: nunca dos saludos el mismo año
      const cliente = await ClienteReservaMesa.findOneAndUpdate(
        { _id, "cumpleanos.saludadoAnio": { $ne: anio } },
        { $set: { "cumpleanos.saludadoAnio": anio } },
        { new: true },
      ).lean();
      if (!cliente) continue;
      const ok = await correoCumpleanos(cliente, empresa, {
        asunto: config.cumpleanosAuto.asunto,
        mensaje: config.cumpleanosAuto.mensaje,
      });
      if (ok) enviados += 1;
      await esperar(PAUSA_ENTRE_CORREOS_MS);
    }
  }
  return enviados;
};

/* ─────────── Resumen del mes ─────────── */

/** "2026-12" → "2026-11" */
export const mesAnterior = (mes) => {
  const [a, m] = mes.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
};

const rangoMes = (mes) => ({ $gte: `${mes}-01`, $lte: `${mes}-31` });

/** Números de un mes ("YYYY-MM") de un local. */
export const datosResumenMensual = async (empresaId, mes) => {
  const empresa = new mongoose.Types.ObjectId(String(empresaId));
  const delMes = { empresa, fecha: rangoMes(mes) };
  const noCanceladas = { ...delMes, estado: { $ne: "cancelada" } };

  const [reservas, canceladas, anteriores, porSector, porFecha, porCliente, nuevosPromociones] = await Promise.all([
    ReservaMesa.find(noCanceladas).select("personas estado origen cumpleanos.es").lean(),
    ReservaMesa.countDocuments({ ...delMes, estado: "cancelada" }),
    ReservaMesa.aggregate([
      { $match: { empresa, fecha: rangoMes(mesAnterior(mes)), estado: { $ne: "cancelada" } } },
      { $group: { _id: null, reservas: { $sum: 1 }, personas: { $sum: "$personas" } } },
    ]),
    ReservaMesa.aggregate([
      { $match: noCanceladas },
      { $group: { _id: "$sector.nombre", personas: { $sum: "$personas" } } },
      { $sort: { personas: -1 } },
    ]),
    ReservaMesa.aggregate([{ $match: noCanceladas }, { $group: { _id: "$fecha", personas: { $sum: "$personas" } } }]),
    ReservaMesa.aggregate([
      { $match: noCanceladas },
      { $group: { _id: "$cliente.telefonoNormalizado", nombre: { $first: "$cliente.nombre" }, reservas: { $sum: 1 } } },
      { $sort: { reservas: -1 } },
    ]),
    ClienteReservaMesa.countDocuments({
      empresa,
      "promociones.acepta": true,
      "promociones.aceptoEn": {
        $gte: new Date(`${mes}-01T00:00:00-03:00`),
        $lt: new Date(`${sumarDias(`${mes}-28`, 4).slice(0, 7)}-01T00:00:00-03:00`),
      },
    }),
  ]);

  // Clientes nuevos: su primera reserva (no cancelada) fue este mes
  const telefonos = porCliente.map((c) => c._id);
  const conAnteriores = telefonos.length
    ? await ReservaMesa.distinct("cliente.telefonoNormalizado", {
        empresa,
        "cliente.telefonoNormalizado": { $in: telefonos },
        fecha: { $lt: `${mes}-01` },
        estado: { $ne: "cancelada" },
      })
    : [];

  // Días de la semana más llenos (personas)
  const porDia = new Map();
  for (const f of porFecha) {
    const d = diaSemana(f._id);
    porDia.set(d, (porDia.get(d) || 0) + f.personas);
  }

  const llegaron = reservas.filter((r) => ESTADOS_LLEGARON.includes(r.estado)).length;
  const noLlegaron = reservas.filter((r) => r.estado === "no_asistio").length;

  return {
    mes,
    reservas: reservas.length,
    personas: reservas.reduce((s, r) => s + (r.personas || 0), 0),
    llegaron,
    noLlegaron,
    porcentajeNoLlego: llegaron + noLlegaron ? Math.round((noLlegaron / (llegaron + noLlegaron)) * 100) : 0,
    porWeb: reservas.filter((r) => r.origen === "web").length,
    cumpleanos: reservas.filter((r) => r.cumpleanos?.es).length,
    canceladas,
    anterior: { reservas: anteriores[0]?.reservas || 0, personas: anteriores[0]?.personas || 0 },
    porSector: porSector.map((s) => ({ nombre: s._id || "Sin sector", valor: s.personas })),
    diasFuertes: [...porDia.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([d, valor]) => ({ nombre: DIAS[d], valor })),
    clientes: porCliente.length,
    clientesNuevos: porCliente.length - conAnteriores.length,
    frecuentes: porCliente
      .filter((c) => c.reservas > 1)
      .slice(0, 3)
      .map((c) => ({ nombre: c.nombre, valor: c.reservas })),
    nuevosPromociones,
  };
};

/** Correo donde llega el resumen: el configurado o el del negocio. */
export const destinoResumen = (config, empresa) => config?.resumenMensual?.correo || empresa?.correo || "";

/**
 * Día 1: manda a cada local el resumen del mes anterior (si tuvo reservas).
 * @returns cantidad de resúmenes enviados
 */
export const enviarResumenesMensuales = async (ahora = new Date()) => {
  const mes = mesAnterior(hoyChile(ahora).slice(0, 7));
  const configs = await ConfiguracionReservasMesa.find({
    "resumenMensual.activo": { $ne: false },
    "resumenMensual.ultimoEnviado": { $ne: mes },
  }).lean();

  let enviados = 0;
  for (const config of configs) {
    const empresa = await empresaActiva(config.empresa);
    const to = destinoResumen(config, empresa);
    if (!empresa || !to) continue;

    const datos = await datosResumenMensual(empresa._id, mes);
    if (!datos.reservas && !datos.canceladas) continue; // sin movimiento, no se molesta

    // Se marca antes de enviar: un solo resumen por mes
    const marcado = await ConfiguracionReservasMesa.findOneAndUpdate(
      { _id: config._id, "resumenMensual.ultimoEnviado": { $ne: mes } },
      { $set: { "resumenMensual.ultimoEnviado": mes } },
    );
    if (!marcado) continue;
    if (await correoResumenMensual(to, empresa, datos)) enviados += 1;
    await esperar(PAUSA_ENTRE_CORREOS_MS);
  }
  return enviados;
};
