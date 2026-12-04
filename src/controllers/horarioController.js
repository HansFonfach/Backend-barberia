import Horario from "../models/horario.model.js";
import Usuario from "../models/usuario.model.js";
import Reserva from "../models/reserva.model.js";
import ExcepcionHorarioModel from "../models/excepcionHorario.model.js";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";
import timezone from "dayjs/plugin/timezone.js";
import isSameOrAfter from "dayjs/plugin/isSameOrAfter.js";
import isSameOrBefore from "dayjs/plugin/isSameOrBefore.js";
import { verificarFeriadoConComportamiento } from "../utils/feriados.js";
import { generarBloquesDesdeHorario } from "../utils/generarBloquesDesdeHorario.js";
import barberoServicioModel from "../models/barberoServicio.model.js";
import suscripcionModel from "../models/suscripcion.model.js";
import horarioModel from "../models/horario.model.js";
import empresaModel from "../models/empresa.model.js";
import feriadoEmpresaModel from "../models/feriadoEmpresa.model.js";
import { resolverPrecioEspecial } from "../utils/precioEspecial.js";
import Sucursal from "../models/sucursal.model.js";
import mongoose from "mongoose";
import {
  contextoSucursales,
  horariosEfectivosDelDia,
  horariosDeSucursal,
  servicioEnSucursal,
  sucursalActiva,
  sucursalDe,
  precioFinalEnSucursal,
} from "../utils/sucursales.js";

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(isSameOrAfter);
dayjs.extend(isSameOrBefore);

/* =====================================================
    FUNCIONES AUXILIARES
  ===================================================== */

const calcularHuecosDisponibles = (
  reservasDelDia,
  bloque,
  fecha,
  horasBloqueadas = [],
) => {
  const bloqueInicio = dayjs.isDayjs(bloque.inicio)
    ? bloque.inicio
    : dayjs.tz(
        `${fecha} ${bloque.inicio}`,
        "YYYY-MM-DD HH:mm",
        "America/Santiago",
      );

  const bloqueFin = dayjs.isDayjs(bloque.fin)
    ? bloque.fin
    : dayjs.tz(
        `${fecha} ${bloque.fin}`,
        "YYYY-MM-DD HH:mm",
        "America/Santiago",
      );

  // ✅ Reservas reales + horas bloqueadas como ocupaciones ficticias de 30 min
  const todasLasOcupaciones = [
    ...reservasDelDia.map((r) => {
      const inicio = dayjs(r.fecha).tz("America/Santiago");
      return { inicio, fin: inicio.add(r.duracion, "minute") };
    }),
    ...horasBloqueadas.map((hora) => {
      const inicio = dayjs.tz(
        `${fecha} ${hora}`,
        "YYYY-MM-DD HH:mm",
        "America/Santiago",
      );
      return { inicio, fin: inicio.add(30, "minute") };
    }),
  ]
    .filter((r) => r.fin.isAfter(bloqueInicio) && r.inicio.isBefore(bloqueFin))
    .sort((a, b) => a.inicio.diff(b.inicio));

  const huecos = [];
  let cursor = bloqueInicio;

  for (const r of todasLasOcupaciones) {
    const inicioOcupacion = r.inicio.isBefore(bloqueInicio)
      ? bloqueInicio
      : r.inicio;

    if (cursor.isBefore(inicioOcupacion)) {
      huecos.push({
        inicio: cursor,
        fin: inicioOcupacion,
        duracion: inicioOcupacion.diff(cursor, "minute"),
      });
    }

    if (r.fin.isAfter(cursor)) cursor = r.fin;
  }

  if (cursor.isBefore(bloqueFin)) {
    huecos.push({
      inicio: cursor,
      fin: bloqueFin,
      duracion: bloqueFin.diff(cursor, "minute"),
    });
  }

  return huecos;
};

/**
 * Solo genera inicios donde el servicio COMPLETO cabe
 */
const generarIniciosEnHueco = (hueco, intervalo, duracionServicio) => {
  const inicios = [];
  let horaActual = hueco.inicio;

  while (horaActual.add(duracionServicio, "minute").isSameOrBefore(hueco.fin)) {
    inicios.push(horaActual.format("HH:mm"));
    horaActual = horaActual.add(intervalo, "minute");
  }

  return inicios;
};

/* =====================================================
    CONTROLLER
  ===================================================== */

