import { Router } from "express";
import { validarToken } from "../middlewares/validarToken.js";
import { verificarRol } from "../middlewares/verificarRol.js";
import { verificarModulo } from "../middlewares/verificarModulo.js";
import {
  listarSucursales,
  crearSucursal,
  editarSucursal,
  cambiarEstadoSucursal,
  marcarPrincipal,
  eliminarSucursal,
  sucursalesPublicas,
} from "../controllers/sucursalController.js";
import { listarJornadas, guardarJornada, eliminarJornada } from "../controllers/jornadaController.js";

// Módulo "sucursales": todo el panel exige el módulo activo y ser admin
const router = Router();
const admin = [validarToken, verificarModulo("sucursales"), verificarRol("esAdmin")];

// Página pública (sin sesión)
router.get("/publico/:slug", sucursalesPublicas);

// Jornadas por fecha (antes de "/:id")
router.get("/jornadas", ...admin, listarJornadas);
router.post("/jornadas", ...admin, guardarJornada);
router.delete("/jornadas/:id", ...admin, eliminarJornada);

// Sucursales
router.get("/", ...admin, listarSucursales);
router.post("/", ...admin, crearSucursal);
router.put("/:id", ...admin, editarSucursal);
router.patch("/:id/estado", ...admin, cambiarEstadoSucursal);
router.patch("/:id/principal", ...admin, marcarPrincipal);
router.delete("/:id", ...admin, eliminarSucursal);

export default router;
