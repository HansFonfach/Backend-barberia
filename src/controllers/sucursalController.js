// controllers/sucursalController.js
//
// Sucursales de un negocio (módulo "sucursales"). El negocio las crea, edita,
// activa/desactiva y elige su principal desde su panel, hasta el límite de
// su plan (empresa.limiteSucursales, lo define el superadmin).
//
// Reglas para no dejar nada suelto:
//  - Solo cuentan para el límite las sucursales ACTIVAS.
//  - No se desactiva ni se borra una sucursal con reservas por venir: se
//    devuelven para moverlas o cancelarlas primero.
//  - La principal no se desactiva ni se borra: primero se marca otra.
//  - Solo se borra una sucursal que nunca se usó (sin reservas, horarios ni
//    jornadas). Si ya se usó, se desactiva (el historial queda).
import mongoose from "mongoose";
import Empresa from "../models/empresa.model.js";
import Sucursal from "../models/sucursal.model.js";
import Reserva from "../models/reserva.model.js";
import Horario from "../models/horario.model.js";
import Servicio from "../models/servicio.model.js";
import Usuario from "../models/usuario.model.js";
import JornadaProfesional from "../models/jornadaProfesional.model.js";
import { slugSucursal } from "../utils/sucursales.js";

const ESTADOS_ACTIVOS = ["pendiente", "confirmada"];
const TEXTOS = { nombre: 60, direccion: 160, comuna: 60, ciudad: 60, mapaUrl: 500, telefono: 25, indicaciones: 400 };

const limpiar = (v, max) => String(v ?? "").trim().slice(0, max);

const fallo = (res, donde, error) => {
  console.error(`❌ Sucursales (${donde}):`, error);
  return res.status(500).json({ message: "Ocurrió un error, intenta de nuevo" });
};

/** Lee y valida los datos de una sucursal del body. */
const leerDatos = (body = {}, { parcial = false } = {}) => {
  const datos = {};
  for (const [campo, max] of Object.entries(TEXTOS)) {
    if (body[campo] !== undefined) datos[campo] = limpiar(body[campo], max);
  }
  if (!parcial || datos.nombre !== undefined) {
    if (!datos.nombre) return { error: "La sucursal necesita un nombre" };
  }
  if (datos.mapaUrl && !/^https?:\/\//i.test(datos.mapaUrl)) {
    return { error: "El link del mapa debe empezar con https://" };
  }
  if (datos.telefono) {
    const digitos = datos.telefono.replace(/\D/g, "");
    if (digitos.length < 8 || digitos.length > 15) return { error: "Revisa el teléfono de la sucursal" };
  }
  return { datos };
};

/** Slug libre dentro del negocio ("vina", "vina-2", ...). */
const slugLibre = async (empresa, base, excluirId = null) => {
  const raiz = slugSucursal(base);
  for (let i = 1; i < 100; i += 1) {
    const slug = i === 1 ? raiz : `${raiz}-${i}`;
    const usado = await Sucursal.exists({ empresa, slug, ...(excluirId ? { _id: { $ne: excluirId } } : {}) });
    if (!usado) return slug;
  }
  return `${raiz}-${Date.now()}`;
};

/** Filtro de reservas por venir de una sucursal (las sin sucursal son de la principal). */
const filtroReservasFuturas = (empresa, sucursal) => ({
  empresa,
  estado: { $in: ESTADOS_ACTIVOS },
  fecha: { $gte: new Date() },
  ...(sucursal.principal
    ? { $or: [{ sucursal: sucursal._id }, { sucursal: null }, { sucursal: { $exists: false } }] }
    : { sucursal: sucursal._id }),
});

const reservasFuturasDe = async (empresa, sucursal, limite = 10) => {
  const filtro = filtroReservasFuturas(empresa, sucursal);
  const [total, lista] = await Promise.all([
    Reserva.countDocuments(filtro),
    Reserva.find(filtro)
      .sort({ fecha: 1 })
      .limit(limite)
      .populate("cliente", "nombre apellido")
      .populate("servicio", "nombre")
      .select("fecha cliente invitado servicio servicioSnapshot")
      .lean(),
  ]);
  return {
    total,
    reservas: lista.map((r) => ({
      _id: r._id,
      fecha: r.fecha,
      cliente: r.cliente ? `${r.cliente.nombre || ""} ${r.cliente.apellido || ""}`.trim() : r.invitado?.nombre || "Cliente",
      servicio: r.servicio?.nombre || r.servicioSnapshot?.nombre || "Servicio",
    })),
  };
};