export const getHorasDisponibles = async (req, res) => {
  try {
    const { id: barberoId } = req.params;
    const { fecha, servicioId } = req.query;
    // "principal" = la sucursal principal (ej. reagendar una reserva sin sucursal)
    const sucursalIdPedido = req.query.sucursalId || null;
    const usuario = req.usuario;
    const rolUsuario = req.usuario?.rol;

    if (!fecha || !servicioId) {
      return res.status(400).json({ message: "Fecha y servicio requeridos" });
    }

    const ahora = dayjs().tz("America/Santiago");
    const fechaConsulta = dayjs.tz(fecha, "YYYY-MM-DD", "America/Santiago");

    if (!fechaConsulta.isValid()) {
      return res.status(400).json({ message: "Fecha inválida" });
    }

    /* ================= SERVICIO ================= */
    const barberoServicio = await barberoServicioModel
      .findOne({
        barbero: barberoId,
        servicio: servicioId,
        activo: true,
      })
      .populate("servicio");

    if (!barberoServicio) {
      return res.status(400).json({
        message: "Servicio no disponible para este barbero",
      });
    }

    const duracionServicio = Number(barberoServicio.duracion);

    /* ================= BARBERO ================= */
    const barbero = await Usuario.findById(barberoId).populate(
      "horariosDisponibles",
    );

    if (!barbero) {
      return res.status(404).json({ message: "Barbero no encontrado" });
    }

    /* ================= EMPRESA ================= */
    const empresaDoc = await empresaModel.findById(barbero.empresa);
    // Módulo "sucursales": null si el negocio no lo usa (todo igual que antes)
    const ctxSuc = await contextoSucursales(empresaDoc);

    /* ================= FERIADOS =================
       El catálogo de feriados (fecha/nombre) sigue siendo compartido por
       toda la plataforma — eso está bien, son feriados nacionales. Lo que
       NO puede ser global es si ESTA empresa los trabaja: eso se resuelve
       contra FeriadoEmpresa, scopeado a barbero.empresa. Si la empresa
       nunca se pronunció sobre este feriado puntual, se trata como
       cerrado — salvo que un profesional ya tuviera el opt-in individual
       de antes de este cambio, en cuyo caso se respeta (no le apagamos
       algo que ya tenía activado). */
    const feriado = await verificarFeriadoConComportamiento(fecha);
    let trabajaFeriado = false;
    let excepcionFeriado = null;

    if (feriado) {
      const inicioFeriado = fechaConsulta
        .startOf("day")
        .subtract(4, "hour")
        .utc()
        .toDate();
      const finFeriado = fechaConsulta
        .endOf("day")
        .add(4, "hour")
        .utc()
        .toDate();

      const feriadoEmpresa = await feriadoEmpresaModel
        .findOne({ empresa: barbero.empresa, feriado: feriado._id })
        .lean();

      let empresaAbierta;
      if (feriadoEmpresa) {
        empresaAbierta = feriadoEmpresa.habilitado === true;
      } else {
        const yaHabiaOptIn = await ExcepcionHorarioModel.exists({
          barbero: barberoId,
          tipo: "trabajo_feriado",
          fecha: { $gte: inicioFeriado, $lt: finFeriado },
        });
        empresaAbierta = !!yaHabiaOptIn;
      }

      if (!empresaAbierta) {
        return res.json({
          fecha,
          horas: [],
          esFeriado: true,
          nombreFeriado: feriado.nombre,
          mensaje: `Feriado: ${feriado.nombre}. No se trabaja este día.`,
        });
      }

      excepcionFeriado = await ExcepcionHorarioModel.findOne({
        barbero: barberoId,
        tipo: "trabajo_feriado",
        fecha: { $gte: inicioFeriado, $lt: finFeriado },
      });

      if (!excepcionFeriado) {
        return res.json({
          fecha,
          horas: [],
          esFeriado: true,
          nombreFeriado: feriado.nombre,
          mensaje: `Feriado: ${feriado.nombre}. Este profesional no trabaja este día.`,
        });
      }

      // Si el admin restringió los servicios disponibles este feriado y
      // el que se está consultando no está en la lista, no hay nada que
      // ofrecer — cortamos acá, antes de calcular ningún bloque.
      if (excepcionFeriado.serviciosPermitidos?.length) {
        const servicioPermitidoFeriado = excepcionFeriado.serviciosPermitidos
          .map((s) => s.toString())
          .includes(servicioId);

        if (!servicioPermitidoFeriado) {
          return res.json({
            fecha,
            horas: [],
            esFeriado: true,
            nombreFeriado: feriado.nombre,
            mensaje: `Este servicio no está disponible en el feriado "${feriado.nombre}".`,
          });
        }
      }

      trabajaFeriado = true;
    }

    /* ================= SUSCRIPCIÓN ================= */
    let suscripcionActiva = null;

    if (usuario && empresaDoc?.permiteSuscripcion) {
      suscripcionActiva = await suscripcionModel.findOne({
        usuario: usuario.id,
        activa: true,
        fechaInicio: { $lte: new Date() },
        fechaFin: { $gte: new Date() },
      });
    }

    /* ================= LÍMITE DE DÍAS ================= */

    const diasPermitidos = empresaDoc?.diasMostradosCalendario ?? 15;
    // 🔥 Días de anticipación que le da la suscripción activa: si viene de
    // un plan creado desde la app (Gestión de planes de suscripción) se usa
    // lo que ese plan definió; si es una suscripción de las antiguas (sin
    // plan asociado) se mantienen los 40 días de siempre, para no cambiarle
    // el comportamiento a nadie que ya esté suscrito con el sistema viejo.
    const diasVisibilidadSuscripcion =
      suscripcionActiva?.planSnapshot?.diasVisibilidadCalendario ?? 40;
    const limiteNormal = ahora.add(diasPermitidos, "day").endOf("day");
    let limiteDias = limiteNormal;
    if (suscripcionActiva) {
      const limiteSuscripcion = dayjs(suscripcionActiva.fechaInicio)
        .tz("America/Santiago")
        .add(diasVisibilidadSuscripcion, "day")
        .endOf("day");
      limiteDias = limiteSuscripcion.isAfter(limiteNormal)
        ? limiteSuscripcion
        : limiteNormal;
    }

    if (rolUsuario !== "barbero" && fechaConsulta.isAfter(limiteDias, "day")) {
      return res.status(400).json({
        message: suscripcionActiva
          ? `No puedes reservar más allá de los ${diasVisibilidadSuscripcion} días de tu suscripción`
          : `No puedes reservar con más de ${diasPermitidos} días de anticipación`,
      });
    }

    const diaSemana = fechaConsulta.day();
    // Horario semanal de ese día o, con sucursales, su jornada por fecha
    let { horarios: horariosDelDia } = await horariosEfectivosDelDia({
      ctx: ctxSuc,
      barberoDoc: barbero,
      fecha,
      diaSemana,
    });

    // Un feriado con horario propio REEMPLAZA el horario semanal normal
    // de ese día (no se combinan — es un horario aparte, como pidió el
    // negocio). Si el admin no definió horario propio para este feriado,
    // se sigue usando el horario habitual de ese día de la semana, tal
    // como funcionaba antes de este cambio.
    if (
      trabajaFeriado &&
      excepcionFeriado?.horaInicio &&
      excepcionFeriado?.horaFin
    ) {
      horariosDelDia = [
        {
          horaInicio: excepcionFeriado.horaInicio,
          horaFin: excepcionFeriado.horaFin,
          colacionInicio: null,
          colacionFin: null,
          duracionBloque: horariosDelDia[0]?.duracionBloque || 30,
          horasAncla: [],
          sucursal: horariosDelDia[0]?.sucursal || null,
        },
      ];
    }

    /* ================= SUCURSAL =================
       Con sucursales, el cliente elige primero dónde atenderse: solo se
       ofrecen horas si ese día el profesional atiende en esa sucursal y el
       servicio se ofrece ahí. Sin sucursalId (front antiguo) no se filtra:
       la reserva queda en la sucursal donde atiende ese día. */
    let sucursalDelDia = ctxSuc && horariosDelDia[0] ? sucursalDe(ctxSuc, horariosDelDia[0]) : null;
    const sucursalId =
      ctxSuc && sucursalIdPedido === "principal" ? ctxSuc.principalId : sucursalIdPedido;
    if (ctxSuc && sucursalId) {
      if (!sucursalActiva(ctxSuc, sucursalId)) {
        return res.status(400).json({ message: "Esa sucursal no está disponible" });
      }
      if (!servicioEnSucursal(barberoServicio.servicio, sucursalId)) {
        return res.json({ fecha, horas: [], mensaje: "Este servicio no se ofrece en esta sucursal" });
      }
      const atiendeEseDia = horariosDelDia.length > 0;
      horariosDelDia = horariosDeSucursal(ctxSuc, horariosDelDia, sucursalId);
      if (atiendeEseDia && !horariosDelDia.length) {
        return res.json({ fecha, horas: [], mensaje: "Este día atiende en otra sucursal" });
      }
      // Día sin horario (solo horas extra): las horas extra son de la principal
      if (!atiendeEseDia && String(sucursalId) !== ctxSuc.principalId) {
        return res.json({ fecha, horas: [], mensaje: "Este día no atiende en esta sucursal" });
      }
      sucursalDelDia = String(sucursalId);
    }
    // Una sucursal desactivada no recibe reservas
    if (ctxSuc && sucursalDelDia && !sucursalActiva(ctxSuc, sucursalDelDia)) {
      return res.json({ fecha, horas: [], mensaje: "Este día atiende en una sucursal que no está disponible" });
    }

    // Un día sin horario semanal puede tener horas extra creadas a mano
    // (createReserva ya las acepta): en ese caso seguimos y se ofrecen solo
    // las horas extra.
    const tieneHorasExtraElDia =
      !horariosDelDia.length &&
      (await ExcepcionHorarioModel.exists({
        barbero: barberoId,
        tipo: "extra",
        fecha: {
          $gte: fechaConsulta.startOf("day").utc().toDate(),
          $lte: fechaConsulta.endOf("day").utc().toDate(),
        },
      }));

    if (!horariosDelDia.length && !tieneHorasExtraElDia) {
      return res.json({
        fecha,
        horas: [],
        mensaje: trabajaFeriado
          ? "Este profesional no tiene un horario configurado para este feriado"
          : "El barbero no trabaja este día",
      });
    }

    /* ================= RESERVAS ================= */
    const inicioBusqueda = fechaConsulta
      .startOf("day")
      .subtract(4, "hour")
      .utc()
      .toDate();
    const finBusqueda = fechaConsulta
      .endOf("day")
      .add(4, "hour")
      .utc()
      .toDate();

    const reservas = await Reserva.find({
      barbero: barberoId,
      fecha: {
        $gte: inicioBusqueda,
        $lt: finBusqueda,
      },
      estado: { $in: ["pendiente", "confirmada"] },
    });

    const horasReservadas = reservas.map((r) =>
      dayjs(r.fecha).tz("America/Santiago").format("HH:mm"),
    );

    // 👇 NUEVO: contar cuántas reservas hay en cada hora exacta
    const conteoReservasPorHora = {};
    reservas.forEach((r) => {
      const horaStr = dayjs(r.fecha).tz("America/Santiago").format("HH:mm");
      conteoReservasPorHora[horaStr] =
        (conteoReservasPorHora[horaStr] || 0) + 1;
    });

    const vacacion = await ExcepcionHorarioModel.findOne({
      barbero: barberoId,
      tipo: "vacaciones",
      fechaInicio: { $lte: fechaConsulta.endOf("day").utc().toDate() },
      fechaFin: { $gte: fechaConsulta.startOf("day").utc().toDate() },
    });

    if (vacacion) {
      return res.json({
        fecha,
        horas: [],
        bloqueado: true,
        motivo: vacacion.motivo || "Vacaciones",
      });
    }

    /* ================= EXCEPCIONES ================= */
    const inicioDiaUTC = fechaConsulta.startOf("day").utc().toDate();
    const finDiaUTC = fechaConsulta.endOf("day").utc().toDate();

    const excepciones = await ExcepcionHorarioModel.find({
      barbero: barberoId,
      fecha: { $gte: inicioDiaUTC, $lte: finDiaUTC },
    });

    const bloqueoDia = excepciones.find((e) => e.tipo === "bloqueo_dia");
    if (bloqueoDia) {
      return res.json({
        fecha,
        horas: [],
        bloqueado: true,
        motivo: bloqueoDia.motivo || "Día bloqueado",
      });
    }

    const horasBloqueadas = excepciones
      .filter((e) => e.tipo === "bloqueo")
      .map((e) => e.horaInicio);

    const horasExtra = excepciones.filter((e) => e.tipo === "extra");

    /* ================= HORAS DISPONIBLES ================= */
    const horasDisponibles = new Set();
    const horasBase = new Set();
    const mapaPermitidos = {};

    for (const horario of horariosDelDia) {
      const intervalo = Number(horario.duracionBloque);

      // ✅ Construir bloques de trabajo separando colación. Una colación
      // vacía o de largo cero (ej. 14:00 a 14:00 = "no toma colación") no
      // corta el día: antes partía la jornada en dos y un servicio largo que
      // cruzaba esa hora (ej. 12:00 a 15:00) no cabía en ninguno de los dos.
      const tieneColacion =
        !!horario.colacionInicio &&
        !!horario.colacionFin &&
        horario.colacionFin > horario.colacionInicio;
      const bloquesTrabajo = tieneColacion
        ? [
            {
              inicio: dayjs.tz(
                `${fecha} ${horario.horaInicio}`,
                "YYYY-MM-DD HH:mm",
                "America/Santiago",
              ),
              fin: dayjs.tz(
                `${fecha} ${horario.colacionInicio}`,
                "YYYY-MM-DD HH:mm",
                "America/Santiago",
              ),
            },
            {
              inicio: dayjs.tz(
                `${fecha} ${horario.colacionFin}`,
                "YYYY-MM-DD HH:mm",
                "America/Santiago",
              ),
              fin: dayjs.tz(
                `${fecha} ${horario.horaFin}`,
                "YYYY-MM-DD HH:mm",
                "America/Santiago",
              ),
            },
          ]
        : [
            {
              inicio: dayjs.tz(
                `${fecha} ${horario.horaInicio}`,
                "YYYY-MM-DD HH:mm",
                "America/Santiago",
              ),
              fin: dayjs.tz(
                `${fecha} ${horario.horaFin}`,
                "YYYY-MM-DD HH:mm",
                "America/Santiago",
              ),
            },
          ];

      const usaAncla =
        empresaDoc?.configuracion?.usaHorasAncla === true &&
        horario.horasAncla?.length > 0;

      // Poblar mapaPermitidos para el filtro final
      if (usaAncla) {
        horario.horasAncla.forEach((a) => {
          if (a.serviciosPermitidos?.length > 0) {
            mapaPermitidos[a.hora] = a.serviciosPermitidos.map((s) =>
              s.toString(),
            );
          }
        });
      }

      // bloquesEfectivos: se usan solo para generar horasBase (el grid visual)
      const dividirBloqueEnAnclas = (bloque, anclas, fecha) => {
        const anclasDentro = anclas
          .map((a) =>
            dayjs.tz(`${fecha} ${a}`, "YYYY-MM-DD HH:mm", "America/Santiago"),
          )
          .filter(
            (a) => a.isSameOrAfter(bloque.inicio) && a.isBefore(bloque.fin),
          )
          .sort((a, b) => a.diff(b));

        if (!anclasDentro.length) return [bloque];

        const subBloques = [];
        const puntos = [bloque.inicio, ...anclasDentro, bloque.fin];
        for (let i = 0; i < puntos.length - 1; i++) {
          subBloques.push({ inicio: puntos[i], fin: puntos[i + 1] });
        }
        return subBloques;
      };

      const bloquesEfectivos = (
        usaAncla
          ? bloquesTrabajo.flatMap((b) =>
              dividirBloqueEnAnclas(
                b,
                horario.horasAncla.map((a) => a.hora),
                fecha,
              ),
            )
          : bloquesTrabajo
      ).filter((b) => b.inicio.isBefore(b.fin));

      // ===== GENERAR horasBase (grid visual) =====
      for (const bloque of bloquesEfectivos) {
        let cursor = bloque.inicio;
        while (cursor.isBefore(bloque.fin)) {
          horasBase.add(cursor.format("HH:mm"));
          cursor = cursor.add(intervalo, "minute");
        }
      }

      // ===== GENERAR horasDisponibles =====
      // IMPORTANTE: usamos bloquesTrabajo COMPLETOS (sin cortar por anclas)
      // para que servicios largos puedan caber aunque crucen una ancla.
      // Las anclas actúan solo como filtro de inicio válido, no como barrera.
      const bloquesParaDisponibilidad = bloquesTrabajo.filter((b) =>
        b.inicio.isBefore(b.fin),
      );

      for (const bloque of bloquesParaDisponibilidad) {
        const huecos = calcularHuecosDisponibles(
          reservas,
          bloque,
          fecha,
          horasBloqueadas,
        );

        for (const hueco of huecos) {
          if (usaAncla) {
            // Con anclas: probar cada ancla individualmente como posible inicio
            horario.horasAncla.forEach(({ hora, serviciosPermitidos }) => {
              const inicioAncla = dayjs.tz(
                `${fecha} ${hora}`,
                "YYYY-MM-DD HH:mm",
                "America/Santiago",
              );
              const finServicio = inicioAncla.add(duracionServicio, "minute");

              // El servicio está permitido en esta ancla?
              // serviciosPermitidos vacío = todos los servicios permitidos
              const servicioPermitido =
                !serviciosPermitidos?.length ||
                serviciosPermitidos
                  .map((s) => s.toString())
                  .includes(servicioId);

              const cabe =
                inicioAncla.isSameOrAfter(hueco.inicio) &&
                finServicio.isSameOrBefore(hueco.fin);

              if (
                servicioPermitido &&
                cabe &&
                !horasBloqueadas.includes(hora)
              ) {
                horasDisponibles.add(hora);
              }
            });
          } else {
            // Sin anclas: generar inicios cada intervalo minutos
            if (hueco.duracion >= duracionServicio) {
              const inicios = generarIniciosEnHueco(
                hueco,
                intervalo,
                duracionServicio,
              );
              inicios.forEach((hora) => {
                if (!horasBloqueadas.includes(hora)) {
                  horasDisponibles.add(hora);
                }
              });
            }
          }
        }
      }
    }
    const TZ = "America/Santiago";
    // Agregar horas extra

    const horasExtraHabilitadas = new Set(); // 👈 nuevo

    // Hora de cierre del día (la más tarde de sus horarios)
    const cierreDia = horariosDelDia.reduce((max, h) => {
      if (!h.horaFin) return max;
      const fin = dayjs.tz(`${fecha} ${h.horaFin}`, "YYYY-MM-DD HH:mm", TZ);
      return !max || fin.isAfter(max) ? fin : max;
    }, null);

    horasExtra.forEach((he) => {
      if (!he.horaInicio || !he.horaFin) return;
      if (he.serviciosPermitidos?.length > 0) {
        const permitido = he.serviciosPermitidos
          .map((s) => s.toString())
          .includes(servicioId);
        if (!permitido) return;
      }

      const inicioExtra = dayjs.tz(
        `${fecha} ${he.horaInicio}`,
        "YYYY-MM-DD HH:mm",
        TZ,
      );
      const finExtra = dayjs.tz(
        `${fecha} ${he.horaFin}`,
        "YYYY-MM-DD HH:mm",
        TZ,
      );
      // Hora extra = "inicio libre": desde esta hora se puede reservar
      // cualquier servicio permitido, siempre que termine antes del cierre
      // del día (o del fin de la hora extra, si es más tarde) y que no choque
      // con otra reserva ni con un bloqueo (salvo el de esta misma hora: la
      // hora extra la abre).
      const limite =
        cierreDia && cierreDia.isAfter(finExtra) ? cierreDia : finExtra;
      const finServicio = inicioExtra.add(duracionServicio, "minute");
      if (finServicio.isAfter(limite)) return;

      const ocupaciones = [
        ...reservas.map((r) => {
          const ini = dayjs(r.fecha).tz(TZ);
          return { ini, fin: ini.add(Number(r.duracion) || 30, "minute") };
        }),
        ...horasBloqueadas
          .filter((h) => h !== he.horaInicio)
          .map((h) => {
            const ini = dayjs.tz(`${fecha} ${h}`, "YYYY-MM-DD HH:mm", TZ);
            return { ini, fin: ini.add(30, "minute") };
          }),
      ];
      const choca = ocupaciones.some(
        (o) => o.ini.isBefore(finServicio) && o.fin.isAfter(inicioExtra),
      );
      if (choca) return;

      horasDisponibles.add(he.horaInicio);
      horasExtraHabilitadas.add(he.horaInicio);
    });

    /* ================= RESPUESTA FINAL ================= */
    const esPrivilegiado = rolUsuario === "barbero" || rolUsuario === "admin";

    const todasLasHoras = new Set([...horasDisponibles, ...horasReservadas]);

    // Precio por hora: mismo cálculo que hace createReserva al confirmar
    // (precio especial de feriado/hora extra si aplica, si no el precio
    // normal del servicio), resuelto UNA vez acá para que el precio que
    // ve el cliente en el listado sea exactamente el que se le va a
    // cobrar — nunca un cálculo aparte en el frontend.
    const servicioDoc = barberoServicio.servicio;
    const excepcionesConPrecio = [
      ...(excepcionFeriado ? [excepcionFeriado] : []),
      ...horasExtra,
    ];

    const horas = [...todasLasHoras].sort().reduce((acc, hora) => {
      const inicio = dayjs.tz(
        `${fecha} ${hora}`,
        "YYYY-MM-DD HH:mm",
        "America/Santiago",
      );

      if (!esPrivilegiado && inicio.isBefore(ahora)) return acc;
      // Si el admin creó una hora extra a esa misma hora, la hora extra manda
      // (en "Gestión de horarios" se ve como Extra, no como bloqueada).
      if (horasBloqueadas.includes(hora) && !horasExtraHabilitadas.has(hora))
        return acc;
      if (
        mapaPermitidos[hora] &&
        !mapaPermitidos[hora].includes(servicioId) &&
        !horasExtraHabilitadas.has(hora) // 👈 nuevo: si vino de hora extra habilitada, no la bloquees
      )
        return acc;

      if (
        barberoServicio.horasPermitidas?.length > 0 &&
        !barberoServicio.horasPermitidas.includes(hora) &&
        !horasExtraHabilitadas.has(hora)
      )
        return acc;

      const ocupadas = conteoReservasPorHora[hora] || 0;

      const precioEspecialHora = resolverPrecioEspecial(
        excepcionesConPrecio,
        hora,
        servicioId,
      );
      const precio =
        precioEspecialHora != null
          ? precioEspecialHora
          : ctxSuc && (sucursalDelDia || ctxSuc.principalId)
            ? precioFinalEnSucursal(servicioDoc, sucursalDelDia || ctxSuc.principalId, inicio.toDate())
            : servicioDoc?.calcularPrecioFinal
              ? servicioDoc.calcularPrecioFinal(inicio.toDate())
              : Number(servicioDoc?.precio ?? 0);

      acc.push({
        hora,
        estado: ocupadas >= 1 ? "reservada" : "disponible",
        precio,
      });
      return acc;
    }, []);

    return res.json({
      fecha,
      duracionServicio,
      intervaloBase: horariosDelDia[0]?.duracionBloque ?? null,
      horas,
      diasPermitidos: suscripcionActiva ? diasVisibilidadSuscripcion : diasPermitidos,
      esFeriado: trabajaFeriado, // 👈
      ...(ctxSuc
        ? { sucursal: sucursalDelDia || ctxSuc.principalId }
        : {}),
      nombreFeriado: trabajaFeriado ? feriado.nombre : null, // 👈
    });
  } catch (error) {
    console.error("❌ Error getHorasDisponibles:", error);
    return res.status(500).json({ message: error.message });
  }
};

