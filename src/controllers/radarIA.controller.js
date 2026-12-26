import Usuario from "./Usuario.js";
import { vipAtivo } from "../services/perfilUsuario.js";
import { radarDoDia } from "../services/radarIA.service.js";

// GET /api/usuarios/:whatsapp/radar -> análise do dia feita pela IA
// 🔒 A trava do plano fica no servidor: esconder o cartão na tela não basta
export const obterRadarIA = async (req, res) => {
  try {
    const whatsapp = String(req.params.whatsapp || "").replace(/\D/g, "");
    const usuario = whatsapp ? await Usuario.findOne({ WhatsApp: whatsapp }).select("-historico").lean() : null;
    if (!usuario) return res.status(404).json({ erro: "Usuário não encontrado." });
    if (!vipAtivo(usuario)) {
      return res.status(403).json({ erro: "🔒 O Radar com IA é do plano Premium.", requerPremium: true });
    }
    res.status(200).json(await radarDoDia(usuario));
  } catch (error) {
    console.error("❌ ERRO RADAR IA:", error.message);
    res.status(500).json({ erro: "Não foi possível carregar o Radar agora." });
  }
};