const empresaDe = (req) =>
  Empresa.findById(req.usuario.empresaId).select("nombre slug modulos limiteSucursales").lean();

const listaPanel = async (empresaId) => {
  const sucursales = await Sucursal.find({ empresa: empresaId }).sort({ orden: 1, createdAt: 1 }).lean();
  const conteos = await Promise.all(
    sucursales.map((s) => Reserva.countDocuments(filtroReservasFuturas(empresaId, s))),
  );
  return sucursales.map((s, i) => ({ ...s, reservasFuturas: conteos[i] }));
};

/* ─────────── Panel ─────────── */

export const listarSucursales = async (req, res) => {
  try {
    const empresa = await empresaDe(req);
    const sucursales = await listaPanel(empresa._id);
    return res.json({
      sucursales,
      limite: empresa.limiteSucursales ?? 3,
      activas: sucursales.filter((s) => s.activa).length,
    });
  } catch (error) {
    return fallo(res, "listar", error);
  }
};

export const crearSucursal = async (req, res) => {
  try {
    const empresa = await empresaDe(req);
    const { datos, error } = leerDatos(req.body);
    if (error) return res.status(400).json({ message: error });

    const limite = empresa.limiteSucursales ?? 3;
    const activas = await Sucursal.countDocuments({ empresa: empresa._id, activa: true });
    if (activas >= limite) {
      return res.status(403).json({
        code: "LIMITE_SUCURSALES",
        message: `Tu plan incluye ${limite} sucursal${limite === 1 ? "" : "es"}. Escríbenos para agregar otra.`,
      });
    }

    const total = await Sucursal.countDocuments({ empresa: empresa._id });
    await Sucursal.create({
      ...datos,
      empresa: empresa._id,
      slug: await slugLibre(empresa._id, datos.nombre),
      principal: total === 0, // la primera queda como principal
      activa: true,
      orden: total,
    });
    return res.status(201).json({ sucursales: await listaPanel(empresa._id), limite });
  } catch (error) {
    return fallo(res, "crear", error);
  }
};

export const editarSucursal = async (req, res) => {
  try {
    const empresaId = req.usuario.empresaId;
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Sucursal inválida" });
    const sucursal = await Sucursal.findOne({ _id: req.params.id, empresa: empresaId });
    if (!sucursal) return res.status(404).json({ message: "Sucursal no encontrada" });

    const { datos, error } = leerDatos(req.body, { parcial: true });
    if (error) return res.status(400).json({ message: error });
    Object.assign(sucursal, datos);

    // El link solo cambia si se pide (para no romper links ya compartidos)
    if (req.body.slug !== undefined) {
      const pedido = slugSucursal(req.body.slug);
      if (await Sucursal.exists({ empresa: empresaId, slug: pedido, _id: { $ne: sucursal._id } })) {
        return res.status(409).json({ message: "Ya tienes otra sucursal con ese link" });
      }
      sucursal.slug = pedido;
    }
    await sucursal.save();
    return res.json({ sucursales: await listaPanel(empresaId) });
  } catch (error) {
    return fallo(res, "editar", error);
  }
};

export const cambiarEstadoSucursal = async (req, res) => {
  try {
    const empresa = await empresaDe(req);
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Sucursal inválida" });
    const sucursal = await Sucursal.findOne({ _id: req.params.id, empresa: empresa._id });
    if (!sucursal) return res.status(404).json({ message: "Sucursal no encontrada" });
    const activar = req.body.activa === true;

    if (activar && !sucursal.activa) {
      const limite = empresa.limiteSucursales ?? 3;
      const activas = await Sucursal.countDocuments({ empresa: empresa._id, activa: true });
      if (activas >= limite) {
        return res.status(403).json({
          code: "LIMITE_SUCURSALES",
          message: `Tu plan incluye ${limite} sucursal${limite === 1 ? "" : "es"} activa${limite === 1 ? "" : "s"}. Escríbenos para agregar otra.`,
        });
      }
    }

    if (!activar && sucursal.activa) {
      if (sucursal.principal) {
        return res.status(400).json({
          message: "Esta es tu sucursal principal. Marca otra como principal antes de desactivarla.",
        });
      }
      const futuras = await reservasFuturasDe(empresa._id, sucursal);
      if (futuras.total > 0) {
        return res.status(409).json({
          code: "RESERVAS_FUTURAS",
          message: `Esta sucursal tiene ${futuras.total} reserva(s) por venir. Muévelas o cancélalas antes de desactivarla.`,
          ...futuras,
        });
      }
    }

    sucursal.activa = activar;
    await sucursal.save();
    return res.json({ sucursales: await listaPanel(empresa._id) });
  } catch (error) {
    return fallo(res, "cambiar estado", error);
  }
};

