import empresaModel from "../models/empresa.model.js";
import { v2 as cloudinary } from "cloudinary";

export const ingresarEmpresa = async (req, res) => {
  try {
    const {
      rutEmpresa,
      nombre,
      slug,
      tipo,
      descripcion,
      direccion,
      telefono,
      correo,
      profesional,
      redes,
      horarios,
      mensajeBienvenida,
      anticipacionMinima,
      anticipacionMaxima,
    } = req.body;

    const empresaExiste = await empresaModel.findOne({ rutEmpresa });

    if (empresaExiste) {
      return res.status(400).json({
        message: "La empresa ya se encuentra registrada",
      });
    }

    let logoUrl = "";
    let bannerUrl = "";

    if (req.files?.logo) {
      const uploadedLogo = await cloudinary.uploader.upload(
        req.files.logo[0].path,
      );
      logoUrl = uploadedLogo.secure_url;
    }

    if (req.files?.banner) {
      const uploadedBanner = await cloudinary.uploader.upload(
        req.files.banner[0].path,
      );
      bannerUrl = uploadedBanner.secure_url;
    }

    const nuevaEmpresa = new empresaModel({
      rutEmpresa,
      nombre,
      slug,
      tipo,
      logo: logoUrl,
      banner: bannerUrl,
      descripcion,
      direccion,
      telefono,
      correo,
      profesional,
      redes,
      horarios,
      mensajeBienvenida,
      anticipacionMinima,
      anticipacionMaxima,
    });

    await nuevaEmpresa.save();

    res.status(201).json({
      message: "Empresa creada correctamente",
      empresa: nuevaEmpresa,
    });
  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
};

export const getEmpresaPorSlug = async (req, res) => {
  try {
    const { slug } = req.params;
    const empresa = await empresaModel.findOne({ slug });

    // Un negocio desactivado desde el panel de super-admin (estado:
    // "inactivo") no debe seguir mostrando su página pública ni permitir
    // reservas — se trata igual que si no existiera. Es reversible: en
    // cuanto vuelva a quedar "activo" ahí, todo funciona de nuevo solo.
    if (!empresa || empresa.estado === "inactivo") {
      return res.status(404).json({ message: "Empresa no encontrada" });
    }

    res.json(empresa);
  } catch (error) {
    console.error("Error en getEmpresaPorSlug:", error);
    res.status(500).json({ message: "Error del servidor", error });
  }
};

export const getEmpresaPorId = async (req, res) => {
  try {
    const { id } = req.params;

    const empresa = await empresaModel
      .findById(id)
      .select("nombre slug logo banner direccion telefono");

    if (!empresa) {
      return res.status(404).json({
        message: "Empresa no encontrada",
      });
    }

    res.json(empresa);
  } catch (error) {
    console.error("Error obtenerEmpresaPorId:", error);
    res.status(500).json({
      message: "Error interno del servidor",
    });
  }
};

export const actualizarLogoEmpresa = async (req, res) => {
  try {
    const { empresaId } = req.params;

    if (!req.file) {
      return res
        .status(400)
        .json({ message: "Debes enviar un archivo de imagen" });
    }

    // Subir desde buffer en vez de path
    const uploaded = await new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream({ folder: "logos" }, (error, result) => {
          if (error) reject(error);
          else resolve(result);
        })
        .end(req.file.buffer);
    });

    const empresaActualizada = await empresaModel.findByIdAndUpdate(
      empresaId,
      { logo: uploaded.secure_url },
      { new: true },
    );

    if (!empresaActualizada) {
      return res.status(404).json({ message: "Empresa no encontrada" });
    }

    res.status(200).json(empresaActualizada);
  } catch (error) {
    console.error("Error subiendo logo:", error);
    res.status(500).json({ message: error.message });
  }
};

export const actualizarEmpresa = async (req, res) => {
  try {
    const empresaId = req.usuario?.empresaId;
    if (!empresaId) return res.status(403).json({ message: "No autorizado" });

    const data = req.body;

    // ❌ eliminar campos que no quieres que rompan nada
    delete data.rutEmpresa;
    delete data.slug;
    delete data.tipo;
    delete data.plan;
    delete data.trial;
    delete data.logo;
    // Lo que maneja solo el super-admin (cobro del SaaS, estado, módulos):
    // un admin no puede cambiárselo desde Configuración.
    for (const campo of [
      "_id", "estado", "estadoSuscripcion", "cuotaMensual", "historialPagos",
      "ultimoPago", "proximoPago", "fechaPago", "suspendidaDesde", "motivoSuspension",
      "creadoEn", "modulos", "giftcards", "onboarding", "limiteSucursales",
    ]) {
      delete data[campo];
    }

    const empresaActualizada = await empresaModel.findByIdAndUpdate(
      empresaId,
      data, // 👈 sin $set (mongoose igual lo hace)
      {
        new: true,
        runValidators: true,
      },
    );

    res.status(200).json(empresaActualizada);
  } catch (error) {
    console.error("❌ ERROR REAL:", error);
    res.status(500).json({ message: error.message });
  }
};

export const getEmpresasPublicas = async (req, res) => {
  try {
    // Solo empresas activas: las que Hans desactiva desde el panel de
    // super-admin (estado: "inactivo") no deben aparecer en la landing
    // principal ni en ninguna otra vitrina pública.
    // OJO: "rubro" es el campo vigente (obligatorio) para clasificar el
    // negocio; "tipo" es el campo antiguo que solo tienen las empresas
    // creadas antes de que existiera "rubro". Se devuelven ambos para que
    // el frontend pueda usar el que corresponda según la empresa.
    const empresas = await empresaModel
      .find({ estado: "activo" })
      .select(
        "nombre slug tipo rubro descripcion direccion ciudad horarios logo colores",
      );

    res.json(empresas);
  } catch (error) {
    console.error("Error en getEmpresasPublicas:", error);
    res.status(500).json({ message: "Error del servidor", error });
  }
};
