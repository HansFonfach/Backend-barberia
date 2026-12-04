import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";
import timezone from "dayjs/plugin/timezone.js";
import excepcionHorarioModel from "../models/excepcionHorario.model.js";
import reservaModel from "../models/reserva.model.js";
import { horariosEfectivosDelDia, horariosDeSucursal } from "../utils/sucursales.js";

dayjs.extend(utc);
dayjs.extend(timezone);

export const validarDisponibilidad = async ({
  barberoDoc,
  barbero,
  servicio,
  fecha,
  hora,
  duracionServicio,
  excluirReservaId = null,
  // Módulo "sucursales" (opcionales): la nueva hora tiene que ser un día en
  // que el profesional atiende en esa sucursal
  ctxSucursales = null,
  sucursalId = null,
}) => {
  const horaFormateada = hora.length === 5 ? hora : `${hora}:00`;
  const inicioReservaChile = dayjs.tz(
    `${fecha} ${horaFormateada}`,
    "YYYY-MM-DD HH:mm",
    "America/Santiago",
  );

  const finReservaChile = inicioReservaChile.add(duracionServicio, "minute");
  const diaSemana = inicioReservaChile.day();

  // 👇 movido arriba para reusar en horarios extra y excepciones
  const inicioBusqueda = inicioReservaChile
    .startOf("day")
    .subtract(4, "hour")
    .utc()
    .toDate();
  const finBusqueda = inicioReservaChile
    .endOf("day")
    .add(4, "hour")
    .utc()
    .toDate();

  // Horarios del día
  let { horarios: horariosDelDia } = await horariosEfectivosDelDia({
    ctx: ctxSucursales,
    barberoDoc,
    fecha,
    diaSemana,
  });
  if (ctxSucursales && sucursalId) {
    const atiende = horariosDelDia.length > 0;
    horariosDelDia = horariosDeSucursal(ctxSucursales, horariosDelDia, sucursalId);
    if (atiende && !horariosDelDia.length) {
      return { ok: false, message: "Ese día el profesional atiende en otra sucursal" };
    }
  }

  // 👇 NUEVO: horas extra del día
  const horasExtraDelDia = await excepcionHorarioModel.find({
    barbero,
    tipo: "extra",
    fecha: { $gte: inicioBusqueda, $lt: finBusqueda },
  });

  if (!horariosDelDia.length && !horasExtraDelDia.length)
    return { ok: false, message: "El barbero no trabaja este día" };

  let bloqueValido = null;

  // 1) Horario normal
  for (const h of horariosDelDia) {
    const ini = dayjs.tz(
      `${fecha} ${h.horaInicio}`,
      "YYYY-MM-DD HH:mm",
      "America/Santiago",
    );
    const fin = dayjs.tz(
      `${fecha} ${h.horaFin}`,
      "YYYY-MM-DD HH:mm",
      "America/Santiago",
    );
    if (
      inicioReservaChile.isSameOrAfter(ini) &&
      finReservaChile.isSameOrBefore(fin)
    ) {
      bloqueValido = { inicio: ini, fin };
      break;
    }
  }

  // 2) 👇 NUEVO: horas extra ("inicio libre": desde su hora de inicio el
  // servicio puede terminar hasta el cierre del día o el fin de la extra)
  const cierreDia = horariosDelDia.reduce((max, h) => {
    if (!h.horaFin) return max;
    const f = dayjs.tz(`${fecha} ${h.horaFin}`, "YYYY-MM-DD HH:mm", "America/Santiago");
    return !max || f.isAfter(max) ? f : max;
  }, null);

  if (!bloqueValido) {
    for (const he of horasExtraDelDia) {
      if (!he.horaFin) continue;

      const ini = dayjs.tz(
        `${fecha} ${he.horaInicio}`,
        "YYYY-MM-DD HH:mm",
        "America/Santiago",
      );
      const fin = dayjs.tz(
        `${fecha} ${he.horaFin}`,
        "YYYY-MM-DD HH:mm",
        "America/Santiago",
      );

      const limite = cierreDia && cierreDia.isAfter(fin) ? cierreDia : fin;
      if (
        (inicioReservaChile.isSameOrAfter(ini) &&
          finReservaChile.isSameOrBefore(fin)) ||
        (inicioReservaChile.isSame(ini) &&
          finReservaChile.isSameOrBefore(limite))
      ) {
        bloqueValido = { inicio: ini, fin: limite };
        break;
      }
    }
  }

  if (!bloqueValido) {
    return {
      ok: false,
      message: "El servicio no cabe en el horario del profesional",
    };
  }

  const excepciones = await excepcionHorarioModel.find({
    barbero,
    fecha: { $gte: inicioBusqueda, $lt: finBusqueda },
    tipo: "bloqueo",
  });

  const horasBloqueadas = excepciones.map((e) =>
    dayjs(e.fecha).tz("America/Santiago").format("HH:mm"),
  );

  if (horasBloqueadas.includes(horaFormateada))
    return { ok: false, message: "La hora está bloqueada por el barbero" };

  // Colisiones (sin cambios)
  const reservasDelDia = await reservaModel.find({
    barbero,
    fecha: { $gte: inicioBusqueda, $lt: finBusqueda },
    estado: { $in: ["pendiente", "confirmada"] },
    ...(excluirReservaId ? { _id: { $ne: excluirReservaId } } : {}),
  });

  for (const r of reservasDelDia) {
    const ini = dayjs(r.fecha).tz("America/Santiago");
    const fin = ini.add(r.duracion, "minute");
    if (inicioReservaChile.isBefore(fin) && finReservaChile.isAfter(ini))
      return { ok: false, message: "La hora ya está ocupada" };
  }

  return { ok: true, inicioReservaChile, finReservaChile };
};