/** Crear horario y asignarlo al barbero */
export const createHorario = async (req, res) => {
  try {
    const {
      barbero,
      diaSemana,
      horaInicio,
      horaFin,
      colacionInicio,
      colacionFin,
      duracionBloque,
      horasAncla, // 👈 nuevo campo opcional
      sucursal, // módulo "sucursales" (opcional): dónde atiende ese día
    } = req.body;

    if (
      !barbero ||
      diaSemana === undefined ||
      !horaInicio ||
      !horaFin ||
      !duracionBloque
    ) {
      return res.status(400).json({
        message: "Faltan campos obligatorios",
      });
    }

    // Sin colación: vacía o de largo cero (ej. 14:00 a 14:00) se guarda vacía
    const sinColacion = !colacionInicio || !colacionFin || colacionFin <= colacionInicio;
    const colacionInicioFinal = sinColacion ? null : colacionInicio;
    const colacionFinFinal = sinColacion ? null : colacionFin;

    // Sucursal del día: solo una sucursal del mismo negocio; si no, principal (null)
    let sucursalFinal = null;
    if (sucursal) {
      const barberoEmp = await Usuario.findById(barbero).select("empresa").lean();
      const existe =
        mongoose.isValidObjectId(sucursal) &&
        (await Sucursal.exists({ _id: sucursal, empresa: barberoEmp?.empresa }));
      if (!existe) return res.status(400).json({ message: "La sucursal elegida no existe" });
      sucursalFinal = sucursal;
    }

    let horario = await Horario.findOne({ barbero, diaSemana });

    if (horario) {
      // 🔁 Actualizar horario base
      horario.horaInicio = horaInicio;
      horario.horaFin = horaFin;
      horario.colacionInicio = colacionInicioFinal;
      horario.colacionFin = colacionFinFinal;
      // Solo se cambia si viene en el body (el front sin sucursales no lo manda)
      if (sucursal !== undefined) horario.sucursal = sucursalFinal;
      horario.duracionBloque = duracionBloque || horario.duracionBloque;

      // ✅ Solo actualiza horasAncla si viene en el body
      if (Array.isArray(horasAncla)) {
        horario.horasAncla = horasAncla;
      }

      await horario.save();

      return res.status(200).json({
        message: "Horario base actualizado correctamente",
        horario,
      });
    }

    // 🆕 Crear nuevo horario base
    const nuevoHorario = await Horario.create({
      barbero,
      diaSemana,
      horaInicio,
      horaFin,
      colacionInicio: colacionInicioFinal,
      colacionFin: colacionFinFinal,
      sucursal: sucursalFinal,
      duracionBloque,
      // ✅ Solo incluye horasAncla si viene y es array válido
      ...(Array.isArray(horasAncla) && { horasAncla }),
    });

    // asociar al barbero
    await Usuario.findByIdAndUpdate(barbero, {
      $addToSet: { horariosDisponibles: nuevoHorario._id },
    });

    return res.status(201).json({
      message: "Horario base creado correctamente",
      horario: nuevoHorario,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: error.message });
  }
};

