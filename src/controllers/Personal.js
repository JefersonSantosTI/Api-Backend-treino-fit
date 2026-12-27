import mongoose from 'mongoose';

const PersonalSchema = new mongoose.Schema({
  nome: { type: String, required: true },
  email: { type: String, required: true, unique: true }, 
  cref: { type: String, required: true, unique: true },
  googleId: { type: String, required: true },
  foto: { type: String },
  assinaturaAtiva: { type: Boolean, default: false },
  // ✅ Até quando a licença PRO vale (renovada a cada pagamento da Kiwify).
  // Vazio = personal que pagou antes desta mudança: continua ativo como antes.
  assinaturaExpiraEm: { type: Date },
  // ✅ Evita somar dias duas vezes se a Kiwify reenviar o mesmo aviso
  ultimoPedidoKiwify: { type: String, default: "" }
}, { timestamps: true });

// ✅ Licença PRO vale só se estiver ativa E dentro do prazo
export const licencaAtiva = (personal) =>
  Boolean(personal?.assinaturaAtiva) &&
  (!personal.assinaturaExpiraEm || new Date(personal.assinaturaExpiraEm) > new Date());

// Exportação padrão obrigatória
export default mongoose.model('Personal', PersonalSchema, 'personais');