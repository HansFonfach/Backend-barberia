// utils/ajustarDuracionSuscripciones.js
//
// Cuando un negocio ALARGA la duración de un plan de suscripción (ej. "La
// Santa Dupla" pasa de 30 a 40 días), las suscripciones de ese plan que
// siguen vigentes pasan a la nueva duración. Si no, quedan con la "foto" del
// plan de cuando se suscribieron y vencen antes de lo que el negocio ofrece.
//
// Incluye las suscripciones ANTIGUAS (tipos fijos de antes de los planes de
// la app, ej. tipoPlan "combo_visita_corte_barba" = "La Santa Dupla") del
// mismo negocio cuyo nombre coincide con el del plan.
//
// Qué se toca (siempre contado desde la fecha de inicio de cada una):
//  - Activas: se les alarga la fecha de fin.
//  - Vencidas solo por fecha: se reactivan si con la nueva duración todavía
//    estarían vigentes, les quedan servicios y no tienen otra suscripción
//    más nueva en ese negocio.
// Qué NO se toca:
//  - Canceladas a mano (historial: true).
//  - Las que ya usaron todos sus servicios.
//  - Si el plan se ACORTA: nunca se le quitan días a alguien que ya pagó.
import Suscripcion from "../models/suscripcion.model.js";
import Usuario from "../models/usuario.model.js";
import { usoSuscripcion } from "./usoSuscripcion.js";

const MS_POR_DIA = 24 * 60 * 60 * 1000;

// Nombres de los planes antiguos (mismos que muestra el front)
export const NOMBRES_PLANES_ANTIGUOS = {
  creditos: "La Santa Navaja",
  combo_visita_corte_barba: "La Santa Dupla",
  padre_e_hijo: "En el nombre del padre y del hijo",
  barba: "La Santa Barba",
};

const normalizar = (t = "") =>
  t.toString().normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

const sumarDias = (fecha, dias) => {
  const d = new Date(fecha);
  d.setDate(d.getDate() + Number(dias));
  return d;
};

const nombreUsuario = (sus) =>
  sus.usuario
    ? `${sus.usuario.nombre || ""} ${sus.usuario.apellido || ""}`.trim()
    : String(sus._id);

/**
 * @param plan  documento PlanSuscripcion (ya con la duración nueva)
 * @param opciones.aplicar  false = solo informa qué haría (prueba)
 * @param opciones.incluirOmitidas  true = también devuelve las que no se
 *        tocan, con el motivo (para revisar)
 * @returns [{ suscripcionId, usuario, antigua, fechaInicio, finAntes, finNuevo, accion, motivo }]
 *          accion: "alargada" | "reactivada" | "sin cambios"
 */
export const ajustarDuracionSuscripcionesDePlan = async (
  plan,
  { aplicar = true, incluirOmitidas = false, ahora = new Date() } = {},
) => {
  const duracion = Number(plan.duracionDias);
  if (!duracion || duracion <= 0) return [];

  const tiposAntiguos = Object.entries(NOMBRES_PLANES_ANTIGUOS)
    .filter(([, nombre]) => normalizar(nombre) === normalizar(plan.nombre))
    .map(([tipo]) => tipo);

  const condiciones = [{ plan: plan._id, tipoPlan: "plan_personalizado" }];
  if (tiposAntiguos.length && plan.empresa) {
    condiciones.push({ empresa: plan.empresa, tipoPlan: { $in: tiposAntiguos } });
  }

  const suscripciones = await Suscripcion.find({ $or: condiciones })
    .sort({ fechaInicio: 1 })
    .populate("usuario", "nombre apellido");

  const resultado = [];

  for (const sus of suscripciones) {
    const antigua = sus.tipoPlan !== "plan_personalizado";
    const finNuevo = sumarDias(sus.fechaInicio, duracion);
    const fila = {
      suscripcionId: sus._id,
      usuario: nombreUsuario(sus),
      antigua,
      fechaInicio: sus.fechaInicio,
      finAntes: sus.fechaFin,
      finNuevo,
      accion: "sin cambios",
      motivo: "",
    };
    const omitir = (motivo) => {
      if (incluirOmitidas) resultado.push({ ...fila, motivo });
    };

    if (sus.historial) {
      omitir("cancelada a mano");
      continue;
    }

    const diasActuales = Math.round((sus.fechaFin - sus.fechaInicio) / MS_POR_DIA);
    if (finNuevo <= sus.fechaFin || diasActuales >= duracion) {
      omitir(`ya dura ${diasActuales} días`);
      continue;
    }

    const snapAntes = sus.planSnapshot?.duracionDias;
    const cicloAntes = sus.planSnapshot?.cicloDias;
    // Plan de un solo ciclo (el ciclo = la duración): el ciclo crece con él
    const cicloNuevo = !cicloAntes || cicloAntes >= snapAntes ? duracion : cicloAntes;

    const conDuracionNueva = () => ({
      ...sus.toObject(),
      fechaFin: finNuevo,
      ...(antigua
        ? {}
        : {
            planSnapshot: {
              ...(sus.planSnapshot?.toObject?.() || sus.planSnapshot || {}),
              duracionDias: duracion,
              cicloDias: cicloNuevo,
            },
          }),
    });

    if (sus.activa) {
      fila.accion = "alargada";
    } else {
      if (finNuevo <= ahora) {
        omitir(`con ${duracion} días igual ya habría vencido`);
        continue;
      }
      if (sus.fechaFin > ahora) {
        omitir("desactivada porque usó todos sus servicios");
        continue;
      }
      const usuarioId = sus.usuario?._id || sus.usuario;
      const masNueva = await Suscripcion.exists({
        usuario: usuarioId,
        empresa: sus.empresa,
        _id: { $ne: sus._id },
        fechaInicio: { $gt: sus.fechaInicio },
      });
      if (masNueva) {
        omitir("tiene una suscripción más nueva");
        continue;
      }
      const otraActiva = await Suscripcion.exists({
        usuario: usuarioId,
        empresa: sus.empresa,
        activa: true,
      });
      if (otraActiva) {
        omitir("tiene otra suscripción activa");
        continue;
      }
      const uso = await usoSuscripcion(conDuracionNueva(), { ahora });
      if (uso.restantes <= 0) {
        omitir("ya usó todos sus servicios");
        continue;
      }
      fila.accion = "reactivada";
    }

    if (aplicar) {
      sus.fechaFin = finNuevo;
      if (!antigua) {
        sus.planSnapshot.duracionDias = duracion;
        sus.planSnapshot.cicloDias = cicloNuevo;
      }
      if (fila.accion === "reactivada") sus.activa = true;
      await sus.save();

      if (fila.accion === "reactivada") {
        await Usuario.findByIdAndUpdate(sus.usuario?._id || sus.usuario, {
          $set: { suscrito: true },
        });
      }
    }

    resultado.push(fila);
  }

  return resultado;
};