export const getHorariosByBarbero = async (req, res) => {
  try {
    const { barberoId } = req.params;

    const horarios = await horarioModel.find({ barbero: barberoId });

    if (!horarios.length) {
      return res.status(404).json({
        message: "El barbero aún no tiene un horario asignado",
      });
    }

    res.status(200).json(horarios);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const deleteHorarioBarberoDia = async (req, res) => {
  try {
    const { barberoId, diaSemana } = req.params;

    if (!barberoId || diaSemana === undefined) {
      return res
        .status(400)
        .json({ message: "barbero o dia de semana no encontrado" });
    }

    const eliminado = await horarioModel.findOneAndDelete({
      barbero: barberoId,
      diaSemana: Number(diaSemana),
    });

    return res.status(200).json({
      message: eliminado ? "Horario eliminado" : "No existía horario",
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// controllers/horario.controller.js

export const getHorarioBasePorDia = async (req, res) => {
  try {
    const { barberoId } = req.params;
    const { fecha } = req.query;

    if (!barberoId || !fecha) {
      return res.status(400).json({
        message: "barberoId y fecha son requeridos",
        bloques: [],
      });
    }

    // 🇨🇱 FECHA EN CHILE
    const fechaChile = dayjs.tz(
      `${fecha} 12:00`,
      "YYYY-MM-DD HH:mm",
      "America/Santiago",
    );

    if (!fechaChile.isValid()) {
      return res.status(400).json({
        message: "Fecha inválida",
        bloques: [],
      });
    }

    const diaSemana = fechaChile.day(); // 0 domingo - 6 sábado (CHILE)

    const horario = await Horario.findOne({
      barbero: barberoId,
      diaSemana,
    }).lean();

    if (!horario) {
      return res.status(200).json({
        bloques: [],
        message: "No hay horario base para este día",
      });
    }

    const bloques = generarBloquesDesdeHorario(horario);

    return res.status(200).json({ bloques });
  } catch (error) {
    console.error("❌ ERROR getHorarioBasePorDia:", error);
    return res.status(500).json({
      message: "Error interno del servidor",
      bloques: [],
    });
  }
};

// 🧹 FUNCIÓN ADICIONAL: Para limpiar datos corruptos
export const limpiarDatosCorruptos = async (req, res) => {
  try {
    // Buscar y eliminar registros con horaInicio corrupta
    const registrosCorruptos = await ExcepcionHorarioModel.find({
      $or: [
        { horaInicio: "[object Object]" },
        { horaInicio: { $type: "object" } },
        { horaInicio: { $not: { $regex: /^\d{2}:\d{2}$/ } } },
      ],
    });

    if (registrosCorruptos.length > 0) {
      const idsCorruptos = registrosCorruptos.map((r) => r._id);
      await ExcepcionHorarioModel.deleteMany({ _id: { $in: idsCorruptos } });

      res.json({
        message: `Se eliminaron ${registrosCorruptos.length} registros corruptos`,
        registrosEliminados: registrosCorruptos,
      });
    } else {
      res.json({ message: "No se encontraron registros corruptos" });
    }
  } catch (error) {
    console.error("❌ Error al limpiar datos:", error);
    res.status(500).json({ message: error.message });
  }
};

export const getProximaHoraDisponible = async (req, res) => {
  try {
    const DIAS_A_BUSCAR = 14;
    // Ahora en Chile
    const ahora = dayjs().tz("America/Santiago");

    let mejorSlot = null;

    // Obtener todos los horarios con la información del barbero
    const horarios = await Horario.find().populate("barbero", "nombre");

    // Ordenar horarios por prioridad (podrías ordenar por algún criterio)
    horarios.sort((a, b) => {
      // Priorizar barberos con más disponibilidad, o algún otro criterio
      return a.barbero.nombre.localeCompare(b.barbero.nombre);
    });

    // Buscar en los próximos días
    for (let d = 0; d < DIAS_A_BUSCAR; d++) {
      const diaActual = dayjs()
        .tz("America/Santiago")
        .add(d, "day")
        .startOf("day");
      const diaSemanaActual = diaActual.day(); // 0=domingo, 6=sábado

      // Buscar horarios que apliquen para este día de la semana
      const horariosDelDia = horarios.filter((h) => h.dia === diaSemanaActual);

      if (horariosDelDia.length === 0) {
        continue;
      }

      // Para cada barbero con horario este día
      for (const horario of horariosDelDia) {
        // Rango del día completo en UTC para consultas
        const inicioDiaUTC = diaActual.utc().startOf("day").toDate();
        const finDiaUTC = diaActual.utc().endOf("day").toDate();

        // Obtener reservas del barbero para este día
        const reservas = await Reserva.find({
          barbero: horario.barbero._id,
          fecha: { $gte: inicioDiaUTC, $lte: finDiaUTC },
          estado: { $in: ["pendiente", "confirmada"] },
        });

        // Convertir reservas a horas en Chile
        const horasOcupadas = reservas.map((r) =>
          dayjs(r.fecha).tz("America/Santiago").format("HH:mm"),
        );

        // Verificar excepciones de horario (bloqueos/extra)
        const excepciones = await ExcepcionHorarioModel.find({
          barbero: horario.barbero._id,
          fecha: { $gte: inicioDiaUTC, $lt: finDiaUTC },
        });

        // Filtrar excepciones válidas
        const excepcionesValidas = excepciones.filter(
          (excepcion) =>
            typeof excepcion.horaInicio === "string" &&
            /^\d{2}:\d{2}$/.test(excepcion.horaInicio),
        );

        const horasExtra = excepcionesValidas
          .filter((e) => e.tipo === "extra")
          .map((e) => e.horaInicio);

        const horasBloqueadas = excepcionesValidas
          .filter((e) => e.tipo === "bloqueo")
          .map((e) => e.horaInicio);

        // Procesar cada bloque del horario
        for (const bloque of horario.bloques) {
          // Generar horas para este bloque
          const horasGeneradas = generarHoras(bloque);

          for (const horaStr of horasGeneradas) {
            // Crear fecha completa en Chile
            const slotChile = dayjs.tz(
              `${diaActual.format("YYYY-MM-DD")} ${horaStr}`,
              "YYYY-MM-DD HH:mm",
              "America/Santiago",
            );

            // Convertir a UTC para comparar con "ahora"
            const slotUTC = slotChile.utc();
            const ahoraUTC = ahora.utc();

            // Verificar si el slot es en el futuro
            if (slotUTC.isBefore(ahoraUTC)) {
              continue;
            }

            // Verificar si está bloqueado por excepción
            if (horasBloqueadas.includes(horaStr)) {
              continue;
            }

            // Verificar si ya está reservado
            if (horasOcupadas.includes(horaStr)) {
              continue;
            }

            // Slot disponible encontrado!

            // Es el primer slot disponible o es más temprano que el anterior?
            if (!mejorSlot || slotUTC.isBefore(mejorSlot.fechaUTC)) {
              mejorSlot = {
                fechaChile: slotChile.toDate(),
                fechaUTC: slotUTC.toDate(),
                horaChile: horaStr,
                barbero: {
                  _id: horario.barbero._id,
                  nombre: horario.barbero.nombre || "Sin nombre",
                },
                dia: diaActual.format("YYYY-MM-DD"),
                diaNombre: diaActual.format("dddd"),
              };

              // Si encontramos un slot para hoy, salir inmediatamente
              // (podemos buscar el primero disponible sin seguir buscando)
              if (d === 0) {
                break;
              }
            }
          }

          // Si ya encontramos un slot y estamos en el primer día, podemos salir
          if (mejorSlot && d === 0) break;
        }

        // Si ya encontramos un slot, podemos salir del loop de barberos
        if (mejorSlot) break;
      }

      // Si ya encontramos un slot, podemos salir del loop de días
      if (mejorSlot) break;
    }

    if (!mejorSlot) {
      return res.status(404).json({
        message: "No hay horas disponibles en los próximos días",
        busquedaHasta: dayjs()
          .tz("America/Santiago")
          .add(DIAS_A_BUSCAR, "day")
          .format("YYYY-MM-DD"),
      });
    }

    // Formatear respuesta con hora chilena
    const fechaChileFormateada = dayjs(mejorSlot.fechaChile)
      .tz("America/Santiago")
      .format("YYYY-MM-DD HH:mm");

    const fechaLegible = dayjs(mejorSlot.fechaChile)
      .tz("America/Santiago")
      .format("dddd DD [de] MMMM [a las] HH:mm");

    return res.json({
      success: true,
      mensaje: "Próxima hora disponible encontrada",
      data: {
        fecha: fechaChileFormateada,
        fechaUTC: mejorSlot.fechaUTC,
        fechaLegible: fechaLegible,
        hora: dayjs(mejorSlot.fechaChile)
          .tz("America/Santiago")
          .format("HH:mm"),
        barbero: mejorSlot.barbero,
        dia: mejorSlot.dia,
        diaNombre: mejorSlot.diaNombre,
        timestamp: mejorSlot.fechaChile.getTime(),
        zonaHoraria: "America/Santiago",
      },
    });
  } catch (error) {
    console.error("🔥 Error en getProximaHoraDisponible:", error);
    res.status(500).json({
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};
// ─── Helper: ¿este slot de `duracionSlot` min a partir de `hora` se solapa
//     con alguna reserva ACTIVA (misma noción que usa el cliente)? ───
const _slotSeSolapaConReserva = (hora, fecha, reservas, duracionSlot = 30) => {
  const inicioSlot = dayjs.tz(
    `${fecha} ${hora}`,
    "YYYY-MM-DD HH:mm",
    "America/Santiago",
  );
  const finSlot = inicioSlot.add(duracionSlot, "minute");

  return reservas.some((r) => {
    const inicioR = dayjs(r.fecha).tz("America/Santiago");
    const finR = inicioR.add(r.duracion || 30, "minute");
    return inicioR.isBefore(finSlot) && finR.isAfter(inicioSlot);
  });
};

// ─── Helper: CUÁNTAS reservas activas se solapan con este slot (para
//     poder respetar la capacidad extra = 2, igual que hace el cliente
//     con `contarSolapamientos`). Sin esto, una hora con capacidad extra
//     disponible se marca "ocupada" apenas hay UNA reserva encima, en vez
//     de solo cuando se llega al tope real de capacidad. ───
const _contarSolapamientos = (hora, fecha, reservas, duracionSlot = 30) => {
  const inicioSlot = dayjs.tz(
    `${fecha} ${hora}`,
    "YYYY-MM-DD HH:mm",
    "America/Santiago",
  );
  const finSlot = inicioSlot.add(duracionSlot, "minute");

  return reservas.filter((r) => {
    const inicioR = dayjs(r.fecha).tz("America/Santiago");
    const finR = inicioR.add(r.duracion || 30, "minute");
    return inicioR.isBefore(finSlot) && finR.isAfter(inicioSlot);
  }).length;
};

// Una hora extra es un inicio libre de 1 cupo (ya no hay 2 reservas en
// paralelo), igual que en getHorasDisponibles.
const CAPACIDAD_EXTRA = 1;

export const getHorasProfesionalPorDia = async (req, res) => {
  try {
    const { id: barberoId } = req.params;
    const { fecha } = req.query;

    if (!fecha) {
      return res.status(400).json({ message: "Fecha requerida" });
    }

    const fechaConsulta = dayjs.tz(fecha, "YYYY-MM-DD", "America/Santiago");
    if (!fechaConsulta.isValid()) {
      return res.status(400).json({ message: "Fecha inválida" });
    }

    // ─── BARBERO ───
    const barbero = await Usuario.findById(barberoId).populate(
      "horariosDisponibles",
    );
    if (!barbero)
      return res.status(404).json({ message: "Barbero no encontrado" });

    const empresaDoc = await empresaModel.findById(barbero.empresa);
    const diaSemana = fechaConsulta.day();

    // Con sucursales, una jornada por fecha reemplaza el horario semanal
    const ctxSuc = await contextoSucursales(empresaDoc);
    const { horarios: horariosDelDia, jornada } = await horariosEfectivosDelDia({
      ctx: ctxSuc,
      barberoDoc: barbero,
      fecha,
      diaSemana,
    });
    const sucursalDelDia =
      ctxSuc && horariosDelDia[0]
        ? ctxSuc.sucursales.find((s) => String(s._id) === sucursalDe(ctxSuc, horariosDelDia[0])) || null
        : null;

    // ─── FERIADO ───
    const feriado = await verificarFeriadoConComportamiento(fecha);

    // ─── RESERVAS DEL DÍA ───
    // 🔧 FIX: mismo filtro de estado que usa el cliente (getHorasDisponibles).
    // "terminada" / "completada" NO deben bloquear disponibilidad, o el admin
    // ve como "ocupada" una hora que el cliente ve libre.
    const inicioBusqueda = fechaConsulta
      .startOf("day")
      .subtract(4, "hour")
      .utc()
      .toDate();
    const finBusqueda = fechaConsulta
      .endOf("day")
      .add(4, "hour")
      .utc()
      .toDate();

    const reservas = await Reserva.find({
      barbero: barberoId,
      fecha: { $gte: inicioBusqueda, $lt: finBusqueda },
      estado: { $in: ["pendiente", "confirmada"] }, // 🔧 antes incluía terminada/completada
    })
      .populate("cliente", "nombre email telefono")
      .populate("servicio", "nombre");

    // Si además quieres mostrarle al admin el historial del día (citas ya
    // realizadas), tráelas aparte SOLO para mostrar info, sin que afecten
    // el cálculo de disponibilidad:
    const reservasHistoricas = await Reserva.find({
      barbero: barberoId,
      fecha: { $gte: inicioBusqueda, $lt: finBusqueda },
      estado: { $in: ["terminada", "completada"] },
    })
      .populate("cliente", "nombre email telefono")
      .populate("servicio", "nombre");

    // Map rápido hora → reserva (solo el inicio) — activas
    const mapaReservas = {};
    reservas.forEach((r) => {
      const hora = dayjs(r.fecha).tz("America/Santiago").format("HH:mm");
      mapaReservas[hora] = r;
    });

    // Map de históricas, para poder mostrarlas sin que bloqueen nada
    const mapaHistoricas = {};
    reservasHistoricas.forEach((r) => {
      const hora = dayjs(r.fecha).tz("America/Santiago").format("HH:mm");
      mapaHistoricas[hora] = r;
    });

    // ─── HORAS OCUPADAS POR DESBORDE ───
    // 🔧 FIX: solapamiento real de intervalos en vez de un cursor ciego de
    // 30 en 30 desde la hora exacta de la reserva (fallaba si la reserva no
    // arrancaba alineada a la grilla de 30 min).
    const todasLasHorasPosibles = new Set();
    // Generamos el universo de horas candidatas a partir de los horarios del
    // día (igual que hace el loop de más abajo), para evaluar solapamiento.
    // 🔧 FIX: antes se usaba un paso fijo de 30 min sin importar el
    // "duracionBloque" real configurado para ese horario (ej. negocios que
    // atienden cada 45 o 60 min) — eso generaba horas candidatas que ni
    // siquiera son slots reales para ese negocio.
    for (const horario of horariosDelDia) {
      const intervaloOcupacion = Number(horario.duracionBloque) || 30;
      let cursor = dayjs.tz(
        `${fecha} ${horario.horaInicio}`,
        "YYYY-MM-DD HH:mm",
        "America/Santiago",
      );
      const fin = dayjs.tz(
        `${fecha} ${horario.horaFin}`,
        "YYYY-MM-DD HH:mm",
        "America/Santiago",
      );
      while (cursor.isBefore(fin)) {
        todasLasHorasPosibles.add(cursor.format("HH:mm"));
        cursor = cursor.add(intervaloOcupacion, "minute");
      }
      // También las horas ancla explícitas, por si alguna no calza con el
      // paso general (ej. un ancla a las 10:15 con duracionBloque de 30
      // min) — así el chequeo de solapamiento no se la salta.
      if (horario.horasAncla?.length) {
        horario.horasAncla.forEach((a) => todasLasHorasPosibles.add(a.hora));
      }
    }

    const horasOcupadasPorReserva = new Set(
      [...todasLasHorasPosibles].filter(
        (hora) =>
          !mapaReservas[hora] && // no es el inicio de una reserva (esa ya se marca "reservada")
          _slotSeSolapaConReserva(hora, fecha, reservas),
      ),
    );

    // ─── EXCEPCIONES ───
    const inicioDiaUTC = fechaConsulta.startOf("day").utc().toDate();
    const finDiaUTC = fechaConsulta.endOf("day").utc().toDate();

    const excepciones = await ExcepcionHorarioModel.find({
      barbero: barberoId,
      fecha: { $gte: inicioDiaUTC, $lte: finDiaUTC },
    });

    const bloqueoDia = excepciones.find((e) => e.tipo === "bloqueo_dia");
    const horasBloqueadas = excepciones
      .filter((e) => e.tipo === "bloqueo")
      .map((e) => e.horaInicio);
    const horasExtra = excepciones.filter((e) => e.tipo === "extra");

    // ─── VACACIONES ───
    const vacacion = await ExcepcionHorarioModel.findOne({
      barbero: barberoId,
      tipo: "vacaciones",
      fechaInicio: { $lte: fechaConsulta.endOf("day").utc().toDate() },
      fechaFin: { $gte: fechaConsulta.startOf("day").utc().toDate() },
    });

    // ─── CONSTRUIR GRILLA ───
    const resultado = new Map();

    // 1. Si día bloqueado o vacaciones → solo reservas existentes
    if (bloqueoDia || vacacion) {
      Object.entries(mapaReservas).forEach(([hora, r]) => {
        resultado.set(hora, {
          hora,
          estado: "reservada",
          reserva: _miniReserva(r),
          motivo: bloqueoDia?.motivo || vacacion?.motivo || "Día bloqueado",
        });
      });

      return res.json({
        fecha,
        bloqueado: true,
        motivo: bloqueoDia?.motivo || vacacion?.motivo,
        esFeriado: !!feriado,
        nombreFeriado: feriado?.nombre,
        horas: _ordenar(resultado),
      });
    }

    // 2. Horas del horario base
    for (const horario of horariosDelDia) {
      const usaAncla =
        empresaDoc?.configuracion?.usaHorasAncla === true &&
        horario.horasAncla?.length > 0;

      // 🔧 FIX: la grilla de este panel usaba SIEMPRE pasos de 30 minutos,
      // sin importar el "duracionBloque" real de cada negocio (ej. 45 o 60
      // min) — por eso salían horas que el negocio no ofrece de verdad y no
      // coincidían con lo que el cliente ve al reservar. Ahora se usa el
      // mismo intervalo que ya usa getHorasDisponibles (el lado cliente).
      const intervalo = Number(horario.duracionBloque) || 30;

      // Colación en slots del mismo intervalo que el resto de la grilla
      const colacionHoras = new Set();
      if (horario.colacionInicio && horario.colacionFin) {
        let c = dayjs.tz(
          `${fecha} ${horario.colacionInicio}`,
          "YYYY-MM-DD HH:mm",
          "America/Santiago",
        );
        const cFin = dayjs.tz(
          `${fecha} ${horario.colacionFin}`,
          "YYYY-MM-DD HH:mm",
          "America/Santiago",
        );
        while (c.isBefore(cFin)) {
          colacionHoras.add(c.format("HH:mm"));
          c = c.add(intervalo, "minute");
        }
      }

      let cursor = dayjs.tz(
        `${fecha} ${horario.horaInicio}`,
        "YYYY-MM-DD HH:mm",
        "America/Santiago",
      );
      const fin = dayjs.tz(
        `${fecha} ${horario.horaFin}`,
        "YYYY-MM-DD HH:mm",
        "America/Santiago",
      );

      while (cursor.isBefore(fin)) {
        if (usaAncla) {
          for (const ancla of horario.horasAncla) {
            const hora = ancla.hora;
            if (!resultado.has(hora)) {
              if (horasBloqueadas.includes(hora)) {
                resultado.set(hora, {
                  hora,
                  estado: "bloqueada",
                  esAncla: true,
                });
              } else if (mapaReservas[hora]) {
                resultado.set(hora, {
                  hora,
                  estado: "reservada",
                  esAncla: true,
                  reserva: _miniReserva(mapaReservas[hora]),
                });
              } else if (horasOcupadasPorReserva.has(hora)) {
                resultado.set(hora, {
                  hora,
                  estado: "ocupada",
                  esAncla: true,
                  esDesborde: true,
                });
              } else {
                resultado.set(hora, {
                  hora,
                  estado: "disponible",
                  esAncla: true,
                  serviciosPermitidos: ancla.serviciosPermitidos,
                });
              }
            }
          }
        }

        // 🔧 FIX: cuando el horario usa "horas ancla", los ÚNICOS inicios
        // reales que un cliente puede reservar son esas anclas — igual que
        // getHorasDisponibles (el lado cliente), que en ese caso ni
        // siquiera recorre el bloque completo cada `intervalo` minutos.
        // Antes este paso genérico se ejecutaba SIEMPRE sin importar
        // usaAncla, y agregaba una fila "disponible" cada `duracionBloque`
        // minutos en todo el rango del horario — horas que el cliente
        // nunca puede elegir porque no son ancla. Por eso en el panel de
        // administrar horarios aparecían más horas "disponibles" que en la
        // reserva real. Ahora, si usaAncla, se omite este paso: la grilla
        // queda formada solo por las anclas de arriba, igual que el cliente.
        if (!usaAncla) {
          const hora = cursor.format("HH:mm");

          if (!resultado.has(hora)) {
            if (colacionHoras.has(hora)) {
              resultado.set(hora, { hora, estado: "colacion" });
            } else if (horasBloqueadas.includes(hora)) {
              resultado.set(hora, { hora, estado: "bloqueada" });
            } else if (mapaReservas[hora]) {
              resultado.set(hora, {
                hora,
                estado: "reservada",
                reserva: _miniReserva(mapaReservas[hora]),
              });
            } else if (horasOcupadasPorReserva.has(hora)) {
              resultado.set(hora, {
                hora,
                estado: "ocupada",
                esDesborde: true,
              });
            } else {
              // 🔧 Antes podía quedar "ocupada" indebidamente; ahora si no
              // hay solapamiento real con ninguna reserva activa, queda
              // disponible y por lo tanto bloqueable — igual que lo ve el
              // cliente.
              resultado.set(hora, { hora, estado: "disponible" });
            }
          }
        }

        cursor = cursor.add(intervalo, "minute");
      }
    }

    // 3. Horas extra
    // 🔧 CORRECCIÓN DE CONCEPTO: una excepción "extra" NO es una sucesión de
    // slots de 30 min cada uno reservable por separado. Es UN solo punto de
    // inicio reservable (extra.horaInicio) con capacidad extra (2 cupos), y
    // extra.horaFin es solo el margen de duración disponible para que quepa
    // un servicio largo — exactamente como lo calcula getHorasDisponibles
    // (el cliente), que solo evalúa `he.horaInicio` como posible inicio.
    // Antes generábamos una fila "Extra" por cada slot de 30 min dentro del
    // rango (13:30, 14:00, 14:30...), lo cual no corresponde a nada
    // reservable real para el cliente y solo generaba confusión + el bug
    // del botón "Eliminar" mandando una hora que no existe en la BD.
    horasExtra.forEach((extra) => {
      const hora = extra.horaInicio; // único punto de inicio real, ej "13:30"

      if (mapaReservas[hora]) {
        // Ya hay una reserva que arranca justo en el inicio de la hora extra.
        // Igual calculamos cupoUsado/cupoTotal: aunque el estado visual sea
        // "reservada", la hora extra puede seguir teniendo capacidad para
        // una SEGUNDA reserva en paralelo (ej. 1 de 2 cupos usados).
        const solapandoConReserva = _contarSolapamientos(hora, fecha, reservas);
        resultado.set(hora, {
          hora,
          estado: "reservada",
          esExtra: true,
          horaInicioOriginal: extra.horaInicio,
          horaFinExtra: extra.horaFin,
          cupoUsado: solapandoConReserva,
          cupoTotal: CAPACIDAD_EXTRA,
          tieneCupoLibre: solapandoConReserva < CAPACIDAD_EXTRA,
          reserva: _miniReserva(mapaReservas[hora]),
        });
      } else {
        // ¿Cuántas reservas activas se solapan con el punto de inicio de
        // esta hora extra? (igual noción de capacidad que usa el cliente)
        const solapando = _contarSolapamientos(hora, fecha, reservas);

        if (solapando >= CAPACIDAD_EXTRA) {
          resultado.set(hora, {
            hora,
            estado: "ocupada",
            esExtra: true,
            esDesborde: true,
            horaInicioOriginal: extra.horaInicio,
          });
        } else {
          resultado.set(hora, {
            hora,
            estado: "extra",
            esExtra: true,
            horaInicioOriginal: extra.horaInicio,
            horaFinExtra: extra.horaFin, // para mostrar "13:30 → 15:00" si quieres
            cupoUsado: solapando,
            cupoTotal: CAPACIDAD_EXTRA,
          });
        }
      }
    });

    // 4. Reservas edge case (activas que no cayeron en ningún bloque/extra)
    Object.entries(mapaReservas).forEach(([hora, r]) => {
      if (!resultado.has(hora)) {
        resultado.set(hora, {
          hora,
          estado: "reservada",
          esExtra: true,
          reserva: _miniReserva(r),
        });
      }
    });

    // 5. Históricas (terminada/completada): se muestran informativamente
    //    SOLO si el slot no quedó ya definido por algo más relevante.
    //    Nunca bloquean ni pisan un estado "disponible"/"reservada" real.
    Object.entries(mapaHistoricas).forEach(([hora, r]) => {
      const actual = resultado.get(hora);
      if (!actual || actual.estado === "disponible") {
        resultado.set(hora, {
          hora,
          estado: "reservada",
          esHistorica: true,
          reserva: _miniReserva(r),
        });
      }
    });

    return res.json({
      fecha,
      esFeriado: !!feriado,
      nombreFeriado: feriado?.nombre,
      sinHorario: horariosDelDia.length === 0,
      ...(sucursalDelDia
        ? { sucursal: { _id: sucursalDelDia._id, nombre: sucursalDelDia.nombre, activa: sucursalDelDia.activa }, esJornada: !!jornada }
        : {}),
      horas: _ordenar(resultado),
    });
  } catch (error) {
    console.error("❌ Error getHorasAdmin:", error);
    return res.status(500).json({ message: error.message });
  }
};

// ─── Helpers ───
const _miniReserva = (r) => ({
  _id: r._id,
  cliente: r.cliente
    ? {
        nombre: r.cliente.nombre,
        email: r.cliente.email,
        telefono: r.cliente.telefono,
      }
    : null,
  servicio: r.servicio?.nombre || null,
  duracion: r.duracion,
  estado: r.estado,
});

const _ordenar = (mapa) =>
  [...mapa.values()].sort((a, b) => a.hora.localeCompare(b.hora));