export const marcarPrincipal = async (req, res) => {
  try {
    const empresaId = req.usuario.empresaId;
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Sucursal inválida" });
    const sucursal = await Sucursal.findOne({ _id: req.params.id, empresa: empresaId });
    if (!sucursal) return res.status(404).json({ message: "Sucursal no encontrada" });
    if (!sucursal.activa) return res.status(400).json({ message: "Activa la sucursal antes de marcarla como principal" });

    const anterior = await Sucursal.findOne({ empresa: empresaId, principal: true });
    if (anterior && String(anterior._id) !== String(sucursal._id)) {
      // Lo que no tenía sucursal (horarios y reservas) era de la principal
      // anterior: se le asigna explícitamente para que no "cambie de ciudad"
      const barberos = await Usuario.find({ empresa: empresaId, rol: "barbero" }).select("_id").lean();
      await Horario.updateMany(
        { barbero: { $in: barberos.map((b) => b._id) }, sucursal: null },
        { $set: { sucursal: anterior._id } },
      );
      await Reserva.updateMany(
        { empresa: empresaId, $or: [{ sucursal: null }, { sucursal: { $exists: false } }] },
        { $set: { sucursal: anterior._id } },
      );
      anterior.principal = false;
      await anterior.save();
    }
    sucursal.principal = true;
    await sucursal.save();
    return res.json({ sucursales: await listaPanel(empresaId) });
  } catch (error) {
    return fallo(res, "marcar principal", error);
  }
};

export const eliminarSucursal = async (req, res) => {
  try {
    const empresaId = req.usuario.empresaId;
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Sucursal inválida" });
    const sucursal = await Sucursal.findOne({ _id: req.params.id, empresa: empresaId });
    if (!sucursal) return res.status(404).json({ message: "Sucursal no encontrada" });
    if (sucursal.principal) {
      return res.status(400).json({ message: "No puedes borrar tu sucursal principal. Marca otra como principal primero." });
    }

    const [reservas, horarios, jornadas] = await Promise.all([
      Reserva.exists({ empresa: empresaId, sucursal: sucursal._id }),
      Horario.exists({ sucursal: sucursal._id }),
      JornadaProfesional.exists({ empresa: empresaId, sucursal: sucursal._id }),
    ]);
    if (reservas || horarios || jornadas) {
      return res.status(409).json({
        code: "SUCURSAL_EN_USO",
        message: "Esta sucursal ya tiene reservas, horarios o jornadas. Desactívala en vez de borrarla (el historial queda guardado).",
      });
    }

    // Se quita de los servicios que la tenían elegida o con precio propio
    await Servicio.updateMany(
      { empresa: empresaId },
      { $pull: { sucursales: sucursal._id, preciosSucursal: { sucursal: sucursal._id } } },
    );
    await sucursal.deleteOne();
    return res.json({ sucursales: await listaPanel(empresaId) });
  } catch (error) {
    return fallo(res, "eliminar", error);
  }
};

/* ─────────── Página pública ─────────── */

/** Sucursales activas para que el cliente elija dónde atenderse. */
export const sucursalesPublicas = async (req, res) => {
  try {
    const empresa = await Empresa.findOne({ slug: req.params.slug }).select("modulos estado").lean();
    if (!empresa || empresa.estado === "inactivo") return res.status(404).json({ message: "Negocio no encontrado" });
    if (!empresa.modulos?.sucursales) return res.json({ activo: false, sucursales: [] });

    const sucursales = await Sucursal.find({ empresa: empresa._id, activa: true })
      .sort({ orden: 1, createdAt: 1 })
      .select("nombre slug direccion comuna ciudad mapaUrl telefono indicaciones principal")
      .lean();
    return res.json({ activo: sucursales.length > 0, sucursales });
  } catch (error) {
    return fallo(res, "públicas", error);
  }
};
