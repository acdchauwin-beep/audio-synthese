import { Router, type IRouter } from "express";
import audioAnalysisRouter from "./audio-analysis";
import healthRouter from "./health";
import { noteFailure, requireAccessCode } from "../middlewares/access";

const router: IRouter = Router();

router.use(healthRouter);
// Vérifie l'identification. Pour une clé Gemini personnelle, on demande à Gemini si elle est valide.
router.get("/auth/check", requireAccessCode, async (req, res) => {
  const guestKey = typeof res.locals.geminiKey === "string" ? res.locals.geminiKey : undefined;
  if (!guestKey) {
    res.json({ ok: true, mode: "code" });
    return;
  }
  try {
    const reply = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
      headers: { "x-goog-api-key": guestKey },
    });
    if (reply.status === 400 || reply.status === 401 || reply.status === 403) {
      noteFailure(req);
      res.status(401).json({ error: "Cette clé Gemini n’est pas valide. Vérifiez-la dans Google AI Studio." });
      return;
    }
    if (reply.status >= 500) {
      res.status(502).json({ error: "Impossible de vérifier la clé pour le moment. Réessayez dans un instant." });
      return;
    }
    res.json({ ok: true, mode: "key" });
  } catch {
    res.status(502).json({ error: "Impossible de joindre Gemini pour vérifier la clé." });
  }
});
router.use(audioAnalysisRouter);

export default router;
