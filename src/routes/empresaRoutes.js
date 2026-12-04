import { Router } from "express";
import { estadoOnboarding, actualizarOnboarding } from "../controllers/onboardingController.js";
import {
  actualizarEmpresa,
  actualizarLogoEmpresa,
  getEmpresaPorId,
  getEmpresaPorSlug,
  getEmpresasPublicas,
  ingresarEmpresa,
} from "../controllers/empresaController.js";
import { validarToken } from "../middlewares/validarToken.js";
import { upload } from "../middlewares/upload.js";
import { verificarRol } from "../middlewares/verificarRol.js";
import { registroPublicoEmpresa } from "../controllers/registroPublicoEmpresa.js";
import { limitarRegistroNegocio } from "../middlewares/publicRateLimiter.js";

const router = Router();

router.post(
  "/empresa",
  upload.fields([
    { name: "logo", maxCount: 1 },
    { name: "banner", maxCount: 1 },
  ]),
  ingresarEmpresa,
);

router.post("/registro-negocio", limitarRegistroNegocio, registroPublicoEmpresa);

router.get("/slug/:slug", getEmpresaPorSlug);
// Asistente de primer ingreso (antes de "/:id")
router.get("/onboarding", validarToken, verificarRol("esAdmin"), estadoOnboarding);
router.patch("/onboarding", validarToken, verificarRol("esAdmin"), actualizarOnboarding);
router.get("/publicas", getEmpresasPublicas);
router.put(
  "/:empresaId/logo",
  validarToken,
  verificarRol("esAdmin"),
  upload.single("logo"),
  actualizarLogoEmpresa,
); // ← antes de /:id
router.get("/:id", validarToken, getEmpresaPorId);
router.patch(
  "/actualizar",
  validarToken,
  verificarRol("esAdmin"),
  actualizarEmpresa,
);

export default router;
