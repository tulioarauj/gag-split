// Categorias de despesa: lista fixa (para relatórios comparáveis) e sugestão pela descrição.
// A sugestão é só um palpite que a pessoa vê e pode trocar; nada é classificado escondido.

export const CATEGORIES = [
  { id: 'food', label: 'Comida', emoji: '🍔', words: ['restaurante', 'ifood', 'lanche', 'pizza', 'almoco', 'jantar', 'cafe', 'padaria', 'hamburguer', 'sushi', 'acai', 'delivery', 'rappi', 'comida'] },
  { id: 'groceries', label: 'Mercado', emoji: '🛒', words: ['mercado', 'supermercado', 'feira', 'hortifruti', 'atacadao', 'assai', 'carrefour', 'compras do mes'] },
  { id: 'drinks', label: 'Bebida e balada', emoji: '🍹', words: ['bar', 'cerveja', 'balada', 'drink', 'drinks', 'vinho', 'boate', 'festa', 'open bar', 'bebida'] },
  { id: 'transport', label: 'Transporte', emoji: '🚗', words: ['uber', '99', 'taxi', 'gasolina', 'combustivel', 'onibus', 'metro', 'estacionamento', 'pedagio', 'carro', 'corrida'] },
  { id: 'travel', label: 'Viagem', emoji: '✈️', words: ['passagem', 'voo', 'aereo', 'hotel', 'airbnb', 'hospedagem', 'pousada', 'viagem', 'mala', 'aluguel de carro'] },
  { id: 'home', label: 'Casa', emoji: '🏠', words: ['aluguel', 'condominio', 'iptu', 'movel', 'moveis', 'faxina', 'diarista', 'reforma', 'limpeza'] },
  { id: 'bills', label: 'Contas', emoji: '💡', words: ['luz', 'energia', 'agua', 'gas', 'internet', 'telefone', 'celular', 'conta de', 'wifi'] },
  { id: 'fun', label: 'Lazer', emoji: '🎉', words: ['cinema', 'show', 'ingresso', 'teatro', 'jogo', 'parque', 'museu', 'karaoke', 'boliche', 'role'] },
  { id: 'shopping', label: 'Compras', emoji: '🛍️', words: ['roupa', 'presente', 'loja', 'shopping', 'sapato', 'maquiagem', 'perfume'] },
  { id: 'health', label: 'Saúde e beleza', emoji: '💅', words: ['farmacia', 'remedio', 'academia', 'salao', 'manicure', 'medico', 'consulta', 'exame', 'cabelo', 'unha', 'depilacao'] },
  { id: 'subscriptions', label: 'Assinaturas', emoji: '📺', words: ['netflix', 'spotify', 'disney', 'prime', 'hbo', 'max', 'globoplay', 'youtube', 'assinatura', 'icloud', 'deezer'] },
  { id: 'pets', label: 'Pets', emoji: '🐾', words: ['racao', 'veterinario', 'pet', 'petshop', 'banho e tosa'] },
  { id: 'education', label: 'Educação', emoji: '📚', words: ['curso', 'livro', 'faculdade', 'escola', 'aula', 'mensalidade'] },
  { id: 'other', label: 'Outros', emoji: '🧾', words: [] as string[] },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]['id'];
export const CATEGORY_IDS = CATEGORIES.map(c => c.id) as readonly CategoryId[];
export const isCategory = (v: unknown): v is CategoryId => typeof v === 'string' && (CATEGORY_IDS as readonly string[]).includes(v);
export const categoryOf = (id: string | undefined | null) => CATEGORIES.find(c => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];

/** Texto sem acento, minúsculo e com espaços simples (para comparar palavras). */
export function plainText(s: string): string {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Palpite de categoria pela descrição (palavra ou expressão inteira). null quando não há palpite. */
export function suggestCategory(description: string): CategoryId | null {
  const text = ` ${plainText(description)} `;
  if (!text.trim()) return null;
  for (const c of CATEGORIES) if (c.words.some(w => text.includes(` ${w} `))) return c.id;
  return null;
}
